import { prisma } from "@/lib/prisma"
import type {
  Coord,
  DeliveryZone,
  Driver,
  GeoJsonGeometry,
  MapData,
  Order,
  QueryMetrics,
  Warehouse,
} from "@/lib/geofleet-types"
import type {
  DistrictRow,
  Q1Result,
  Q2Result,
  Q3Result,
  Q4Result,
  Q5Result,
  QueryKind,
  QueryResult,
  RestrictedAlertRow,
} from "@/lib/spatialQueries"

type JsonGeometry = GeoJsonGeometry
type PlanNode = {
  "Node Type": string
  "Actual Rows"?: number
  "Actual Loops"?: number
  "Index Name"?: string
  Plans?: PlanNode[]
}
type ExplainRow = {
  "QUERY PLAN": Array<{ Plan: PlanNode; "Execution Time": number }>
}

function parseJson<T>(value: T | string): T {
  return (typeof value === "string" ? JSON.parse(value) : value) as T
}

function coord(geometry: JsonGeometry): Coord {
  const [lon, lat] = geometry.coordinates as number[]
  return [lat, lon]
}

function lineCoords(geometry: JsonGeometry): Coord[] {
  return (geometry.coordinates as number[][]).map(([lon, lat]) => [lat, lon])
}

function polygonCoords(geometry: JsonGeometry): Coord[] {
  return (geometry.coordinates as number[][][])[0].map(([lon, lat]) => [
    lat,
    lon,
  ])
}

function geometry(value: unknown): JsonGeometry {
  return parseJson(value as JsonGeometry | string)
}

function metricFromPlan(
  plan: PlanNode,
  executionTimeMs: number,
  sqlQuery: string
): QueryMetrics {
  const scans: PlanNode[] = []
  const visit = (node: PlanNode) => {
    if (node["Node Type"].includes("Scan")) scans.push(node)
    node.Plans?.forEach(visit)
  }
  visit(plan)
  const selected =
    scans.find((node) => node["Index Name"]?.endsWith("_gist_idx")) ??
    scans.find((node) => node["Node Type"].includes("Index")) ??
    scans.find((node) => node["Node Type"] === "Seq Scan") ??
    scans[0]
  const hasBitmapHeap = scans.some(
    (node) => node["Node Type"] === "Bitmap Heap Scan"
  )
  const rowsScanned = scans
    .filter(
      (node) => !hasBitmapHeap || node["Node Type"] !== "Bitmap Index Scan"
    )
    .reduce(
      (total, node) =>
        total + (node["Actual Rows"] ?? 0) * (node["Actual Loops"] ?? 1),
      0
    )
  const planNodeType = selected?.["Node Type"] ?? plan["Node Type"]
  return {
    executionTimeMs,
    planNodeType,
    scanType: planNodeType,
    rowsScanned: Math.round(rowsScanned),
    sqlQuery,
  }
}

async function measuredQuery<T>(sql: string, params: unknown[] = []) {
  const explain = await prisma.$queryRawUnsafe<ExplainRow[]>(
    `EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`,
    ...params
  )
  const explainPlan = explain[0]?.["QUERY PLAN"]?.[0]
  const rows = await prisma.$queryRawUnsafe<T[]>(sql, ...params)
  return {
    rows,
    metrics: explainPlan
      ? metricFromPlan(explainPlan.Plan, explainPlan["Execution Time"], sql)
      : {
          executionTimeMs: 0,
          planNodeType: "Unknown",
          scanType: "Unknown",
          rowsScanned: 0,
          sqlQuery: sql,
        },
  }
}

export async function getMapData(): Promise<MapData> {
  const [
    cities,
    zones,
    areas,
    warehouses,
    customers,
    drivers,
    orders,
    logs,
    counts,
  ] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        id: number
        name: string
        countryCode: string
        boundary: JsonGeometry
      }>
    >`
        SELECT id, name, country_code AS "countryCode", ST_AsGeoJSON(boundary)::json AS boundary
        FROM cities ORDER BY id LIMIT 1`,
    prisma.$queryRaw<
      Array<{
        id: number
        cityId: number
        name: string
        baseFee: number
        geom: JsonGeometry
      }>
    >`
        SELECT id, city_id AS "cityId", name, base_fee::float8 AS "baseFee", ST_AsGeoJSON(geom)::json AS geom
        FROM delivery_zones ORDER BY id`,
    prisma.$queryRaw<
      Array<{
        id: number
        cityId: number
        reason: string
        isActive: boolean
        validUntil: Date | null
        geom: JsonGeometry
      }>
    >`
        SELECT id, city_id AS "cityId", reason, is_active AS "isActive", valid_until AS "validUntil", ST_AsGeoJSON(geom)::json AS geom
        FROM restricted_areas ORDER BY id`,
    prisma.$queryRaw<
      Array<{
        id: number
        cityId: number
        name: string
        capacity: number
        location: JsonGeometry
      }>
    >`
        SELECT id, city_id AS "cityId", name, capacity, ST_AsGeoJSON(location)::json AS location
        FROM warehouses ORDER BY id`,
    prisma.$queryRaw<
      Array<{
        id: number
        fullName: string
        phone: string
        streetAddress: string
        addressPoint: JsonGeometry
      }>
    >`
        SELECT id, full_name AS "fullName", phone, street_address AS "streetAddress", ST_AsGeoJSON(address_point)::json AS "addressPoint"
        FROM customers WHERE address_point IS NOT NULL ORDER BY id DESC LIMIT 500`,
    prisma.$queryRaw<
      Array<{
        id: number
        fullName: string
        vehicleType: string
        status: string
        currentLocation: JsonGeometry
        updatedAt: Date
      }>
    >`
        SELECT id, full_name AS "fullName", vehicle_type AS "vehicleType", status,
          ST_AsGeoJSON(current_location)::json AS "currentLocation", updated_at AS "updatedAt"
        FROM drivers WHERE current_location IS NOT NULL ORDER BY id DESC LIMIT 1200`,
    prisma.$queryRaw<
      Array<{
        id: number
        warehouseId: number
        customerId: number
        driverId: number | null
        status: string
        deliveryFee: number
        deliveryRoute: JsonGeometry
        createdAt: Date
        deliveredAt: Date | null
      }>
    >`
        SELECT id, warehouse_id AS "warehouseId", customer_id AS "customerId", driver_id AS "driverId",
          status, delivery_fee::float8 AS "deliveryFee", ST_AsGeoJSON(delivery_route)::json AS "deliveryRoute",
          created_at AS "createdAt", delivered_at AS "deliveredAt"
        FROM orders WHERE delivery_route IS NOT NULL AND status IN ('PENDING','ASSIGNED','PICKED_UP','IN_TRANSIT')
        ORDER BY id DESC`,
    prisma.$queryRaw<
      Array<{
        id: bigint
        driverId: number
        orderId: number | null
        speedKmh: number
        recordedPoint: JsonGeometry
        recordedAt: Date
      }>
    >`
        SELECT id, driver_id AS "driverId", order_id AS "orderId", speed_kmh::float8 AS "speedKmh",
          ST_AsGeoJSON(recorded_point)::json AS "recordedPoint", recorded_at AS "recordedAt"
        FROM driver_gps_logs ORDER BY id DESC LIMIT 1000`,
    prisma.$queryRaw<
      Array<{ count: bigint }>
    >`SELECT COUNT(*)::bigint AS count FROM driver_gps_logs`,
  ])

  const cityRow = cities[0]
  const city: MapData["city"] = cityRow
    ? { ...cityRow, boundary: geometry(cityRow.boundary) }
    : {
        id: 0,
        name: "Casablanca-Mohammedia",
        countryCode: "MA",
        boundary: { type: "Polygon", coordinates: [] },
      }
  return {
    city,
    deliveryZones: zones.map((row) => ({ ...row, geom: geometry(row.geom) })),
    restrictedAreas: areas.map((row) => ({
      ...row,
      validUntil: row.validUntil?.toISOString() ?? "",
      geom: geometry(row.geom),
    })),
    warehouses: warehouses.map((row) => ({
      ...row,
      location: geometry(row.location),
    })),
    customers: customers.map((row) => ({
      ...row,
      addressPoint: geometry(row.addressPoint),
    })),
    drivers: drivers.map((row) => ({
      ...row,
      vehicleType:
        row.vehicleType === "BICYCLE"
          ? "BIKE"
          : row.vehicleType === "MOTORCYCLE"
            ? "SCOOTER"
            : "VAN",
      status: row.status as Driver["status"],
      currentLocation: geometry(row.currentLocation),
      updatedAt: row.updatedAt.toISOString(),
    })),
    orders: orders.map((row) => ({
      ...row,
      status: row.status as Order["status"],
      deliveryRoute: geometry(row.deliveryRoute),
      createdAt: row.createdAt.toISOString(),
      deliveredAt: row.deliveredAt?.toISOString() ?? null,
    })),
    driverGpsLogs: logs.map((row) => ({
      ...row,
      id: Number(row.id),
      recordedPoint: geometry(row.recordedPoint),
      recordedAt: row.recordedAt.toISOString(),
    })),
    telemetryRows: Number(counts[0]?.count ?? 0),
  }
}

const q1Sql = `SELECT w.id AS "warehouseId", w.city_id AS "warehouseCityId", w.name AS "warehouseName",
  w.capacity AS "warehouseCapacity", ST_AsGeoJSON(w.location)::json AS "warehouseLocation",
  d.id AS "driverId", d.full_name AS "driverName", d.vehicle_type AS "vehicleType", d.status AS "driverStatus",
  ST_AsGeoJSON(d.current_location)::json AS "driverLocation", d.updated_at AS "updatedAt",
  ST_Distance(d.current_location::geography, w.location::geography) / 1000.0 AS "distanceKm"
FROM drivers d CROSS JOIN warehouses w
WHERE w.id = $1 AND d.status = 'AVAILABLE' AND d.current_location IS NOT NULL
ORDER BY d.current_location <-> w.location LIMIT 3`

export async function nearestDrivers(warehouseId: number): Promise<Q1Result> {
  const { rows, metrics } = await measuredQuery<Record<string, unknown>>(
    q1Sql,
    [warehouseId]
  )
  const first = rows[0]
  const warehouse: Warehouse = first
    ? {
        id: Number(first.warehouseId),
        cityId: Number(first.warehouseCityId),
        name: String(first.warehouseName),
        capacity: Number(first.warehouseCapacity),
        location: coord(geometry(first.warehouseLocation)),
      }
    : {
        id: warehouseId,
        cityId: 0,
        name: "Unknown warehouse",
        capacity: 0,
        location: [0, 0],
      }
  return {
    kind: "q1",
    metrics,
    warehouse,
    rows: rows.map((row) => ({
      distanceKm: Number(row.distanceKm),
      driver: {
        id: Number(row.driverId),
        fullName: String(row.driverName),
        vehicleType:
          row.vehicleType === "BICYCLE"
            ? "BIKE"
            : row.vehicleType === "MOTORCYCLE"
              ? "SCOOTER"
              : "VAN",
        status: String(row.driverStatus) as Driver["status"],
        currentLocation: coord(geometry(row.driverLocation)),
        updatedAt: new Date(row.updatedAt as Date).toISOString(),
      },
    })),
  }
}

const q2CustomerSql = `WITH target AS (
  SELECT id, full_name AS label, address_point AS geom FROM customers WHERE id = $1 AND address_point IS NOT NULL
)
SELECT t.id AS "customerId", t.label, ST_AsGeoJSON(t.geom)::json AS point,
  z.id AS "zoneId", z.city_id AS "cityId", z.name AS "zoneName", z.base_fee::float8 AS "baseFee",
  ST_AsGeoJSON(z.geom)::json AS geom
FROM target t LEFT JOIN delivery_zones z ON ST_Contains(z.geom, t.geom) LIMIT 1`
const q2PointSql = `WITH target AS (
  SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326) AS geom
)
SELECT NULL::int AS "customerId", 'Pinned map location'::text AS label, ST_AsGeoJSON(t.geom)::json AS point,
  z.id AS "zoneId", z.city_id AS "cityId", z.name AS "zoneName", z.base_fee::float8 AS "baseFee",
  ST_AsGeoJSON(z.geom)::json AS geom
FROM target t LEFT JOIN delivery_zones z ON ST_Contains(z.geom, t.geom) LIMIT 1`

export async function lookupCustomerZone(input: {
  customerId?: number
  lat?: number
  lon?: number
}): Promise<Q2Result> {
  const sql = input.customerId !== undefined ? q2CustomerSql : q2PointSql
  const params =
    input.customerId !== undefined ? [input.customerId] : [input.lon, input.lat]
  const { rows, metrics } = await measuredQuery<Record<string, unknown>>(
    sql,
    params
  )
  const row = rows[0]
  if (input.customerId !== undefined && !row)
    throw new Error("Customer not found or has no address point")
  const point = row?.point ? coord(geometry(row.point)) : ([0, 0] as Coord)
  const zone: DeliveryZone | null =
    row?.zoneId == null
      ? null
      : {
          id: Number(row.zoneId),
          cityId: Number(row.cityId),
          name: String(row.zoneName),
          baseFee: Number(row.baseFee),
          geom: polygonCoords(geometry(row.geom)),
        }
  return {
    kind: "q2",
    metrics,
    point,
    label: String(row?.label ?? "Pinned map location"),
    zone,
  }
}

const q3Sql = `SELECT w.id AS "warehouseId", w.city_id AS "warehouseCityId", w.name AS "warehouseName",
  w.capacity AS "warehouseCapacity", ST_AsGeoJSON(w.location)::json AS "warehouseLocation",
  o.id AS "orderId", o.warehouse_id AS "orderWarehouseId", o.customer_id AS "customerId", o.driver_id AS "driverId",
  o.status, o.delivery_fee::float8 AS "deliveryFee", ST_AsGeoJSON(o.delivery_route)::json AS "deliveryRoute",
  o.created_at AS "createdAt", o.delivered_at AS "deliveredAt", c.full_name AS "customerName",
  c.phone, c.street_address AS "streetAddress", ST_AsGeoJSON(COALESCE(c.address_point, d.current_location))::json AS "addressPoint",
  LEAST(ST_Distance(c.address_point::geography, w.location::geography),
    COALESCE(ST_Distance(d.current_location::geography, w.location::geography), 'Infinity'::float8)) / 1000.0 AS "distanceKm"
FROM orders o JOIN customers c ON c.id = o.customer_id
JOIN warehouses w ON w.id = o.warehouse_id LEFT JOIN drivers d ON d.id = o.driver_id
WHERE w.id = $1 AND o.status IN ('PENDING','IN_TRANSIT')
  AND ((c.address_point && ST_Expand(w.location, $2 / 70000.0)
      AND ST_DWithin(c.address_point::geography, w.location::geography, $2))
    OR (d.current_location && ST_Expand(w.location, $2 / 70000.0)
      AND ST_DWithin(d.current_location::geography, w.location::geography, $2)))
ORDER BY "distanceKm"`

export async function ordersWithinRadius(
  warehouseId: number,
  radiusKm: number
): Promise<Q3Result> {
  const { rows, metrics } = await measuredQuery<Record<string, unknown>>(
    q3Sql,
    [warehouseId, radiusKm * 1000]
  )
  const first = rows[0]
  const warehouse: Warehouse = first
    ? {
        id: Number(first.warehouseId),
        cityId: Number(first.warehouseCityId),
        name: String(first.warehouseName),
        capacity: Number(first.warehouseCapacity),
        location: coord(geometry(first.warehouseLocation)),
      }
    : {
        id: warehouseId,
        cityId: 0,
        name: "Unknown warehouse",
        capacity: 0,
        location: [0, 0],
      }
  return {
    kind: "q3",
    metrics,
    warehouse,
    radiusKm,
    rows: rows.map((row) => ({
      distanceKm: Number(row.distanceKm),
      order: {
        id: Number(row.orderId),
        warehouseId: Number(row.orderWarehouseId),
        customerId: Number(row.customerId),
        driverId: row.driverId == null ? null : Number(row.driverId),
        status: String(row.status) as Order["status"],
        deliveryFee: Number(row.deliveryFee),
        deliveryRoute: row.deliveryRoute
          ? lineCoords(geometry(row.deliveryRoute))
          : [],
        createdAt: new Date(row.createdAt as Date).toISOString(),
        deliveredAt: row.deliveredAt
          ? new Date(row.deliveredAt as Date).toISOString()
          : null,
      },
      customer: {
        id: Number(row.customerId),
        fullName: String(row.customerName),
        phone: String(row.phone),
        streetAddress: String(row.streetAddress),
        addressPoint: coord(geometry(row.addressPoint)),
      },
    })),
  }
}

const q4Sql = `SELECT o.id AS "orderId", o.warehouse_id AS "warehouseId", o.customer_id AS "customerId", o.driver_id AS "driverId",
  o.status, o.delivery_fee::float8 AS "deliveryFee", ST_AsGeoJSON(o.delivery_route)::json AS "deliveryRoute",
  o.created_at AS "createdAt", o.delivered_at AS "deliveredAt", r.id AS "areaId", r.city_id AS "areaCityId",
  r.reason, r.is_active AS "isActive", r.valid_until AS "validUntil", ST_AsGeoJSON(r.geom)::json AS "areaGeom"
FROM orders o JOIN restricted_areas r ON ST_Intersects(o.delivery_route, r.geom)
WHERE r.is_active = TRUE AND o.delivery_route IS NOT NULL ORDER BY o.id`

export async function restrictedRouteAlerts(): Promise<Q4Result> {
  const { rows, metrics } = await measuredQuery<Record<string, unknown>>(q4Sql)
  const alerts: RestrictedAlertRow[] = rows.map((row) => ({
    order: {
      id: Number(row.orderId),
      warehouseId: Number(row.warehouseId),
      customerId: Number(row.customerId),
      driverId: row.driverId == null ? null : Number(row.driverId),
      status: String(row.status) as Order["status"],
      deliveryFee: Number(row.deliveryFee),
      deliveryRoute: lineCoords(geometry(row.deliveryRoute)),
      createdAt: new Date(row.createdAt as Date).toISOString(),
      deliveredAt: row.deliveredAt
        ? new Date(row.deliveredAt as Date).toISOString()
        : null,
    },
    area: {
      id: Number(row.areaId),
      cityId: Number(row.areaCityId),
      reason: String(row.reason),
      isActive: Boolean(row.isActive),
      validUntil: row.validUntil
        ? new Date(row.validUntil as Date).toISOString()
        : "",
      geom: polygonCoords(geometry(row.areaGeom)),
    },
  }))
  return { kind: "q4", metrics, rows: alerts }
}

const q5Sql = `SELECT z.id AS "zoneId", z.city_id AS "cityId", z.name, z.base_fee::float8 AS "baseFee",
  ST_AsGeoJSON(z.geom)::json AS geom, COUNT(o.id)::int AS "totalDeliveries",
  COALESCE(AVG(ST_Length(o.delivery_route::geography) / 1000.0), 0)::float8 AS "avgRouteKm"
FROM delivery_zones z LEFT JOIN customers c ON ST_Within(c.address_point, z.geom)
LEFT JOIN orders o ON o.customer_id = c.id AND o.delivery_route IS NOT NULL
GROUP BY z.id, z.city_id, z.name, z.base_fee, z.geom ORDER BY "totalDeliveries" DESC`

export async function districtPerformance(): Promise<Q5Result> {
  const { rows, metrics } = await measuredQuery<Record<string, unknown>>(q5Sql)
  const result: DistrictRow[] = rows.map((row) => ({
    zone: {
      id: Number(row.zoneId),
      cityId: Number(row.cityId),
      name: String(row.name),
      baseFee: Number(row.baseFee),
      geom: polygonCoords(geometry(row.geom)),
    },
    totalDeliveries: Number(row.totalDeliveries),
    avgRouteKm: Number(row.avgRouteKm),
  }))
  return { kind: "q5", metrics, rows: result }
}

export async function runSpatialQuery(
  kind: QueryKind,
  options: {
    warehouseId: number
    radiusKm: number
    customerId?: number
    lat?: number
    lon?: number
  }
): Promise<QueryResult> {
  switch (kind) {
    case "q1":
      return nearestDrivers(options.warehouseId)
    case "q2":
      return lookupCustomerZone(options)
    case "q3":
      return ordersWithinRadius(options.warehouseId, options.radiusKm)
    case "q4":
      return restrictedRouteAlerts()
    case "q5":
      return districtPerformance()
  }
}
