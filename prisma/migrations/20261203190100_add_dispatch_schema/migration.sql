-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('BICYCLE', 'MOTORCYCLE', 'CAR', 'VAN', 'TRUCK');

-- CreateEnum
CREATE TYPE "DriverStatus" AS ENUM ('AVAILABLE', 'BUSY', 'OFFLINE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED');

-- CreateTable
CREATE TABLE "cities" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "boundary" geometry(Polygon, 4326) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_zones" (
    "id" SERIAL NOT NULL,
    "city_id" INTEGER NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "base_fee" DECIMAL(12,2) NOT NULL,
    "geom" geometry(Polygon, 4326) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restricted_areas" (
    "id" SERIAL NOT NULL,
    "city_id" INTEGER NOT NULL,
    "reason" VARCHAR(255) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "valid_until" TIMESTAMPTZ(6),
    "geom" geometry(Polygon, 4326) NOT NULL,

    CONSTRAINT "restricted_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" SERIAL NOT NULL,
    "city_id" INTEGER NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "capacity" INTEGER NOT NULL,
    "location" geometry(Point, 4326) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" SERIAL NOT NULL,
    "full_name" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "street_address" TEXT NOT NULL,
    "address_point" geometry(Point, 4326),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drivers" (
    "id" SERIAL NOT NULL,
    "full_name" VARCHAR(255) NOT NULL,
    "vehicle_type" "VehicleType" NOT NULL,
    "status" "DriverStatus" NOT NULL DEFAULT 'AVAILABLE',
    "current_location" geometry(Point, 4326),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" SERIAL NOT NULL,
    "warehouse_id" INTEGER NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "driver_id" INTEGER,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING',
    "delivery_fee" DECIMAL(12,2) NOT NULL,
    "delivery_route" geometry(LineString, 4326),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivered_at" TIMESTAMPTZ(6),

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "driver_gps_logs" (
    "id" BIGSERIAL NOT NULL,
    "driver_id" INTEGER NOT NULL,
    "order_id" INTEGER,
    "speed_kmh" DECIMAL(6,2) NOT NULL,
    "recorded_point" geometry(Point, 4326) NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "driver_gps_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "delivery_zones_city_id_idx" ON "delivery_zones"("city_id");

-- CreateIndex
CREATE INDEX "restricted_areas_city_id_idx" ON "restricted_areas"("city_id");

-- CreateIndex
CREATE INDEX "warehouses_city_id_idx" ON "warehouses"("city_id");

-- CreateIndex
CREATE UNIQUE INDEX "customers_phone_key" ON "customers"("phone");

-- CreateIndex
CREATE INDEX "orders_warehouse_id_idx" ON "orders"("warehouse_id");

-- CreateIndex
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id");

-- CreateIndex
CREATE INDEX "orders_driver_id_idx" ON "orders"("driver_id");

-- CreateIndex
CREATE INDEX "orders_status_idx" ON "orders"("status");

-- CreateIndex
CREATE INDEX "driver_gps_logs_driver_id_idx" ON "driver_gps_logs"("driver_id");

-- CreateIndex
CREATE INDEX "driver_gps_logs_order_id_idx" ON "driver_gps_logs"("order_id");

-- CreateIndex
CREATE INDEX "driver_gps_logs_recorded_at_idx" ON "driver_gps_logs"("recorded_at");

-- AddForeignKey
ALTER TABLE "delivery_zones" ADD CONSTRAINT "delivery_zones_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_areas" ADD CONSTRAINT "restricted_areas_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_gps_logs" ADD CONSTRAINT "driver_gps_logs_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_gps_logs" ADD CONSTRAINT "driver_gps_logs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateSpatialIndex
CREATE INDEX "cities_boundary_gist_idx" ON "cities" USING GIST ("boundary");

-- CreateSpatialIndex
CREATE INDEX "delivery_zones_geom_gist_idx" ON "delivery_zones" USING GIST ("geom");

-- CreateSpatialIndex
CREATE INDEX "restricted_areas_geom_gist_idx" ON "restricted_areas" USING GIST ("geom");

-- CreateSpatialIndex
CREATE INDEX "warehouses_location_gist_idx" ON "warehouses" USING GIST ("location");

-- CreateSpatialIndex
CREATE INDEX "customers_address_point_gist_idx" ON "customers" USING GIST ("address_point");

-- CreateSpatialIndex
CREATE INDEX "drivers_current_location_gist_idx" ON "drivers" USING GIST ("current_location");

-- CreateSpatialIndex
CREATE INDEX "orders_delivery_route_gist_idx" ON "orders" USING GIST ("delivery_route");

-- CreateSpatialIndex
CREATE INDEX "driver_gps_logs_recorded_point_gist_idx" ON "driver_gps_logs" USING GIST ("recorded_point");
