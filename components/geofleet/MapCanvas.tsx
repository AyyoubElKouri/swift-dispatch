"use client"

import { memo, useEffect, useMemo } from "react"
import L from "leaflet"
import { renderToStaticMarkup } from "react-dom/server"
import { Bike, MapPin, Truck, Warehouse as WarehouseIcon } from "lucide-react"
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  TileLayer,
  Tooltip,
  ZoomControl,
  useMap,
  useMapEvents,
} from "react-leaflet"

import type { Coord } from "@/lib/geofleet-types"
import type { SpatialEntities } from "@/lib/api-client"
import type { QueryResult } from "@/lib/spatialQueries"
import type { QueryKind } from "@/lib/spatialQueries"
import { cn } from "@/lib/utils"

export interface LayerState {
  zones: boolean
  restricted: boolean
  warehouses: boolean
  customers: boolean
  drivers: boolean
  routes: boolean
  telemetry: boolean
}

interface MapCanvasProps {
  entities: SpatialEntities
  darkMode: boolean
  activeQuery: QueryKind
  result: QueryResult | null
  layers: LayerState
  onToggleLayer: (key: keyof LayerState) => void
  onMapClick: (point: Coord) => void
}

const SAGE = "#3F503A"
const TERRACOTTA = "#C1592B"
const ALERT = "#B3261E"

const iconMarkup = (icon: React.ReactNode) => renderToStaticMarkup(icon)

const warehouseIcon = L.divIcon({
  className: "gf-marker-wrap",
  html: `<div class="gf-marker gf-marker-warehouse" title="Warehouse">${iconMarkup(
    <WarehouseIcon />
  )}</div>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
})

const customerIcon = L.divIcon({
  className: "gf-marker-wrap",
  html: `<div class="gf-marker gf-marker-customer" title="Customer">${iconMarkup(
    <MapPin />
  )}</div>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
})

const customerHighlightIcon = L.divIcon({
  className: "gf-marker-wrap",
  html: `<div class="gf-marker gf-marker-customer gf-marker-highlight" title="Active order destination">${iconMarkup(
    <MapPin />
  )}</div>`,
  iconSize: [26, 26],
  iconAnchor: [13, 13],
})

const probeIcon = L.divIcon({
  className: "gf-marker-wrap",
  html: `<div class="gf-marker gf-marker-probe" title="Probed point">${iconMarkup(
    <MapPin />
  )}</div>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
})

const driverIconCache = new Map<string, L.DivIcon>()

function driverIcon(
  vehicleType: string,
  status: string,
  rank?: number
): L.DivIcon {
  const key = `${vehicleType}-${status}-${rank ?? 0}`
  const cached = driverIconCache.get(key)
  if (cached) {
    return cached
  }

  const glyph = vehicleType === "VAN" ? <Truck /> : <Bike />
  const icon = L.divIcon({
    className: "gf-marker-wrap",
    html: `<div class="gf-marker gf-marker-driver gf-driver-${status.toLowerCase()}${
      rank ? " gf-marker-pulse" : ""
    }" title="${status} courier">${iconMarkup(glyph)}${
      rank ? `<span class="gf-rank">${rank}</span>` : ""
    }</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  })

  driverIconCache.set(key, icon)
  return icon
}

function point([lat, lon]: Coord): L.LatLngExpression {
  return [lat, lon]
}

function MapClickHandler({
  onMapClick,
}: {
  onMapClick: (point: Coord) => void
}) {
  useMapEvents({
    click(event) {
      onMapClick([event.latlng.lat, event.latlng.lng])
    },
  })
  return null
}

function FitCorridor({
  deliveryZones,
  warehouses,
}: Pick<SpatialEntities, "deliveryZones" | "warehouses">) {
  const map = useMap()

  useEffect(() => {
    const points = [
      ...deliveryZones.flatMap((zone) => zone.geom),
      ...warehouses.map((warehouse) => warehouse.location),
    ]
    const bounds = L.latLngBounds(points.map(point))
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [28, 28] })
  }, [map])

  return null
}

function FocusResult({ result }: { result: QueryResult | null }) {
  const map = useMap()

  useEffect(() => {
    if (!result) {
      return
    }

    if (result.kind === "q1") {
      const points = [
        result.warehouse.location,
        ...result.rows.map((row) => row.driver.currentLocation),
      ].map(point)
      map.flyToBounds(L.latLngBounds(points), {
        padding: [60, 60],
        maxZoom: 14,
        duration: 0.7,
      })
      return
    }

    if (result.kind === "q2") {
      if (result.zone) {
        map.flyToBounds(L.latLngBounds(result.zone.geom.map(point)), {
          padding: [80, 80],
          maxZoom: 14,
          duration: 0.7,
        })
      } else {
        map.flyTo(point(result.point), 14, { duration: 0.7 })
      }
      return
    }

    if (result.kind === "q3") {
      const [lat, lon] = result.warehouse.location
      const bounds = L.latLng(lat, lon).toBounds(result.radiusKm * 2200)
      map.flyToBounds(bounds, {
        padding: [40, 40],
        maxZoom: 14,
        duration: 0.7,
      })
      return
    }

    if (result.kind === "q4") {
      const points = result.rows.flatMap((row) => [
        ...row.area.geom,
        ...row.order.deliveryRoute,
      ])
      if (points.length > 0) {
        map.flyToBounds(L.latLngBounds(points.map(point)), {
          padding: [60, 60],
          maxZoom: 13,
          duration: 0.7,
        })
      }
      return
    }

    if (result.kind === "q5") {
      const points = result.rows.flatMap((row) => row.zone.geom)
      if (points.length > 0) {
        map.flyToBounds(L.latLngBounds(points.map(point)), {
          padding: [40, 40],
          maxZoom: 12,
          duration: 0.7,
        })
      }
    }
  }, [map, result])

  return null
}

function MapCanvas({
  entities,
  darkMode,
  activeQuery,
  result,
  layers,
  onToggleLayer,
  onMapClick,
}: MapCanvasProps) {
  const {
    city,
    customers,
    deliveryZones,
    driverGpsLogs,
    drivers,
    orders,
    restrictedAreas,
    warehouses,
  } = entities
  const overlay = useMemo(() => {
    if (!result) {
      return {
        highlightZoneId: null as number | null,
        warehouseId: null as number | null,
        highlightedDriverIds: new Map<number, number>(),
        highlightCustomerIds: new Set<number>(),
        flaggedOrderIds: new Set<number>(),
        alertAreaIds: new Set<number>(),
      }
    }

    if (result.kind === "q1") {
      return {
        highlightZoneId: null,
        warehouseId: result.warehouse.id,
        highlightedDriverIds: new Map(
          result.rows.map((row, index) => [row.driver.id, index + 1])
        ),
        highlightCustomerIds: new Set<number>(),
        flaggedOrderIds: new Set<number>(),
        alertAreaIds: new Set<number>(),
      }
    }

    if (result.kind === "q2") {
      return {
        highlightZoneId: result.zone?.id ?? null,
        warehouseId: null,
        highlightedDriverIds: new Map<number, number>(),
        highlightCustomerIds: new Set<number>(),
        flaggedOrderIds: new Set<number>(),
        alertAreaIds: new Set<number>(),
      }
    }

    if (result.kind === "q3") {
      return {
        highlightZoneId: null,
        warehouseId: result.warehouse.id,
        highlightedDriverIds: new Map<number, number>(),
        highlightCustomerIds: new Set(
          result.rows.map((row) => row.customer.id)
        ),
        flaggedOrderIds: new Set<number>(),
        alertAreaIds: new Set<number>(),
      }
    }

    if (result.kind === "q4") {
      return {
        highlightZoneId: null,
        warehouseId: null,
        highlightedDriverIds: new Map<number, number>(),
        highlightCustomerIds: new Set<number>(),
        flaggedOrderIds: new Set(result.rows.map((row) => row.order.id)),
        alertAreaIds: new Set(result.rows.map((row) => row.area.id)),
      }
    }

    return {
      highlightZoneId: null,
      warehouseId: null,
      highlightedDriverIds: new Map<number, number>(),
      highlightCustomerIds: new Set<number>(),
      flaggedOrderIds: new Set<number>(),
      alertAreaIds: new Set<number>(),
    }
  }, [result])

  const zoneStats = useMemo(() => {
    if (result?.kind !== "q5") {
      return new Map<number, { total: number; avg: number }>()
    }

    return new Map(
      result.rows.map((row) => [
        row.zone.id,
        { total: row.totalDeliveries, avg: row.avgRouteKm },
      ])
    )
  }, [result])

  const mapBounds =
    city.boundary.length > 0
      ? L.latLngBounds(city.boundary.map(point)).pad(0.12)
      : undefined

  return (
    <div className="relative h-full min-h-[440px] w-full overflow-hidden bg-secondary dark:bg-[#17201b]">
      <MapContainer
        center={[33.635, -7.5]}
        zoom={11}
        minZoom={10}
        maxBounds={mapBounds}
        maxBoundsViscosity={1}
        zoomControl={false}
        scrollWheelZoom
        wheelPxPerZoomLevel={240}
        wheelDebounceTime={100}
        className="h-full w-full"
      >
        <TileLayer
          key={darkMode ? "osm-dark-styled" : "osm-light-styled"}
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <FitCorridor deliveryZones={deliveryZones} warehouses={warehouses} />
        <FocusResult result={result} />
        <MapClickHandler onMapClick={onMapClick} />
        <ZoomControl position="bottomright" />

        <Polygon
          positions={city.boundary.map(point)}
          pathOptions={{
            color: SAGE,
            weight: 1.2,
            opacity: 0.4,
            dashArray: "2 7",
            fillColor: SAGE,
            fillOpacity: 0.015,
          }}
        />

        {layers.zones
          ? deliveryZones.map((zone) => {
              const active = zone.id === overlay.highlightZoneId
              const stats = zoneStats.get(zone.id)

              return (
                <Polygon
                  key={`zone-${zone.id}`}
                  positions={zone.geom.map(point)}
                  pathOptions={{
                    color: active ? TERRACOTTA : SAGE,
                    weight: active ? 3.5 : 1.5,
                    opacity: active ? 0.95 : 0.55,
                    fillColor: active ? TERRACOTTA : SAGE,
                    fillOpacity: active ? 0.24 : stats ? 0.16 : 0.09,
                  }}
                >
                  <Tooltip
                    permanent
                    direction="center"
                    className="gf-zone-label"
                    opacity={1}
                  >
                    <div className="gf-zone-chip">
                      <p className="gf-zone-name">{zone.name}</p>
                      {stats ? (
                        <p className="gf-zone-sub">
                          {stats.total} deliveries · {stats.avg.toFixed(1)} km
                          avg
                        </p>
                      ) : (
                        <p className="gf-zone-sub">{zone.baseFee} MAD base</p>
                      )}
                    </div>
                  </Tooltip>
                </Polygon>
              )
            })
          : null}

        {layers.restricted
          ? restrictedAreas.map((area) => {
              const alert = overlay.alertAreaIds.has(area.id)
              return (
                <Polygon
                  key={`restricted-${area.id}`}
                  positions={area.geom.map(point)}
                  pathOptions={{
                    color: alert ? ALERT : TERRACOTTA,
                    weight: alert ? 3.5 : 2,
                    dashArray: alert ? undefined : "5 5",
                    fillColor: alert ? ALERT : TERRACOTTA,
                    fillOpacity: alert ? 0.42 : 0.2,
                  }}
                >
                  <Tooltip sticky className="gf-info-tooltip">
                    <p className="font-semibold">{area.reason}</p>
                    <p className="text-muted-foreground">
                      Restricted · until{" "}
                      {new Date(area.validUntil).toLocaleDateString("en-GB", {
                        day: "2-digit",
                        month: "short",
                      })}
                    </p>
                  </Tooltip>
                </Polygon>
              )
            })
          : null}

        {layers.routes
          ? orders.map((order) => {
              const flagged = overlay.flaggedOrderIds.has(order.id)
              return (
                <Polyline
                  key={`route-${order.id}`}
                  positions={order.deliveryRoute.map(point)}
                  pathOptions={{
                    color: flagged ? ALERT : SAGE,
                    weight: flagged ? 5 : 2,
                    opacity: flagged ? 0.95 : 0.5,
                    dashArray: flagged ? "8 5" : undefined,
                    lineCap: "round",
                  }}
                >
                  <Tooltip sticky className="gf-info-tooltip">
                    <p className="font-semibold">
                      Order #{order.id} · {order.status.replace("_", " ")}
                    </p>
                    <p className="text-muted-foreground">
                      Fee {order.deliveryFee} MAD
                    </p>
                  </Tooltip>
                </Polyline>
              )
            })
          : null}

        {layers.telemetry
          ? driverGpsLogs.map((log) => (
              <CircleMarker
                key={`gps-${log.id}`}
                center={point(log.recordedPoint)}
                radius={2.3}
                pathOptions={{
                  color: "#6B7A5A",
                  fillColor: "#6B7A5A",
                  fillOpacity: 0.7,
                  weight: 1,
                }}
              />
            ))
          : null}

        {layers.warehouses
          ? warehouses.map((warehouse) => {
              const active = warehouse.id === overlay.warehouseId
              return (
                <Marker
                  key={`warehouse-${warehouse.id}`}
                  position={point(warehouse.location)}
                  icon={warehouseIcon}
                  zIndexOffset={active ? 500 : 200}
                >
                  <Tooltip direction="top" offset={[0, -14]}>
                    <p className="font-semibold">{warehouse.name}</p>
                    <p className="text-muted-foreground">
                      Capacity {warehouse.capacity} parcels
                    </p>
                  </Tooltip>
                </Marker>
              )
            })
          : null}

        {layers.customers
          ? customers.map((customer) => {
              const highlighted = overlay.highlightCustomerIds.has(customer.id)
              return (
                <Marker
                  key={`customer-${customer.id}`}
                  position={point(customer.addressPoint)}
                  icon={highlighted ? customerHighlightIcon : customerIcon}
                  zIndexOffset={highlighted ? 450 : 100}
                >
                  <Tooltip direction="top" offset={[0, -10]}>
                    <p className="font-semibold">{customer.fullName}</p>
                    <p className="text-muted-foreground">
                      {customer.streetAddress}
                    </p>
                  </Tooltip>
                </Marker>
              )
            })
          : null}

        {layers.drivers
          ? drivers.map((driver) => {
              const rank = overlay.highlightedDriverIds.get(driver.id)
              return (
                <Marker
                  key={`driver-${driver.id}`}
                  position={point(driver.currentLocation)}
                  icon={driverIcon(driver.vehicleType, driver.status, rank)}
                  zIndexOffset={rank ? 600 : 300}
                >
                  <Tooltip direction="top" offset={[0, -12]}>
                    <p className="font-semibold">{driver.fullName}</p>
                    <p className="text-muted-foreground">
                      {driver.vehicleType} · {driver.status}
                    </p>
                  </Tooltip>
                </Marker>
              )
            })
          : null}

        {activeQuery === "q1" && result?.kind === "q1"
          ? result.rows.map((row, index) => (
              <Polyline
                key={`distance-${row.driver.id}`}
                positions={[
                  point(result.warehouse.location),
                  point(row.driver.currentLocation),
                ]}
                pathOptions={{
                  color: TERRACOTTA,
                  weight: 2.2,
                  opacity: 0.95,
                  dashArray: "5 7",
                }}
              >
                <Tooltip
                  permanent
                  direction="top"
                  className="gf-line-label"
                  opacity={1}
                >
                  {index + 1} · {row.distanceKm.toFixed(2)} km
                </Tooltip>
              </Polyline>
            ))
          : null}

        {activeQuery === "q3" && result?.kind === "q3" ? (
          <>
            <Circle
              center={point(result.warehouse.location)}
              radius={result.radiusKm * 1000}
              pathOptions={{
                color: SAGE,
                weight: 2.5,
                opacity: 0.85,
                fillColor: SAGE,
                fillOpacity: 0.08,
                dashArray: "6 6",
              }}
            >
              <Tooltip permanent direction="top" className="gf-line-label">
                {result.radiusKm.toFixed(1)} km radius
              </Tooltip>
            </Circle>
            {result.rows.map((row) => (
              <Polyline
                key={`radius-${row.order.id}`}
                positions={[
                  point(result.warehouse.location),
                  point(row.customer.addressPoint),
                ]}
                pathOptions={{
                  color: TERRACOTTA,
                  weight: 1.4,
                  opacity: 0.55,
                  dashArray: "3 6",
                }}
              />
            ))}
          </>
        ) : null}

        {activeQuery === "q2" && result?.kind === "q2" ? (
          <Marker
            position={point(result.point)}
            icon={probeIcon}
            zIndexOffset={700}
          >
            <Tooltip permanent direction="top" offset={[0, -16]}>
              <p className="font-semibold">
                {result.zone ? result.zone.name : "Outside all zones"}
              </p>
              <p className="text-muted-foreground">
                {result.zone
                  ? `${result.zone.baseFee} MAD base fee`
                  : result.label}
              </p>
            </Tooltip>
          </Marker>
        ) : null}
      </MapContainer>
    </div>
  )
}

export default memo(MapCanvas)
