-- Streaming / Kafka + Sedona result tables

CREATE TABLE "driver_positions_latest" (
    "driver_id" INTEGER NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "speed_kmh" DECIMAL(6,2) NOT NULL,
    "heading" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" "DriverStatus" NOT NULL DEFAULT 'AVAILABLE',
    "geom" geometry(Point,4326) NOT NULL,
    "last_event_id" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "driver_positions_latest_pkey" PRIMARY KEY ("driver_id")
);

CREATE UNIQUE INDEX "driver_positions_latest_last_event_id_key" ON "driver_positions_latest"("last_event_id");
CREATE INDEX "driver_positions_latest_geom_gist_idx" ON "driver_positions_latest" USING GIST ("geom");
CREATE INDEX "driver_positions_latest_status_idx" ON "driver_positions_latest"("status");
CREATE INDEX "driver_positions_latest_recorded_at_idx" ON "driver_positions_latest"("recorded_at");

CREATE TABLE "zone_events" (
    "event_id" UUID NOT NULL,
    "driver_id" INTEGER NOT NULL,
    "zone_id" INTEGER NOT NULL,
    "event_type" VARCHAR(16) NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "zone_events_pkey" PRIMARY KEY ("event_id")
);

CREATE INDEX "zone_events_driver_id_idx" ON "zone_events"("driver_id");
CREATE INDEX "zone_events_zone_id_idx" ON "zone_events"("zone_id");
CREATE INDEX "zone_events_recorded_at_idx" ON "zone_events"("recorded_at");

CREATE TABLE "dispatch_assignments" (
    "event_id" UUID NOT NULL,
    "order_id" INTEGER NOT NULL,
    "driver_id" INTEGER NOT NULL,
    "distance_m" DOUBLE PRECISION NOT NULL,
    "rank" INTEGER NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispatch_assignments_pkey" PRIMARY KEY ("event_id")
);

CREATE UNIQUE INDEX "dispatch_assignments_order_driver_rank_key" ON "dispatch_assignments"("order_id", "driver_id", "rank");
CREATE INDEX "dispatch_assignments_order_id_idx" ON "dispatch_assignments"("order_id");
CREATE INDEX "dispatch_assignments_driver_id_idx" ON "dispatch_assignments"("driver_id");
CREATE INDEX "dispatch_assignments_recorded_at_idx" ON "dispatch_assignments"("recorded_at");
