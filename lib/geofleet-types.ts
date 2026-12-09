export type Coord = [lat: number, lon: number]
export type GeoPoint = [lon: number, lat: number]

export type VehicleType = "BIKE" | "SCOOTER" | "VAN"
export type DriverStatus = "AVAILABLE" | "BUSY" | "OFFLINE"
export type OrderStatus =
  | "PENDING"
  | "ASSIGNED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "CANCELLED"

export interface City {
  id: number
  name: string
  countryCode: string
  boundary: Coord[]
}

export interface DeliveryZone {
  id: number
  cityId: number
  name: string
  baseFee: number
  geom: Coord[]
}

export interface RestrictedArea {
  id: number
  cityId: number
  reason: string
  isActive: boolean
  validUntil: string
  geom: Coord[]
}

export interface Warehouse {
  id: number
  cityId: number
  name: string
  capacity: number
  location: Coord
}

export interface Customer {
  id: number
  fullName: string
  phone: string
  streetAddress: string
  addressPoint: Coord
}

export interface Driver {
  id: number
  fullName: string
  vehicleType: VehicleType
  status: DriverStatus
  currentLocation: Coord
  updatedAt: string
}

export interface Order {
  id: number
  warehouseId: number
  customerId: number
  driverId: number | null
  status: OrderStatus
  deliveryFee: number
  deliveryRoute: Coord[]
  createdAt: string
  deliveredAt: string | null
}

export interface DriverGpsLog {
  id: number
  driverId: number
  orderId: number | null
  speedKmh: number
  recordedPoint: Coord
  recordedAt: string
}

export interface QueryMetrics {
  executionTimeMs: number
  planNodeType: string
  scanType: string
  rowsScanned: number
  sqlQuery: string
}

export interface GeoJsonGeometry {
  type: "Point" | "Polygon" | "LineString"
  coordinates: number[] | number[][] | number[][][]
}

export interface MapData {
  city: Omit<City, "boundary"> & { boundary: GeoJsonGeometry }
  deliveryZones: Array<Omit<DeliveryZone, "geom"> & { geom: GeoJsonGeometry }>
  restrictedAreas: Array<
    Omit<RestrictedArea, "geom"> & { geom: GeoJsonGeometry }
  >
  warehouses: Array<Omit<Warehouse, "location"> & { location: GeoJsonGeometry }>
  customers: Array<
    Omit<Customer, "addressPoint"> & { addressPoint: GeoJsonGeometry }
  >
  drivers: Array<
    Omit<Driver, "currentLocation"> & { currentLocation: GeoJsonGeometry }
  >
  orders: Array<
    Omit<Order, "deliveryRoute"> & { deliveryRoute: GeoJsonGeometry }
  >
  driverGpsLogs: Array<
    Omit<DriverGpsLog, "recordedPoint"> & { recordedPoint: GeoJsonGeometry }
  >
  telemetryRows: number
}

export interface LiveDriverPosition {
  driverId: number
  lat: number
  lon: number
  speedKmh: number
  heading: number
  status: DriverStatus
  recordedAt: string
}

export interface LiveZoneEvent {
  eventId: string
  driverId: number
  zoneId: number
  eventType: "ENTER" | "EXIT"
  recordedAt: string
}

export interface LiveAssignment {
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

export interface LiveSnapshot {
  ts: string
  drivers: LiveDriverPosition[]
  events: LiveZoneEvent[]
  assignments: LiveAssignment[]
  metrics: { drivers: number; events: number; assignments: number }
}

export interface DispatchCandidate {
  driverId: number
  rank: number
  distanceM: number
}

export interface OrderQuote {
  warehouseId: number
  warehouseName: string
  pickupLat: number
  pickupLon: number
  distanceKm: number
  zoneId: number | null
  zoneName: string | null
  baseFee: number
  perKm: number
  surge: number
  subtotal: number
  total: number
  pendingOrders: number
  availableDrivers: number
}

export interface CreatedOrder {
  id: number
  eventId: string
  status: string
  customerId: number
  warehouseId: number
  totalPrice: number
  distanceKm: number
  surgeMultiplier: number
  baseFee: number
  createdAt: string
  pickup: Coord
  dropoff: Coord
}

export interface OrderDraft {
  warehouseId: number
  pickup: Coord
  dropoff: Coord | null
}

export interface DispatchFocus {
  orderId: number
  pickup: Coord
  dropoff: Coord | null
  warehouseName: string | null
  customerName: string | null
  assignments: DispatchCandidate[]
  status?: OrderStatus | string
  driverId?: number | null
}

export interface OrderLifecycle {
  orderId: number
  status: OrderStatus
  driverId: number | null
  assignedAt: string | null
  deliveredAt: string | null
  pickup: Coord
  dropoff: Coord | null
  warehouseName: string
  customerName: string
}
