from pyspark.sql import Window, functions as F, types as T
import os
from common import kafka_bootstrap, checkpoint, jdbc_url, jdbc_props, starting_offsets




schema = T.StructType([
    T.StructField("event_id", T.StringType()),
    T.StructField("driver_id", T.IntegerType()),
    T.StructField("lat", T.DoubleType()),
    T.StructField("lon", T.DoubleType()),
    T.StructField("speed_kmh", T.DoubleType()),
    T.StructField("heading", T.DoubleType()),
    T.StructField("status", T.StringType()),
    T.StructField("ts", T.StringType()),
])


def start(spark):
    zones = (
        spark.read.format("jdbc")
        .option("url", jdbc_url())
        .option("dbtable", "(SELECT id AS zone_id, ST_AsText(geom) AS wkt FROM delivery_zones) z")
        .options(**jdbc_props())
        .load()
        .withColumn("zone_geom", F.expr("ST_SetSRID(ST_GeomFromWKT(wkt), 4326)"))
        .drop("wkt")
        .cache()
    )
    zones.count()

    raw = (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", kafka_bootstrap())
        .option("subscribe", "driver.positions")
        .option("startingOffsets", starting_offsets())
        .option("maxOffsetsPerTrigger", 5000)
        .load()
    )

    parsed = (
        raw.select(F.from_json(F.col("value").cast("string"), schema).alias("d"))
        .select("d.*")
        .withColumn("recorded_at", F.to_timestamp("ts"))
        .withColumn("geom", F.expr("ST_SetSRID(ST_Point(lon, lat), 4326)"))
        .filter(F.col("driver_id").isNotNull() & F.col("recorded_at").isNotNull())
        .withWatermark("recorded_at", "10 minutes")
    )

    # Every tick carries a new position. The JDBC upsert keeps only the row with
    # the newest recorded_at, so writing all events is safe and keeps drivers moving.
    latest = parsed

    def upsert_latest(batch_df, batch_id):
        if batch_df.rdd.isEmpty():
            return
        spark = batch_df.sparkSession
        # Collapse the micro-batch to one (latest) row per driver before JDBC.
        # This keeps all drivers moving without writing every single tick.
        latest_rows = (
            batch_df.withColumn(
                "rn",
                F.row_number().over(
                    Window.partitionBy("driver_id").orderBy(
                        F.col("recorded_at").desc()
                    )
                ),
            )
            .filter(F.col("rn") == 1)
        )
        rows = latest_rows.select(
            "event_id", "driver_id", "lat", "lon", "speed_kmh", "heading", "status", "recorded_at",
            F.expr("ST_AsEWKT(geom)").alias("ewkt")
        ).collect()
        jvm = spark._sc._gateway.jvm
        conn = jvm.java.sql.DriverManager.getConnection(jdbc_url(), jdbc_props()["user"], jdbc_props()["password"])
        conn.setAutoCommit(True)
        stmt = conn.prepareStatement("""
            INSERT INTO driver_positions_latest
              (driver_id, lat, lon, speed_kmh, heading, status, geom, last_event_id, recorded_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?::"DriverStatus", ST_GeomFromEWKT(?), ?::uuid, ?::timestamptz, now())
            ON CONFLICT (driver_id) DO UPDATE SET
              lat=EXCLUDED.lat, lon=EXCLUDED.lon, speed_kmh=EXCLUDED.speed_kmh,
              heading=EXCLUDED.heading, status=EXCLUDED.status, geom=EXCLUDED.geom,
              last_event_id=EXCLUDED.last_event_id, recorded_at=EXCLUDED.recorded_at, updated_at=now()
            WHERE driver_positions_latest.recorded_at <= EXCLUDED.recorded_at
        """)
        for r in rows:
            stmt.setInt(1, int(r.driver_id)); stmt.setDouble(2, float(r.lat)); stmt.setDouble(3, float(r.lon))
            stmt.setDouble(4, float(r.speed_kmh)); stmt.setDouble(5, float(r.heading or 0)); stmt.setString(6, str(r.status or "AVAILABLE"))
            stmt.setString(7, "SRID=4326;" + r.ewkt.split(";")[-1]); stmt.setString(8, str(r.event_id))
            stmt.setString(9, r.recorded_at.isoformat())
            stmt.addBatch()
        stmt.executeBatch(); stmt.close(); conn.close()

    q1 = (
        latest.writeStream.foreachBatch(upsert_latest)
        .option("checkpointLocation", checkpoint("positions-latest"))
        .outputMode("append")
        .start()
    )

    in_zone = (
        parsed.alias("p")
        .join(F.broadcast(zones).alias("z"), F.expr("ST_Contains(z.zone_geom, p.geom)"))
        .select(
            F.expr("uuid()").alias("event_id"),
            F.col("p.driver_id").alias("driver_id"),
            F.col("z.zone_id").alias("zone_id"),
            F.lit("ENTER").alias("event"),
            F.col("p.recorded_at").alias("ts"),
        )
        .dropDuplicates(["driver_id", "zone_id"])
    )

    def write_zone_events(batch_df, batch_id):
        if batch_df.rdd.isEmpty():
            return
        spark = batch_df.sparkSession
        rows = batch_df.collect()
        try:
            jvm = spark._sc._gateway.jvm
            conn = jvm.java.sql.DriverManager.getConnection(jdbc_url(), jdbc_props()["user"], jdbc_props()["password"])
            conn.setAutoCommit(True)
            stmt = conn.prepareStatement("""
                INSERT INTO zone_events (event_id, driver_id, zone_id, event_type, recorded_at)
                VALUES (?::uuid, ?, ?, ?, ?::timestamptz)
                ON CONFLICT (event_id) DO NOTHING
            """)
            for r in rows:
                stmt.setString(1, str(r.event_id)); stmt.setInt(2, int(r.driver_id)); stmt.setInt(3, int(r.zone_id))
                stmt.setString(4, str(r.event)); stmt.setString(5, r.ts.isoformat() if hasattr(r.ts, "isoformat") else str(r.ts))
                stmt.addBatch()
            stmt.executeBatch(); stmt.close(); conn.close()
        except Exception as e:
            print("zone_events db write error", e)
        try:
            out = spark.createDataFrame(rows).select(
                F.col("driver_id").cast("string").alias("key"),
                F.to_json(F.struct("event_id","driver_id","zone_id","event","ts")).alias("value")
            )
            out.write.format("kafka").option("kafka.bootstrap.servers", kafka_bootstrap()).option("topic", "zone.events").save()
        except Exception as e:
            print("zone_events kafka write error", e)

    q2 = (
        in_zone.writeStream.foreachBatch(write_zone_events)
        .option("checkpointLocation", checkpoint("zone-events"))
        .outputMode("append")
        .start()
    )

    return [q1, q2]
