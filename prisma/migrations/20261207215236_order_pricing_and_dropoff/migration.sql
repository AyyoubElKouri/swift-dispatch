-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "distance_km" DOUBLE PRECISION,
ADD COLUMN     "dropoff_point" geometry(Point, 4326),
ADD COLUMN     "surge_multiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
ADD COLUMN     "total_price" DECIMAL(12,2);

-- CreateIndex
CREATE INDEX "orders_dropoff_point_gist_idx" ON "orders" USING GIST ("dropoff_point");
