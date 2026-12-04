import type {
  City,
  Coord,
  Customer,
  DeliveryZone,
  Driver,
  DriverGpsLog,
  MapData,
  Order,
  QueryMetrics,
  RestrictedArea,
  Warehouse,
} from "@/lib/geofleet-types"
import type { QueryKind, QueryResult } from "@/lib/spatialQueries"

export interface SpatialEntities {
  city: City
  deliveryZones: DeliveryZone[]
  restrictedAreas: RestrictedArea[]
  warehouses: Warehouse[]
  customers: Customer[]
  drivers: Driver[]
  orders: Order[]
  driverGpsLogs: DriverGpsLog[]
  telemetryRows: number
}

export interface IndexStatus {
  enabled: boolean
  activeCount: number
  totalCount: number
  indexes: Array<{ name: string; enabled: boolean }>
  indexesAffected?: number
  durationMs?: number
}

function asCoord(geometry: MapData["city"]["boundary"]): Coord[] {
  return (geometry.coordinates as number[][][])[0].map(([lon, lat]) => [
    lat,
    lon,
  ])
}

function point(geometry: {
  coordinates: number[] | number[][] | number[][][]
}): Coord {
  const [lon, lat] = geometry.coordinates as number[]
  return [lat, lon]
}

function polygon(geometry: {
  coordinates: number[] | number[][] | number[][][]
}): Coord[] {
  return (geometry.coordinates as number[][][])[0].map(([lon, lat]) => [
    lat,
    lon,
  ])
}

function line(geometry: {
  coordinates: number[] | number[][] | number[][][]
}): Coord[] {
  return (geometry.coordinates as number[][]).map(([lon, lat]) => [lat, lon])
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init })
  const payload = await response.json()
  if (!response.ok) {
    throw new Error(payload.error ?? `Request failed (${response.status})`)
  }
  return payload as T
}

export async function loadSpatialEntities(): Promise<SpatialEntities> {
  const data = await request<MapData>("/api/map-data")
  return {
    city: { ...data.city, boundary: asCoord(data.city.boundary) },
    deliveryZones: data.deliveryZones.map((zone) => ({
      ...zone,
      geom: polygon(zone.geom),
    })),
    restrictedAreas: data.restrictedAreas.map((area) => ({
      ...area,
      geom: polygon(area.geom),
    })),
    warehouses: data.warehouses.map((warehouse) => ({
      ...warehouse,
      location: point(warehouse.location),
    })),
    customers: data.customers.map((customer) => ({
      ...customer,
      addressPoint: point(customer.addressPoint),
    })),
    drivers: data.drivers.map((driver) => ({
      ...driver,
      currentLocation: point(driver.currentLocation),
    })),
    orders: data.orders.map((order) => ({
      ...order,
      deliveryRoute: line(order.deliveryRoute),
    })),
    driverGpsLogs: data.driverGpsLogs.map((log) => ({
      ...log,
      recordedPoint: point(log.recordedPoint),
    })),
    telemetryRows: data.telemetryRows,
  }
}

export function getIndexStatus() {
  return request<IndexStatus>("/api/index/status")
}

export function toggleSpatialIndexes(enabled: boolean) {
  return request<IndexStatus>("/api/index/toggle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  })
}

export interface QueryOptions {
  warehouseId: number
  radiusKm: number
  customerId?: number
  lat?: number
  lon?: number
}

const endpoint: Record<QueryKind, string> = {
  q1: "nearest-drivers",
  q2: "customer-zone",
  q3: "orders-radius",
  q4: "restricted-alerts",
  q5: "district-stats",
}

export async function runQuery(
  kind: QueryKind,
  options: QueryOptions
): Promise<QueryResult> {
  const params = new URLSearchParams({
    warehouseId: String(options.warehouseId),
    radiusKm: String(options.radiusKm),
  })
  if (options.customerId !== undefined)
    params.set("customerId", String(options.customerId))
  if (options.lat !== undefined && options.lon !== undefined) {
    params.set("lat", String(options.lat))
    params.set("lon", String(options.lon))
  }
  const response = await request<{ data: QueryResult; metrics: QueryMetrics }>(
    `/api/queries/${endpoint[kind]}?${params.toString()}`
  )
  return response.data
}
