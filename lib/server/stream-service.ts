import { prisma } from "@/lib/prisma"

export type LiveDriver = {
  driverId: number
  lat: number
  lon: number
  speedKmh: number
  heading: number
  status: string
  recordedAt: string
}

export type LiveZoneEvent = {
  eventId: string
  driverId: number
  zoneId: number
  eventType: string
  recordedAt: string
}

export type LiveAssignment = {
  eventId: string
  orderId: number
  driverId: number
  distanceM: number
  rank: number
  pickupLat: number | null
  pickupLon: number | null
  dropoffLat: number | null
  dropoffLon: number | null
  warehouseName: string | null
  customerName: string | null
  recordedAt: string
}

export async function getLiveDrivers(): Promise<LiveDriver[]> {
  const rows = await prisma.$queryRaw<
    Array<{
      driverId: number
      lat: number
      lon: number
      speedKmh: number
      heading: number
      status: string
      recordedAt: Date
    }>
  >`
    SELECT d.driver_id AS "driverId", d.lat, d.lon, d.speed_kmh::float8 AS "speedKmh", d.heading,
           d.status::text AS status, d.recorded_at AS "recordedAt"
    FROM driver_positions_latest d
    JOIN cities c ON ST_Contains(c.boundary, d.geom)
    ORDER BY d.recorded_at DESC
    LIMIT 1000
  `
  return rows.map((r) => ({
    ...r,
    speedKmh: Number(r.speedKmh),
    heading: Number(r.heading),
    recordedAt: r.recordedAt.toISOString(),
  }))
}

export async function getLiveZoneEvents(limit = 100): Promise<LiveZoneEvent[]> {
  const rows = await prisma.$queryRaw<
    Array<{
      eventId: string
      driverId: number
      zoneId: number
      eventType: string
      recordedAt: Date
    }>
  >`
    SELECT event_id AS "eventId", driver_id AS "driverId", zone_id AS "zoneId",
           event_type AS "eventType", recorded_at AS "recordedAt"
    FROM zone_events
    ORDER BY recorded_at DESC
    LIMIT ${limit}
  `
  return rows.map((r) => ({ ...r, recordedAt: r.recordedAt.toISOString() }))
}

type AssignmentRow = {
  eventId: string
  orderId: number
  driverId: number
  distanceM: number
  rank: number
  pickupLat: number | null
  pickupLon: number | null
  dropoffLat: number | null
  dropoffLon: number | null
  warehouseName: string | null
  customerName: string | null
  recordedAt: Date
}

function mapAssignments(rows: AssignmentRow[]): LiveAssignment[] {
  return rows.map((r) => ({
    ...r,
    distanceM: Number(r.distanceM),
    pickupLat: r.pickupLat === null ? null : Number(r.pickupLat),
    pickupLon: r.pickupLon === null ? null : Number(r.pickupLon),
    dropoffLat: r.dropoffLat === null ? null : Number(r.dropoffLat),
    dropoffLon: r.dropoffLon === null ? null : Number(r.dropoffLon),
    recordedAt: r.recordedAt.toISOString(),
  }))
}

export async function getLiveAssignments(
  limit = 100,
  orderId?: number
): Promise<LiveAssignment[]> {
  if (orderId !== undefined) {
    const rows = await prisma.$queryRaw<AssignmentRow[]>`
      WITH latest AS (
        SELECT MAX(recorded_at) AS recorded_at
        FROM dispatch_assignments
        WHERE order_id = ${orderId}
      )
      SELECT da.event_id AS "eventId", da.order_id AS "orderId", da.driver_id AS "driverId",
             da.distance_m AS "distanceM", da.rank,
             ST_Y(w.location) AS "pickupLat", ST_X(w.location) AS "pickupLon",
             COALESCE(ST_Y(o.dropoff_point), ST_Y(c.address_point)) AS "dropoffLat",
             COALESCE(ST_X(o.dropoff_point), ST_X(c.address_point)) AS "dropoffLon",
             w.name AS "warehouseName", c.full_name AS "customerName",
             da.recorded_at AS "recordedAt"
      FROM dispatch_assignments da
      JOIN latest l ON l.recorded_at = da.recorded_at
      JOIN orders o ON o.id = da.order_id
      JOIN warehouses w ON w.id = o.warehouse_id
      JOIN customers c ON c.id = o.customer_id
      WHERE da.order_id = ${orderId}
      ORDER BY da.rank
    `
    return mapAssignments(rows)
  }

  const rows = await prisma.$queryRaw<AssignmentRow[]>`
    WITH recent_orders AS (
      SELECT order_id, MAX(recorded_at) AS latest
      FROM dispatch_assignments
      GROUP BY order_id
      ORDER BY latest DESC
      LIMIT ${limit}
    )
    SELECT da.event_id AS "eventId", da.order_id AS "orderId", da.driver_id AS "driverId",
           da.distance_m AS "distanceM", da.rank,
           ST_Y(w.location) AS "pickupLat", ST_X(w.location) AS "pickupLon",
           COALESCE(ST_Y(o.dropoff_point), ST_Y(c.address_point)) AS "dropoffLat",
           COALESCE(ST_X(o.dropoff_point), ST_X(c.address_point)) AS "dropoffLon",
           w.name AS "warehouseName", c.full_name AS "customerName",
           da.recorded_at AS "recordedAt"
    FROM dispatch_assignments da
    JOIN recent_orders ro
      ON ro.order_id = da.order_id AND ro.latest = da.recorded_at
    JOIN orders o ON o.id = da.order_id
    JOIN warehouses w ON w.id = o.warehouse_id
    JOIN customers c ON c.id = o.customer_id
    ORDER BY da.recorded_at DESC, da.order_id, da.rank
  `
  return mapAssignments(rows)
}
