FROM apache/spark:3.5.5-scala2.12-java11-python3-ubuntu
USER root
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
# Add jars: kafka connector, postgres, sedona shaded, geotools wrapper
RUN curl -fsSL -o /opt/spark/jars/spark-sql-kafka-0-10_2.12-3.5.5.jar https://repo1.maven.org/maven2/org/apache/spark/spark-sql-kafka-0-10_2.12/3.5.5/spark-sql-kafka-0-10_2.12-3.5.5.jar \
 && curl -fsSL -o /opt/spark/jars/kafka-clients-3.5.1.jar https://repo1.maven.org/maven2/org/apache/kafka/kafka-clients/3.5.1/kafka-clients-3.5.1.jar \
 && curl -fsSL -o /opt/spark/jars/spark-token-provider-kafka-0-10_2.12-3.5.5.jar https://repo1.maven.org/maven2/org/apache/spark/spark-token-provider-kafka-0-10_2.12/3.5.5/spark-token-provider-kafka-0-10_2.12-3.5.5.jar \
 && curl -fsSL -o /opt/spark/jars/commons-pool2-2.12.0.jar https://repo1.maven.org/maven2/org/apache/commons/commons-pool2/2.12.0/commons-pool2-2.12.0.jar \
 && curl -fsSL -o /opt/spark/jars/postgresql-42.7.4.jar https://repo1.maven.org/maven2/org/postgresql/postgresql/42.7.4/postgresql-42.7.4.jar \
 && curl -fsSL -o /opt/spark/jars/sedona-spark-shaded-3.5_2.12-1.7.2.jar https://repo1.maven.org/maven2/org/apache/sedona/sedona-spark-shaded-3.5_2.12/1.7.2/sedona-spark-shaded-3.5_2.12-1.7.2.jar \
 && curl -fsSL -o /opt/spark/jars/geotools-wrapper-1.7.2-28.5.jar https://repo1.maven.org/maven2/org/datasyslab/geotools-wrapper/1.7.2-28.5/geotools-wrapper-1.7.2-28.5.jar
COPY jobs ./jobs
ENV PYTHONPATH=/app
RUN mkdir -p /tmp/sedona-checkpoints && chmod 777 /tmp/sedona-checkpoints
USER root
CMD ["/bin/bash", "-c", "mkdir -p /tmp/sedona-checkpoints && chmod 777 /tmp/sedona-checkpoints && /opt/spark/bin/spark-submit --master local[2] --driver-memory ${SPARK_DRIVER_MEMORY:-1g} --conf spark.sql.shuffle.partitions=${SPARK_SHUFFLE_PARTITIONS:-4} --conf spark.serializer=org.apache.spark.serializer.KryoSerializer --conf spark.kryo.registrator=org.apache.sedona.core.serde.SedonaKryoRegistrator /app/jobs/run_all.py"]
