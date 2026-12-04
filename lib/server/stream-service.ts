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
  recordedAt: string
}

export async function getLiveDrivers(): Promise<LiveDriver[]> {
  const rows = await prisma.$queryRaw<Array<{
    driverId: number; lat: number; lon: number; speedKmh: number; heading: number; status: string; recordedAt: Date
  }>>`
    SELECT driver_id AS "driverId", lat, lon, speed_kmh::float8 AS "speedKmh", heading,
           status::text AS status, recorded_at AS "recordedAt"
    FROM driver_positions_latest
    ORDER BY recorded_at DESC
    LIMIT 1000
  `
  return rows.map((r) => ({ ...r, speedKmh: Number(r.speedKmh), heading: Number(r.heading), recordedAt: r.recordedAt.toISOString() }))
}

export async function getLiveZoneEvents(limit = 100): Promise<LiveZoneEvent[]> {
  const rows = await prisma.$queryRaw<Array<{
    eventId: string; driverId: number; zoneId: number; eventType: string; recordedAt: Date
  }>>`
    SELECT event_id AS "eventId", driver_id AS "driverId", zone_id AS "zoneId",
           event_type AS "eventType", recorded_at AS "recordedAt"
    FROM zone_events
    ORDER BY recorded_at DESC
    LIMIT ${limit}
  `
  return rows.map((r) => ({ ...r, recordedAt: r.recordedAt.toISOString() }))
}

export async function getLiveAssignments(limit = 100): Promise<LiveAssignment[]> {
  const rows = await prisma.$queryRaw<Array<{
    eventId: string; orderId: number; driverId: number; distanceM: number; rank: number; recordedAt: Date
  }>>`
    SELECT event_id AS "eventId", order_id AS "orderId", driver_id AS "driverId",
           distance_m AS "distanceM", rank, recorded_at AS "recordedAt"
    FROM dispatch_assignments
    ORDER BY recorded_at DESC
    LIMIT ${limit}
  `
  return rows.map((r) => ({ ...r, distanceM: Number(r.distanceM), recordedAt: r.recordedAt.toISOString() }))
}
