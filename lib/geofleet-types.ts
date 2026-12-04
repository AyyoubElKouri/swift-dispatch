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
