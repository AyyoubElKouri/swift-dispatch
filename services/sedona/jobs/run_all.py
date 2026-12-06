from common import build_spark
import positions_job
import dispatch_job


def main():
    spark = build_spark("geofleet-sedona")
    spark.sparkContext.setLogLevel("WARN")
    queries = []
    queries += positions_job.start(spark)
    queries += dispatch_job.start(spark)
    for q in queries:
        print(f"Started: {q.name if hasattr(q, 'name') else q.id}")
    spark.streams.awaitAnyTermination()


if __name__ == "__main__":
    main()
