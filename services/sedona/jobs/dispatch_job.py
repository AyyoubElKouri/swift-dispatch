import os
from pyspark.sql import functions as F, types as T, Window
from common import kafka_bootstrap, checkpoint, jdbc_url, jdbc_props, starting_offsets



schema = T.StructType([
    T.StructField("event_id", T.StringType()),
    T.StructField("order_id", T.IntegerType()),
    T.StructField("type", T.StringType()),
    T.StructField("customer_id", T.IntegerType()),
    T.StructField("warehouse_id", T.IntegerType()),
    T.StructField("pickup_lat", T.DoubleType()),
    T.StructField("pickup_lon", T.DoubleType()),
    T.StructField("dropoff_lat", T.DoubleType()),
    T.StructField("dropoff_lon", T.DoubleType()),
    T.StructField("ts", T.StringType()),
])


def start(spark):
    raw = (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", kafka_bootstrap())
        .option("subscribe", "order.events")
        .option("startingOffsets", starting_offsets())
        .option("maxOffsetsPerTrigger", 1000)
        .load()
    )

    orders = (
        raw.select(F.from_json(F.col("value").cast("string"), schema).alias("o"))
        .select("o.*")
        .withColumn("recorded_at", F.to_timestamp("ts"))
        .filter((F.col("type") == "CREATED") & F.col("order_id").isNotNull())
        .withColumn("pickup_geom", F.expr("ST_SetSRID(ST_Point(pickup_lon, pickup_lat), 4326)"))
        
    )

    def handle_batch(batch_df, batch_id):
        if batch_df.rdd.isEmpty():
            return
        spark = batch_df.sparkSession
        drivers = (
            spark.read.format("jdbc")
            .option("url", jdbc_url())
            .option("dbtable", "(SELECT driver_id, status, ST_AsText(geom) AS wkt, recorded_at FROM driver_positions_latest WHERE status='AVAILABLE') d")
            .options(**jdbc_props())
            .load()
            .withColumn("driver_geom", F.expr("ST_SetSRID(ST_GeomFromWKT(wkt), 4326)"))
            .drop("wkt")
        )
        print(f"[dispatch] batch={batch_id} orders={batch_df.count()} drivers={drivers.count()}", flush=True)
        if drivers.rdd.isEmpty():
            return

        candidates = (
            batch_df.alias("o").crossJoin(F.broadcast(drivers).alias("d"))
            .withColumn("distance_m", F.expr("ST_DistanceSphere(o.pickup_geom, d.driver_geom)"))
            .filter(F.col("distance_m") <= 5000)
        )
        ranked = (
            candidates.withColumn("rn", F.row_number().over(
                Window.partitionBy("o.order_id").orderBy(F.col("distance_m").asc())
            ))
            .filter(F.col("rn") <= 3)
            .select(
                F.expr("uuid()").alias("event_id"),
                F.col("o.order_id").alias("order_id"),
                F.col("d.driver_id").alias("driver_id"),
                F.col("distance_m"),
                F.col("rn").alias("rank"),
                F.col("o.warehouse_id").alias("warehouse_id"),
                F.col("o.pickup_lat").alias("pickup_lat"),
                F.col("o.pickup_lon").alias("pickup_lon"),
                F.col("o.dropoff_lat").alias("dropoff_lat"),
                F.col("o.dropoff_lon").alias("dropoff_lon"),
                F.col("o.recorded_at").alias("ts"),
            )
        )
        rows = ranked.collect()
        if not rows:
            return

        jvm = spark._sc._gateway.jvm
        conn = jvm.java.sql.DriverManager.getConnection(jdbc_url(), jdbc_props()["user"], jdbc_props()["password"])
        conn.setAutoCommit(True)
        stmt = conn.prepareStatement("""
            INSERT INTO dispatch_assignments (event_id, order_id, driver_id, distance_m, rank, recorded_at)
            VALUES (?::uuid, ?, ?, ?, ?, ?::timestamptz)
            ON CONFLICT (order_id, driver_id, rank) DO UPDATE SET
              distance_m=EXCLUDED.distance_m, recorded_at=EXCLUDED.recorded_at, event_id=EXCLUDED.event_id
        """)
        for r in rows:
            stmt.setString(1, str(r.event_id)); stmt.setInt(2, int(r.order_id)); stmt.setInt(3, int(r.driver_id))
            stmt.setDouble(4, float(r.distance_m)); stmt.setInt(5, int(r.rank))
            stmt.setString(6, str(r.ts))
            stmt.addBatch()
        stmt.executeBatch(); stmt.close(); conn.close()

        try:
            props = jvm.java.util.Properties()
            props.put("bootstrap.servers", kafka_bootstrap())
            props.put("key.serializer", "org.apache.kafka.common.serialization.StringSerializer")
            props.put("value.serializer", "org.apache.kafka.common.serialization.StringSerializer")
            producer = jvm.org.apache.kafka.clients.producer.KafkaProducer(props)
            import json
            for r in rows:
                payload = json.dumps({
                    "event_id": str(r.event_id),
                    "order_id": int(r.order_id),
                    "driver_id": int(r.driver_id),
                    "distance_m": float(r.distance_m),
                    "rank": int(r.rank),
                    "warehouse_id": int(r.warehouse_id),
                    "pickup_lat": float(r.pickup_lat),
                    "pickup_lon": float(r.pickup_lon),
                    "dropoff_lat": float(r.dropoff_lat),
                    "dropoff_lon": float(r.dropoff_lon),
                    "ts": str(r.ts),
                })
                rec = jvm.org.apache.kafka.clients.producer.ProducerRecord("dispatch.assignments", str(r.order_id), payload)
                producer.send(rec)
            producer.flush(); producer.close()
        except Exception as e:
            print("dispatch kafka write error", e)

    return [(
        orders.writeStream.foreachBatch(handle_batch)
        .option("checkpointLocation", checkpoint("dispatch-assignments"))
        .outputMode("append")
        .start()
    )]
