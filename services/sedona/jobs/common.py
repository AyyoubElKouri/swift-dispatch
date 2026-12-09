import os
from pyspark.sql import SparkSession
from sedona.spark import SedonaContext


from typing import Optional


def env(name: str, default: Optional[str] = None) -> str:
    value = os.getenv(name, default)
    if value is None:
        raise RuntimeError(f"Missing env: {name}")
    return value


def build_spark(app_name: str) -> SparkSession:
    builder = (
        SparkSession.builder.appName(app_name)
        .config("spark.sql.shuffle.partitions", env("SPARK_SHUFFLE_PARTITIONS", "4"))
        .config("spark.serializer", "org.apache.spark.serializer.KryoSerializer")
        .config("spark.kryo.registrator", "org.apache.sedona.core.serde.SedonaKryoRegistrator")
    )
    return SedonaContext.create(builder.getOrCreate())


def jdbc_url() -> str:
    host = env("DB_HOST", "db")
    port = env("DB_PORT", "5432")
    name = env("DB_NAME", "swift_dispatch")
    return f"jdbc:postgresql://{host}:{port}/{name}"


def jdbc_props() -> dict:
    return {
        "user": env("DB_USER", "postgres"),
        "password": env("DB_PASSWORD", "postgres"),
        "driver": "org.postgresql.Driver",
    }


def kafka_bootstrap() -> str:
    return env("KAFKA_BROKERS", "kafka:9092")


def starting_offsets() -> str:
    # "latest" is the sane default for a live demo: only process new events.
    # Use "earliest" to replay the full 7-day retention window.
    return env("KAFKA_STARTING_OFFSETS", "latest")


def checkpoint(path: str) -> str:
    base = env("CHECKPOINT_DIR", "/tmp/sedona-checkpoints")
    return os.path.join(base, path)
