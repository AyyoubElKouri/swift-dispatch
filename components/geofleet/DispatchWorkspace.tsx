"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { MapPinned } from "lucide-react"

import { IndexToggleHeader } from "@/components/geofleet/IndexToggleHeader"
import { SpatialQueryPanel } from "@/components/geofleet/SpatialQueryPanel"
import type { LayerState } from "@/components/geofleet/MapCanvas"
import {
  getIndexStatus,
  loadSpatialEntities,
  openLiveStream,
  runQuery,
  toggleSpatialIndexes,
} from "@/lib/api-client"
import type { SpatialEntities } from "@/lib/api-client"
import type { Coord } from "@/lib/geofleet-types"
import { I18nProvider, useI18n } from "@/lib/i18n"
import {
  QUERY_ORDER,
  type QueryKind,
  type QueryResult,
} from "@/lib/spatialQueries"

const MapCanvas = dynamic(() => import("@/components/geofleet/MapCanvas"), {
  ssr: false,
  loading: () => (
    <div className="grid h-full min-h-[440px] place-items-center bg-secondary">
      <div className="flex flex-col items-center gap-2 text-muted-foreground">
        <MapPinned className="size-6 animate-pulse" />
        <p className="text-xs">…</p>
      </div>
    </div>
  ),
})

const INITIAL_LAYERS: LayerState = {
  zones: true,
  restricted: true,
  warehouses: true,
  customers: false,
  drivers: true,
  routes: false,
  telemetry: false,
}

type QueryOverride = {
  warehouseId?: number
  radiusKm?: number
  customerId?: number
  point?: Coord
}

function DispatchWorkspaceContent() {
  const { t } = useI18n()
  const [darkMode, setDarkMode] = useState(false)
  const [gistOn, setGistOn] = useState(false)
  const [indexBusy, setIndexBusy] = useState(false)
  const [activeQuery, setActiveQuery] = useState<QueryKind>("q1")
  const [running, setRunning] = useState<QueryKind | null>(null)
  const [entities, setEntities] = useState<SpatialEntities | null>(null)
  const [results, setResults] = useState<
    Partial<Record<QueryKind, QueryResult>>
  >({})
  const [queryError, setQueryError] = useState<string | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const [q1WarehouseId, setQ1WarehouseId] = useState(930001)
  const [q2CustomerId, setQ2CustomerId] = useState<number | null>(null)
  const [q2Target, setQ2Target] = useState({
    point: [33.6, -7.6] as Coord,
    label: "",
  })
  const [q3WarehouseId, setQ3WarehouseId] = useState(930001)
  const [q3Radius, setQ3Radius] = useState(2.5)
  const [layers, setLayers] = useState<LayerState>(INITIAL_LAYERS)
  const [liveDrivers, setLiveDrivers] = useState<Array<{driverId:number;lat:number;lon:number;status:string;speedKmh:number}>>([])
  const runningRef = useRef(false)

  const executeQuery = useCallback(
    async (kind: QueryKind, override: QueryOverride = {}) => {
      if (runningRef.current) return
      runningRef.current = true
      setRunning(kind)
      setQueryError(null)
      try {
        const options: Parameters<typeof runQuery>[1] = {
          warehouseId:
            override.warehouseId ??
            (kind === "q3" ? q3WarehouseId : q1WarehouseId),
          radiusKm: override.radiusKm ?? q3Radius,
        }
        if (kind === "q2") {
          if (override.customerId !== undefined)
            options.customerId = override.customerId
          else if (override.point) {
            options.lat = override.point[0]
            options.lon = override.point[1]
          } else if (q2CustomerId !== null) options.customerId = q2CustomerId
          else {
            options.lat = q2Target.point[0]
            options.lon = q2Target.point[1]
          }
        }
        const result = await runQuery(kind, options)
        setResults((previous) => ({ ...previous, [kind]: result }))
      } catch (error) {
        setQueryError(
          error instanceof Error ? error.message : t("workspace.queryFailed")
        )
      } finally {
        runningRef.current = false
        setRunning(null)
      }
    },
    [q1WarehouseId, q2CustomerId, q2Target, q3Radius, q3WarehouseId, t]
  )

  const executeQueryRef = useRef(executeQuery)
  useEffect(() => {
    executeQueryRef.current = executeQuery
  }, [executeQuery])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [mapData, indexStatus] = await Promise.all([
          loadSpatialEntities(),
          getIndexStatus(),
        ])
        if (cancelled) return
        setEntities(mapData)
        setGistOn(indexStatus.enabled)
        const warehouseId = mapData.warehouses[0]?.id ?? 930001
        const customer = mapData.customers[0]
        setQ1WarehouseId(warehouseId)
        setQ3WarehouseId(warehouseId)
        if (customer) {
          setQ2CustomerId(customer.id)
          setQ2Target({
            point: customer.addressPoint,
            label: customer.fullName,
          })
        }
        void executeQueryRef.current("q1", { warehouseId })
      } catch (error) {
        if (!cancelled)
          setMapError(
            error instanceof Error
              ? error.message
              : t("workspace.dbError")
          )
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [t])

  const handleToggleIndex = useCallback(
    async (checked: boolean) => {
      setIndexBusy(true)
      setQueryError(null)
      try {
        const status = await toggleSpatialIndexes(checked)
        setGistOn(status.enabled)
        await executeQuery(activeQuery)
      } catch (error) {
        setQueryError(
          error instanceof Error
            ? error.message
            : t("workspace.indexError")
        )
        try {
          setGistOn((await getIndexStatus()).enabled)
        } catch {
          // Preserve the last known state if status cannot be read.
        }
      } finally {
        setIndexBusy(false)
      }
    },
    [activeQuery, executeQuery, t]
  )

  const handleChangeQuery = useCallback(
    (kind: QueryKind) => {
      setActiveQuery(kind)
      if (!results[kind]) void executeQuery(kind)
    },
    [executeQuery, results]
  )

  const handleQ2CustomerChange = useCallback(
    (id: number) => {
      const customer = entities?.customers.find((item) => item.id === id)
      if (!customer) return
      setQ2CustomerId(id)
      setQ2Target({ point: customer.addressPoint, label: customer.fullName })
      setActiveQuery("q2")
      void executeQuery("q2", { customerId: id })
    },
    [entities, executeQuery]
  )

  const handleMapClick = useCallback(
    (point: Coord) => {
      setQ2CustomerId(null)
      setQ2Target({ point, label: t("q2.pinned") })
      setActiveQuery("q2")
      void executeQuery("q2", { point })
    },
    [executeQuery, t]
  )

  useEffect(() => {
    const close = openLiveStream((snap) => {
      setLiveDrivers(snap.drivers.map((d) => ({ driverId: d.driverId, lat: d.lat, lon: d.lon, status: d.status, speedKmh: d.speedKmh })))
    })
    return close
  }, [])

  const handleToggleLayer = useCallback((key: keyof LayerState) => {
    setLayers((previous) => ({ ...previous, [key]: !previous[key] }))
  }, [])

  const latencies = QUERY_ORDER.reduce(
    (values, kind) => {
      values[kind] = results[kind]?.metrics.executionTimeMs ?? 0
      return values
    },
    {} as Record<QueryKind, number>
  )

  return (
    <div
      className={`flex min-h-svh flex-col bg-background text-foreground lg:h-svh lg:overflow-hidden${darkMode ? " dark" : ""}`}
    >
      <IndexToggleHeader
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((current) => !current)}
        gistOn={gistOn}
        onToggleIndex={handleToggleIndex}
        indexBusy={indexBusy}
        latency={latencies[activeQuery]}
        metrics={results[activeQuery]?.metrics}
        activeQuery={activeQuery}
        running={running === activeQuery}
        telemetryRows={entities?.telemetryRows ?? 0}
      />

      <main className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(320px,25fr)_minmax(0,75fr)]">
        <aside className="order-2 h-[660px] min-h-0 overflow-hidden lg:order-1 lg:h-auto">
          {entities ? (
            <SpatialQueryPanel
              customers={entities.customers}
              orders={entities.orders}
              restrictedAreas={entities.restrictedAreas}
              warehouses={entities.warehouses}
              telemetryRows={entities.telemetryRows}
              error={queryError}
              layers={layers}
              onToggleLayer={handleToggleLayer}
              gistOn={gistOn}
              activeQuery={activeQuery}
              onChangeQuery={handleChangeQuery}
              running={running}
              latencies={latencies}
              results={results}
              q1WarehouseId={q1WarehouseId}
              onQ1WarehouseChange={setQ1WarehouseId}
              q2CustomerId={q2CustomerId}
              q2Target={q2Target}
              onQ2CustomerChange={handleQ2CustomerChange}
              q3WarehouseId={q3WarehouseId}
              onQ3WarehouseChange={setQ3WarehouseId}
              q3Radius={q3Radius}
              onQ3RadiusChange={setQ3Radius}
              onRun={(kind) => void executeQuery(kind)}
            />
          ) : (
            <div className="grid h-full min-h-[300px] place-items-center p-6 text-center text-sm text-muted-foreground">
              {mapError ? (
                <p role="alert">{mapError}</p>
              ) : (
                <p>{t("workspace.loadingData")}</p>
              )}
            </div>
          )}
        </aside>

        <section className="relative order-1 flex h-[58svh] min-h-[430px] items-center justify-center border-b border-border bg-muted/30 p-4 lg:order-2 lg:h-auto lg:min-h-0 lg:border-b-0 lg:border-l">
          <div className="h-full w-full overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            {entities ? (
              <MapCanvas
                entities={entities}
                darkMode={darkMode}
                activeQuery={activeQuery}
                result={results[activeQuery] ?? null}
                layers={layers}
                liveDrivers={liveDrivers}
                onMapClick={handleMapClick}
              />
            ) : (
              <div className="grid h-full min-h-[440px] place-items-center text-sm text-muted-foreground">
                {mapError ? t("workspace.mapUnavailable") : t("workspace.loadingMap")}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  )
}

export function DispatchWorkspace() {
  return (
    <I18nProvider>
      <DispatchWorkspaceContent />
    </I18nProvider>
  )
}
