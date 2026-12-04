import type {
  Coord,
  Customer,
  DeliveryZone,
  Driver,
  Order,
  QueryMetrics,
  RestrictedArea,
  Warehouse,
} from "@/lib/geofleet-types"

export type QueryKind = "q1" | "q2" | "q3" | "q4" | "q5"

export interface QueryDefinition {
  id: QueryKind
  index: number
  tab: string
  short: string
  title: string
  tag: string
  description: string
  sql: string
}

export const QUERY_DEFS: Record<QueryKind, QueryDefinition> = {
  q1: {
    id: "q1",
    index: 1,
    tab: "Nearest",
    short: "Q1",
    title: "Nearest Available Drivers",
    tag: "KNN",
    description:
      "Rank the three closest available couriers to a warehouse using the <-> operator.",
    sql: `SELECT d.full_name, d.vehicle_type,
       ST_Distance(d.current_location::geography,
                   w.location::geography) / 1000 AS km
FROM drivers d, warehouses w
WHERE w.id = $1
  AND d.status = 'AVAILABLE'
ORDER BY d.current_location <-> w.location
LIMIT 3;`,
  },
  q2: {
    id: "q2",
    index: 2,
    tab: "Zone",
    short: "Q2",
    title: "Customer Zone & Fee Lookup",
    tag: "ST_Contains",
    description:
      "Resolve the district polygon that contains a customer address point.",
    sql: `SELECT z.name, z.base_fee
FROM delivery_zones z
WHERE ST_Contains(
  z.geom,
  ST_SetSRID(ST_Point($1, $2), 4326)
)
LIMIT 1;`,
  },
  q3: {
    id: "q3",
    index: 3,
    tab: "Radius",
    short: "Q3",
    title: "Active Orders Within Radius",
    tag: "ST_DWithin",
    description:
      "Buffer a warehouse and return every active order inside the perimeter.",
    sql: `SELECT o.id, o.status, c.full_name,
       ST_Distance(c.address_point::geography,
                   w.location::geography) / 1000 AS km
FROM orders o
JOIN customers c ON c.id = o.customer_id
CROSS JOIN warehouses w
WHERE w.id = $1
  AND o.status IN ('PENDING','ASSIGNED','PICKED_UP','IN_TRANSIT')
  AND ST_DWithin(
    c.address_point::geography,
    w.location::geography,
    $2
  )
ORDER BY km;`,
  },
  q4: {
    id: "q4",
    index: 4,
    tab: "Alerts",
    short: "Q4",
    title: "Restricted Area Route Alerts",
    tag: "ST_Intersects",
    description:
      "Scan active delivery routes against active restricted polygons.",
    sql: `SELECT o.id, r.reason, r.valid_until
FROM orders o
JOIN restricted_areas r
  ON ST_Intersects(o.delivery_route, r.geom)
WHERE r.is_active = TRUE
ORDER BY o.id;`,
  },
  q5: {
    id: "q5",
    index: 5,
    tab: "Stats",
    short: "Q5",
    title: "District Performance Aggregation",
    tag: "ST_Within",
    description:
      "Aggregate weekly deliveries and mean route length for each district.",
    sql: `SELECT z.name,
       COUNT(o.id) AS total_deliveries,
       ROUND(
         AVG(ST_Length(o.delivery_route::geography))::numeric / 1000,
         2
       ) AS avg_route_km
FROM delivery_zones z
JOIN customers c ON ST_Within(c.address_point, z.geom)
JOIN orders o ON o.customer_id = c.id
GROUP BY z.id, z.name
ORDER BY total_deliveries DESC;`,
  },
}

export const QUERY_ORDER: QueryKind[] = ["q1", "q2", "q3", "q4", "q5"]

export interface NearestDriverRow {
  driver: Driver
  distanceKm: number
}

export interface Q1Result {
  kind: "q1"
  metrics: QueryMetrics
  warehouse: Warehouse
  rows: NearestDriverRow[]
}

export interface Q2Result {
  kind: "q2"
  metrics: QueryMetrics
  point: Coord
  label: string
  zone: DeliveryZone | null
}

export interface RadiusOrderRow {
  order: Order
  customer: Customer
  distanceKm: number
}

export interface Q3Result {
  kind: "q3"
  metrics: QueryMetrics
  warehouse: Warehouse
  radiusKm: number
  rows: RadiusOrderRow[]
}

export interface RestrictedAlertRow {
  order: Order
  area: RestrictedArea
}

export interface Q4Result {
  kind: "q4"
  metrics: QueryMetrics
  rows: RestrictedAlertRow[]
}

export interface DistrictRow {
  zone: DeliveryZone
  totalDeliveries: number
  avgRouteKm: number
}

export interface Q5Result {
  kind: "q5"
  metrics: QueryMetrics
  rows: DistrictRow[]
}

export type QueryResult = Q1Result | Q2Result | Q3Result | Q4Result | Q5Result
