"use client"

import { memo, useEffect, useMemo, useRef, useState } from "react"
import L from "leaflet"
import { renderToStaticMarkup } from "react-dom/server"
import {
  Bike,
  ChevronDown,
  ChevronUp,
  MapPin,
  Truck,
  Warehouse as WarehouseIcon,
} from "lucide-react"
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

import type { Coord, DispatchFocus, OrderDraft } from "@/lib/geofleet-types"
import type { SpatialEntities } from "@/lib/api-client"
import type { QueryResult } from "@/lib/spatialQueries"
import type { QueryKind } from "@/lib/spatialQueries"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

export interface LayerState {
  zones: boolean
  restricted: boolean
  warehouses: boolean
  customers: boolean
  orders: boolean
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
  liveDrivers?: Array<{
    driverId: number
    lat: number
    lon: number
    status: string
    speedKmh: number
  }>
  dispatchFocus?: DispatchFocus | null
  onClearDispatchFocus?: () => void
  orderDraft?: OrderDraft | null
  pickMode?: boolean
  demoMode?: boolean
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

function pointInCityBoundary([lat, lon]: Coord, boundary: Coord[]): boolean {
  if (boundary.length < 3) return true
  let inside = false
  for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i++) {
    const [latI, lonI] = boundary[i]
    const [latJ, lonJ] = boundary[j]
    const intersects =
      lonI > lon !== lonJ > lon &&
      lat < ((latJ - latI) * (lon - lonI)) / (lonJ - lonI || 1e-12) + latI
    if (intersects) inside = !inside
  }
  return inside
}

const STATUS_COLORS: Record<string, { color: string; fill: string }> = {
  AVAILABLE: { color: "#2F855A", fill: "#48BB78" },
  BUSY: { color: "#C05621", fill: "#ED8936" },
  OFFLINE: { color: "#718096", fill: "#A0AEC0" },
}

const ORDER_STATUS_COLORS: Record<string, { color: string; fill: string }> = {
  PENDING: { color: "#B7791F", fill: "#ECC94B" },
  ASSIGNED: { color: "#2B6CB0", fill: "#63B3ED" },
  PICKED_UP: { color: "#6B46C1", fill: "#B794F4" },
  IN_TRANSIT: { color: "#3F503A", fill: "#68D391" },
  DELIVERED: { color: "#2F855A", fill: "#48BB78" },
  CANCELLED: { color: "#9B2C2C", fill: "#FC8181" },
}

function orderStatusColor(status: string) {
  return ORDER_STATUS_COLORS[status] ?? ORDER_STATUS_COLORS.PENDING
}

function trafficColor(speedKmh: number) {
  if (speedKmh < 12) return "#B3261E"
  if (speedKmh <= 25) return "#C05621"
  return "#2F855A"
}

function sampleEvenly<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items
  const step = items.length / max
  return Array.from(
    { length: max },
    (_, index) => items[Math.floor(index * step)]
  )
}

function statusColor(status: string) {
  return STATUS_COLORS[status] ?? STATUS_COLORS.OFFLINE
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
  }, [deliveryZones, map, warehouses])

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

type DriverLookupEntry = {
  lat: number
  lon: number
  status: string
  speedKmh: number
  vehicleType: string
}

function FocusDispatch({
  focus,
  driverLookup,
}: {
  focus: DispatchFocus | null
  driverLookup: Map<number, DriverLookupEntry>
}) {
  const map = useMap()
  const lookupRef = useRef(driverLookup)
  useEffect(() => {
    lookupRef.current = driverLookup
  }, [driverLookup])

  useEffect(() => {
    if (!focus) return
    const points: Coord[] = [focus.pickup]
    if (focus.dropoff) points.push(focus.dropoff)
    for (const assignment of focus.assignments) {
      const driver = lookupRef.current.get(assignment.driverId)
      if (driver) points.push([driver.lat, driver.lon])
    }
    if (points.length > 1) {
      map.flyToBounds(L.latLngBounds(points.map(point)), {
        padding: [70, 70],
        maxZoom: 15,
        duration: 0.8,
      })
    } else {
      map.flyTo(point(focus.pickup), 14, { duration: 0.8 })
    }
  }, [focus, map])

  return null
}

function FocusDraft({ draft }: { draft: OrderDraft | null }) {
  const map = useMap()
  const lastKey = useRef("")

  useEffect(() => {
    if (!draft) return
    const key = `${draft.pickup.join(",")}|${draft.dropoff?.join(",") ?? ""}`
    if (lastKey.current === key) return
    lastKey.current = key
    const points: Coord[] = [draft.pickup]
    if (draft.dropoff) points.push(draft.dropoff)
    if (points.length > 1) {
      map.flyToBounds(L.latLngBounds(points.map(point)), {
        padding: [70, 70],
        maxZoom: 15,
        duration: 0.7,
      })
    } else {
      map.flyTo(point(draft.pickup), 14, { duration: 0.7 })
    }
  }, [draft, map])

  return null
}

function MapCanvas({
  entities,
  darkMode,
  activeQuery,
  result,
  layers,
  liveDrivers = [],
  dispatchFocus = null,
  onClearDispatchFocus,
  orderDraft = null,
  pickMode = false,
  demoMode = true,
  onMapClick,
}: MapCanvasProps) {
  const { t } = useI18n()
  const [legendOpen, setLegendOpen] = useState(true)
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

  const driverLookup = useMemo(() => {
    const lookup = new Map<number, DriverLookupEntry>()
    for (const driver of drivers) {
      lookup.set(driver.id, {
        lat: driver.currentLocation[0],
        lon: driver.currentLocation[1],
        status: driver.status,
        speedKmh: 0,
        vehicleType: driver.vehicleType,
      })
    }
    for (const driver of liveDrivers) {
      const previous = lookup.get(driver.driverId)
      lookup.set(driver.driverId, {
        lat: driver.lat,
        lon: driver.lon,
        status: driver.status,
        speedKmh: driver.speedKmh,
        vehicleType: previous?.vehicleType ?? "MOTORCYCLE",
      })
    }
    return lookup
  }, [drivers, liveDrivers])

  const bestCandidate = dispatchFocus
    ? [...dispatchFocus.assignments].sort((a, b) => a.rank - b.rank)[0]
    : null

  const customerLookup = useMemo(
    () =>
      new Map(customers.map((customer) => [customer.id, customer.fullName])),
    [customers]
  )

  const displayCustomers = useMemo(() => {
    if (!demoMode) return customers
    const highlighted = customers.filter((customer) =>
      overlay.highlightCustomerIds.has(customer.id)
    )
    return Array.from(
      new Map(
        [...sampleEvenly(customers, 20), ...highlighted].map((customer) => [
          customer.id,
          customer,
        ])
      ).values()
    )
  }, [customers, demoMode, overlay.highlightCustomerIds])

  const displayOrders = useMemo(() => {
    if (!demoMode) return orders
    const flagged = orders.filter((order) =>
      overlay.flaggedOrderIds.has(order.id)
    )
    return Array.from(
      new Map(
        [...sampleEvenly(orders, 20), ...flagged].map((order) => [
          order.id,
          order,
        ])
      ).values()
    )
  }, [orders, demoMode, overlay.flaggedOrderIds])

  const displayLiveDrivers = useMemo(() => {
    if (!demoMode) return liveDrivers
    const focusIds = new Set(
      dispatchFocus?.assignments.map((assignment) => assignment.driverId) ?? []
    )
    const important = liveDrivers.filter(
      (driver) =>
        focusIds.has(driver.driverId) ||
        overlay.highlightedDriverIds.has(driver.driverId)
    )
    return Array.from(
      new Map(
        [...sampleEvenly(liveDrivers, 80), ...important].map((driver) => [
          driver.driverId,
          driver,
        ])
      ).values()
    )
  }, [liveDrivers, demoMode, dispatchFocus, overlay.highlightedDriverIds])

  const displayGpsLogs = useMemo(
    () => (demoMode ? sampleEvenly(driverGpsLogs, 120) : driverGpsLogs),
    [driverGpsLogs, demoMode]
  )

  const mapBounds =
    city.boundary.length > 0
      ? L.latLngBounds(city.boundary.map(point)).pad(0.12)
      : undefined

  return (
    <div
      className={cn(
        "relative h-full min-h-[440px] w-full overflow-hidden bg-secondary dark:bg-[#17201b]",
        pickMode && "cursor-crosshair"
      )}
    >
      <div className="pointer-events-none absolute start-3 top-3 z-[500] rounded-md border border-border/80 bg-card/90 px-2.5 py-2 text-[10px] shadow-sm backdrop-blur">
        <p className="font-semibold text-foreground">{t("map.title")}</p>
        <p className="text-muted-foreground">{t("map.hint")}</p>
        {demoMode ? (
          <p className="mt-1 max-w-64 text-terracotta">{t("map.demoBadge")}</p>
        ) : null}
      </div>
      {dispatchFocus ? (
        <div className="absolute end-3 top-3 z-[500] w-60 rounded-md border border-terracotta/40 bg-card/95 px-2.5 py-2 text-[10px] shadow-md backdrop-blur">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-terracotta">
              {t("map.dispatchFocus")}
            </p>
            {onClearDispatchFocus ? (
              <button
                type="button"
                onClick={onClearDispatchFocus}
                className="rounded border border-border/70 px-1.5 py-0.5 text-[9px] text-muted-foreground transition-colors hover:bg-muted"
              >
                {t("map.clearFocus")}
              </button>
            ) : null}
          </div>
          <p className="mt-1 font-mono text-sm font-semibold text-foreground">
            #{dispatchFocus.orderId}
          </p>
          {dispatchFocus.warehouseName || dispatchFocus.customerName ? (
            <p className="mt-0.5 text-muted-foreground">
              {dispatchFocus.warehouseName ?? t("map.warehouse")} →{" "}
              {dispatchFocus.customerName ?? t("map.customer")}
            </p>
          ) : null}
          {dispatchFocus.status ? (
            <p className="mt-1">
              <span className="rounded-full border border-terracotta/40 bg-terracotta/10 px-1.5 py-0.5 font-semibold text-terracotta">
                {t(
                  `lifecycle.${dispatchFocus.status.toLowerCase()}` as
                    | "lifecycle.pending"
                    | "lifecycle.assigned"
                    | "lifecycle.picked_up"
                    | "lifecycle.in_transit"
                    | "lifecycle.delivered"
                    | "lifecycle.cancelled"
                )}
              </span>
              {dispatchFocus.driverId ? (
                <span className="ms-1 font-mono font-semibold text-foreground">
                  D{dispatchFocus.driverId}
                </span>
              ) : null}
            </p>
          ) : null}
          {bestCandidate ? (
            <p className="mt-1 text-foreground">
              {t("map.bestDriver")}:{" "}
              <span className="font-mono font-semibold">
                D{bestCandidate.driverId}
              </span>{" "}
              · {(bestCandidate.distanceM / 1000).toFixed(2)} km
            </p>
          ) : null}
          <p className="mt-0.5 text-muted-foreground">
            {dispatchFocus.assignments.length} {t("map.candidates")} ·{" "}
            {t("map.searchRadius")}
          </p>
        </div>
      ) : null}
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
        preferCanvas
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
        <FocusDraft draft={orderDraft} />
        <FocusDispatch focus={dispatchFocus} driverLookup={driverLookup} />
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
                    fillOpacity: active ? 0.18 : 0.12,
                  }}
                >
                  {active || stats ? (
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
                            {stats.total} · {stats.avg.toFixed(1)} km
                          </p>
                        ) : (
                          <p className="gf-zone-sub">{zone.baseFee} MAD</p>
                        )}
                      </div>
                    </Tooltip>
                  ) : (
                    <Tooltip sticky className="gf-info-tooltip">
                      <p className="font-semibold">{zone.name}</p>
                      <p className="text-muted-foreground">
                        {zone.baseFee} MAD
                      </p>
                    </Tooltip>
                  )}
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
                      {t("map.restrictedUntil")}{" "}
                      {new Date(area.validUntil).toLocaleDateString("fr-FR", {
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
          ? orders
              .filter(
                (o) =>
                  overlay.flaggedOrderIds.has(o.id) || o.status === "IN_TRANSIT"
              )
              .slice(0, 250)
              .map((order) => {
                const flagged = overlay.flaggedOrderIds.has(order.id)
                return (
                  <Polyline
                    key={`route-${order.id}`}
                    positions={order.deliveryRoute.map(point)}
                    pathOptions={{
                      color: flagged ? ALERT : SAGE,
                      weight: flagged ? 5 : 1.6,
                      opacity: flagged ? 0.95 : 0.35,
                      dashArray: flagged ? "8 5" : undefined,
                      lineCap: "round",
                    }}
                  >
                    <Tooltip sticky className="gf-info-tooltip">
                      <p className="font-semibold">
                        {flagged ? t("map.routeAlert") : t("map.route")}: #
                        {order.id}
                      </p>
                      <p className="text-muted-foreground">
                        {order.status.replace("_", " ")} · {order.deliveryFee}{" "}
                        MAD
                      </p>
                      {order.deliveryRoute.length > 1 ? (
                        <p className="mt-1 text-[10px] text-muted-foreground">
                          {order.deliveryRoute.length - 1}{" "}
                          {order.deliveryRoute.length - 1 > 1
                            ? t("map.segments")
                            : t("map.segment")}
                          {" · "}
                          {t("map.simulatedRoute")}
                        </p>
                      ) : null}
                    </Tooltip>
                  </Polyline>
                )
              })
          : null}

        {layers.telemetry
          ? displayGpsLogs.map((log) => {
              const color = trafficColor(log.speedKmh)
              return (
                <CircleMarker
                  key={`gps-${log.id}`}
                  center={point(log.recordedPoint)}
                  radius={2.2}
                  pathOptions={{
                    color,
                    fillColor: color,
                    fillOpacity: 0.55,
                    weight: 0.5,
                  }}
                />
              )
            })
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
          ? displayCustomers.map((customer) => {
              const highlighted = overlay.highlightCustomerIds.has(customer.id)
              const position = point(customer.addressPoint)

              if (highlighted) {
                return (
                  <Marker
                    key={`customer-${customer.id}`}
                    position={position}
                    icon={customerHighlightIcon}
                    zIndexOffset={450}
                  >
                    <Tooltip direction="top" offset={[0, -10]}>
                      <p className="font-semibold">{customer.fullName}</p>
                      <p className="text-muted-foreground">
                        {customer.streetAddress}
                      </p>
                    </Tooltip>
                  </Marker>
                )
              }

              return (
                <CircleMarker
                  key={`customer-${customer.id}`}
                  center={position as [number, number]}
                  radius={2.5}
                  pathOptions={{
                    color: "#8A6D3B",
                    weight: 0.7,
                    fillColor: "#C9A227",
                    fillOpacity: 0.7,
                  }}
                >
                  <Tooltip direction="top" offset={[0, -3]}>
                    <p className="font-semibold">{customer.fullName}</p>
                    <p className="text-muted-foreground">
                      {customer.streetAddress}
                    </p>
                    <p className="text-muted-foreground">{customer.phone}</p>
                  </Tooltip>
                </CircleMarker>
              )
            })
          : null}

        {layers.orders
          ? displayOrders.map((order) => {
              const destination =
                order.deliveryRoute[order.deliveryRoute.length - 1]
              if (!destination) return null
              const oc = orderStatusColor(order.status)
              return (
                <CircleMarker
                  key={`order-${order.id}`}
                  center={point(destination) as [number, number]}
                  radius={4}
                  pathOptions={{
                    color: oc.color,
                    weight: 1.4,
                    fillColor: oc.fill,
                    fillOpacity: 0.9,
                  }}
                >
                  <Tooltip direction="top" offset={[0, -5]}>
                    <p className="font-semibold">
                      #{order.id} · {order.status}
                    </p>
                    <p className="text-muted-foreground">
                      {customerLookup.get(order.customerId) ??
                        t("map.customer")}{" "}
                      · {order.deliveryFee} MAD
                    </p>
                  </Tooltip>
                </CircleMarker>
              )
            })
          : null}

        {layers.drivers
          ? displayLiveDrivers.length > 0
            ? displayLiveDrivers
                .filter((d) =>
                  pointInCityBoundary([d.lat, d.lon], city.boundary)
                )
                .map((d) => {
                  const sc = statusColor(d.status)
                  return (
                    <CircleMarker
                      key={`live-driver-${d.driverId}`}
                      center={[d.lat, d.lon]}
                      radius={3.5}
                      pathOptions={{
                        color: sc.color,
                        weight: 1,
                        fillColor: sc.fill,
                        fillOpacity: 0.9,
                      }}
                    >
                      <Tooltip direction="top" offset={[0, -4]}>
                        <p className="font-semibold">Driver #{d.driverId}</p>
                        <p className="text-muted-foreground">
                          {d.status} · {d.speedKmh.toFixed(1)} km/h
                        </p>
                      </Tooltip>
                    </CircleMarker>
                  )
                })
            : drivers
                .filter((driver) => {
                  const coordinate = point(driver.currentLocation) as [
                    number,
                    number,
                  ]
                  return (
                    pointInCityBoundary(coordinate, city.boundary) &&
                    (overlay.highlightedDriverIds.has(driver.id) ||
                      driver.status !== "OFFLINE")
                  )
                })
                .slice(0, demoMode ? 40 : 300)
                .map((driver) => {
                  const rank = overlay.highlightedDriverIds.get(driver.id)
                  const sc = statusColor(driver.status)
                  return rank ? (
                    <Marker
                      key={`driver-${driver.id}`}
                      position={point(driver.currentLocation)}
                      icon={driverIcon(driver.vehicleType, driver.status, rank)}
                      zIndexOffset={600}
                    >
                      <Tooltip direction="top" offset={[0, -12]}>
                        <p className="font-semibold">{driver.fullName}</p>
                        <p className="text-muted-foreground">
                          {driver.vehicleType} · {driver.status}
                        </p>
                      </Tooltip>
                    </Marker>
                  ) : (
                    <CircleMarker
                      key={`driver-${driver.id}`}
                      center={point(driver.currentLocation) as [number, number]}
                      radius={3}
                      pathOptions={{
                        color: sc.color,
                        weight: 1,
                        fillColor: sc.fill,
                        fillOpacity: 0.85,
                      }}
                    >
                      <Tooltip direction="top" offset={[0, -4]}>
                        <p className="font-semibold">{driver.fullName}</p>
                        <p className="text-muted-foreground">
                          {driver.vehicleType} · {driver.status}
                        </p>
                      </Tooltip>
                    </CircleMarker>
                  )
                })
          : null}

        {orderDraft ? (
          <>
            {orderDraft.dropoff ? (
              <Polyline
                positions={[
                  point(orderDraft.pickup),
                  point(orderDraft.dropoff),
                ]}
                pathOptions={{
                  color: TERRACOTTA,
                  weight: 2.5,
                  opacity: 0.8,
                  dashArray: "6 6",
                }}
              />
            ) : null}
            <Marker
              position={point(orderDraft.pickup)}
              icon={warehouseIcon}
              zIndexOffset={760}
            >
              <Tooltip direction="top" offset={[0, -14]}>
                {t("order.pickup")}
              </Tooltip>
            </Marker>
            {orderDraft.dropoff ? (
              <Marker
                position={point(orderDraft.dropoff)}
                icon={customerHighlightIcon}
                zIndexOffset={780}
              >
                <Tooltip direction="top" offset={[0, -14]}>
                  {t("order.dropoff")}
                </Tooltip>
              </Marker>
            ) : null}
          </>
        ) : null}

        {dispatchFocus ? (
          <>
            <Circle
              center={point(dispatchFocus.pickup)}
              radius={5000}
              pathOptions={{
                color: TERRACOTTA,
                weight: 2,
                opacity: 0.8,
                fillColor: TERRACOTTA,
                fillOpacity: 0.05,
                dashArray: "7 6",
              }}
            >
              <Tooltip permanent direction="top" className="gf-line-label">
                {t("map.searchRadius")}
              </Tooltip>
            </Circle>

            {[...dispatchFocus.assignments]
              .sort((a, b) => a.rank - b.rank)
              .map((assignment) => {
                const driver = driverLookup.get(assignment.driverId)
                if (!driver) return null
                const isBest = assignment.rank === 1
                return (
                  <Polyline
                    key={`dispatch-line-${dispatchFocus.orderId}-${assignment.driverId}`}
                    positions={[
                      point(dispatchFocus.pickup),
                      [driver.lat, driver.lon],
                    ]}
                    pathOptions={{
                      color: isBest ? TERRACOTTA : SAGE,
                      weight: isBest ? 3.2 : 1.6,
                      opacity: isBest ? 0.95 : 0.6,
                      dashArray: isBest ? undefined : "5 6",
                    }}
                  >
                    <Tooltip
                      permanent
                      direction="top"
                      className="gf-line-label"
                      opacity={1}
                    >
                      #{assignment.rank} ·{" "}
                      {(assignment.distanceM / 1000).toFixed(2)} km
                    </Tooltip>
                  </Polyline>
                )
              })}

            <Marker
              position={point(dispatchFocus.pickup)}
              icon={warehouseIcon}
              zIndexOffset={900}
            >
              <Tooltip permanent direction="top" offset={[0, -14]}>
                <p className="font-semibold">
                  {t("map.order")} #{dispatchFocus.orderId}
                </p>
                <p className="text-muted-foreground">
                  {t("map.warehouseDeparture")}
                  {dispatchFocus.warehouseName
                    ? ` · ${dispatchFocus.warehouseName}`
                    : ""}
                </p>
              </Tooltip>
            </Marker>

            {dispatchFocus.dropoff ? (
              <>
                <Polyline
                  positions={[
                    point(dispatchFocus.pickup),
                    point(dispatchFocus.dropoff),
                  ]}
                  pathOptions={{
                    color: "#3F503A",
                    weight: 2,
                    opacity: 0.55,
                    dashArray: "2 7",
                  }}
                >
                  <Tooltip sticky direction="top" className="gf-line-label">
                    {t("map.deliveryRoute")}
                  </Tooltip>
                </Polyline>
                <Marker
                  position={point(dispatchFocus.dropoff)}
                  icon={customerHighlightIcon}
                  zIndexOffset={880}
                >
                  <Tooltip direction="top" offset={[0, -14]}>
                    <p className="font-semibold">{t("map.customerDelivery")}</p>
                    <p className="text-muted-foreground">
                      {dispatchFocus.customerName ?? t("map.customer")}
                    </p>
                  </Tooltip>
                </Marker>
              </>
            ) : null}

            {[...dispatchFocus.assignments]
              .sort((a, b) => a.rank - b.rank)
              .map((assignment) => {
                const driver = driverLookup.get(assignment.driverId)
                if (!driver) return null
                return (
                  <Marker
                    key={`dispatch-candidate-${dispatchFocus.orderId}-${assignment.driverId}`}
                    position={[driver.lat, driver.lon]}
                    icon={driverIcon(
                      driver.vehicleType,
                      driver.status,
                      assignment.rank
                    )}
                    zIndexOffset={assignment.rank === 1 ? 950 : 700}
                  >
                    <Tooltip direction="top" offset={[0, -12]}>
                      <p className="font-semibold">
                        #{assignment.rank} · Driver {assignment.driverId}
                      </p>
                      <p className="text-muted-foreground">
                        {(assignment.distanceM / 1000).toFixed(2)} km ·{" "}
                        {driver.status}
                      </p>
                    </Tooltip>
                  </Marker>
                )
              })}
          </>
        ) : null}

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
                {result.zone ? result.zone.name : t("map.outsideZones")}
              </p>
              <p className="text-muted-foreground">
                {result.zone
                  ? `${t("map.fee")} ${result.zone.baseFee} MAD`
                  : result.label}
              </p>
            </Tooltip>
          </Marker>
        ) : null}
      </MapContainer>
      <div className="pointer-events-none absolute start-3 bottom-3 z-[500] min-w-44 rounded-md border border-border/80 bg-card/90 px-2.5 py-2 text-[10px] shadow-sm backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <p className="font-semibold text-foreground">{t("map.legend")}</p>
          <button
            type="button"
            onClick={() => setLegendOpen((open) => !open)}
            aria-label={t("map.legend")}
            aria-expanded={legendOpen}
            className="pointer-events-auto rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {legendOpen ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
          </button>
        </div>
        {legendOpen ? (
          <>
            <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
              {[
                ["AVAILABLE", t("map.available")],
                ["BUSY", t("map.busy")],
                ["OFFLINE", t("map.offline")],
              ].map(([status, label]) => (
                <div key={status} className="flex items-center gap-2">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: STATUS_COLORS[status].fill }}
                  />
                  <span>{label}</span>
                </div>
              ))}
              <div className="flex items-center gap-2">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: "#C9A227" }}
                />
                <span>{t("map.customer")}</span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className="size-2.5 shrink-0 rounded-full border"
                  style={{
                    backgroundColor: ORDER_STATUS_COLORS.PENDING.fill,
                    borderColor: ORDER_STATUS_COLORS.PENDING.color,
                  }}
                />
                <span>{t("map.activeOrders")}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-sm border border-sage bg-sage/15" />
                <span>{t("map.zone")}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-0 w-4 shrink-0 border-t-2 border-sage" />
                <span>{t("map.route")}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-0 w-4 shrink-0 border-t-2 border-[#B3261E]" />
                <span>{t("map.routeAlert")}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="size-2.5 shrink-0 border border-dashed border-terracotta" />
                <span>{t("map.restricted")}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-full border border-dashed border-terracotta" />
                <span>{t("map.searchRadius")}</span>
              </div>
            </div>
            <p className="mt-2 font-semibold text-foreground">
              {t("map.traffic")}
            </p>
            <div className="mt-1 space-y-0.5">
              {[
                ["#2F855A", t("map.trafficFluid")],
                ["#C05621", t("map.trafficModerate")],
                ["#B3261E", t("map.trafficDense")],
              ].map(([color, label]) => (
                <div key={label} className="flex items-center gap-2">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <span>{label}</span>
                </div>
              ))}
            </div>
            <div className="mt-1 text-muted-foreground">
              {t("map.dispatchHint")}
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}

export default memo(MapCanvas)
