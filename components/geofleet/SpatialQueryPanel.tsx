"use client"

import {
  BarChart3,
  ChevronDown,
  Crosshair,
  ScanLine,
  Search,
  ShieldAlert,
  Timer,
  Warehouse as WarehouseIcon,
} from "lucide-react"

import { QueryResultView } from "@/components/geofleet/QueryResultView"
import { MapLayerControls } from "@/components/geofleet/MapLayerControls"
import { LivePanel } from "@/components/geofleet/LivePanel"
import { NewOrderPanel } from "@/components/geofleet/NewOrderPanel"
import type { LayerState } from "@/components/geofleet/MapCanvas"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type {
  Coord,
  CreatedOrder,
  Customer,
  LiveAssignment,
  LiveSnapshot,
  Order,
  OrderLifecycle,
  OrderQuote,
  RestrictedArea,
  Warehouse,
} from "@/lib/geofleet-types"
import {
  QUERY_DEFS,
  QUERY_ORDER,
  type QueryKind,
  type QueryResult,
} from "@/lib/spatialQueries"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

interface Q2Target {
  point: Coord
  label: string
}

interface SpatialQueryPanelProps {
  customers: Customer[]
  orders: Order[]
  restrictedAreas: RestrictedArea[]
  warehouses: Warehouse[]
  telemetryRows: number
  error: string | null
  layers: LayerState
  onToggleLayer: (key: keyof LayerState) => void
  demoMode: boolean
  onToggleDemo: () => void
  gistOn: boolean
  activeQuery: QueryKind
  onChangeQuery: (query: QueryKind) => void
  running: QueryKind | null
  latencies: Record<QueryKind, number>
  results: Partial<Record<QueryKind, QueryResult>>
  q1WarehouseId: number
  onQ1WarehouseChange: (id: number) => void
  q2CustomerId: number | null
  q2Target: Q2Target
  onQ2CustomerChange: (id: number) => void
  q3WarehouseId: number
  onQ3WarehouseChange: (id: number) => void
  q3Radius: number
  onQ3RadiusChange: (radius: number) => void
  onRun: (query: QueryKind) => void
  liveSnapshot: LiveSnapshot | null
  streamError: string | null
  focusedOrderId: number | null
  focusedAssignments: LiveAssignment[]
  focusedLifecycle: OrderLifecycle | null
  assigningFocused: boolean
  onAssignFocused: () => void
  onFocusAssignment: (orderId: number, assignments: LiveAssignment[]) => void
  onClearFocus: () => void
  orderWarehouseId: number
  onOrderWarehouseChange: (id: number) => void
  orderCustomerId: number | null
  onOrderCustomerChange: (id: number) => void
  orderDropoff: Coord | null
  orderPickMode: boolean
  onOrderPickMode: () => void
  orderQuote: OrderQuote | null
  orderQuoteLoading: boolean
  orderQuoteError: string | null
  orderCreating: boolean
  createdOrder: CreatedOrder | null
  createdAssignments: LiveAssignment[]
  orderCreateError: string | null
  onCreateOrder: () => void
  onResetOrder: () => void
}

const RUN_LABELS: Record<QueryKind, string> = {
  q1: "q1.run",
  q2: "q2.run",
  q3: "q3.run",
  q4: "q4.run",
  q5: "q5.run",
}

const RUN_ICONS = {
  q1: Search,
  q2: Crosshair,
  q3: ScanLine,
  q4: ShieldAlert,
  q5: BarChart3,
} as const

function rowCount(result?: QueryResult): number {
  if (!result) {
    return 0
  }
  return result.kind === "q2" ? (result.zone ? 1 : 0) : result.rows.length
}

function QueryControls({
  customers,
  warehouses,
  orders,
  restrictedAreas,
  activeQuery,
  q1WarehouseId,
  onQ1WarehouseChange,
  q2CustomerId,
  q2Target,
  onQ2CustomerChange,
  q3WarehouseId,
  onQ3WarehouseChange,
  q3Radius,
  onQ3RadiusChange,
}: Pick<
  SpatialQueryPanelProps,
  | "customers"
  | "warehouses"
  | "orders"
  | "restrictedAreas"
  | "activeQuery"
  | "q1WarehouseId"
  | "onQ1WarehouseChange"
  | "q2CustomerId"
  | "q2Target"
  | "onQ2CustomerChange"
  | "q3WarehouseId"
  | "onQ3WarehouseChange"
  | "q3Radius"
  | "onQ3RadiusChange"
>) {
  const { t } = useI18n()
  if (activeQuery === "q1") {
    return (
      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel htmlFor="q1-warehouse">{t("q1.warehouse")}</FieldLabel>
          <Select
            value={String(q1WarehouseId)}
            onValueChange={(value) => {
              if (value) {
                onQ1WarehouseChange(Number(value))
              }
            }}
          >
            <SelectTrigger id="q1-warehouse" className="w-full">
              <SelectValue>
                {(value) =>
                  warehouses.find((warehouse) => String(warehouse.id) === value)
                    ?.name ?? "Select a warehouse"
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {warehouses.map((warehouse) => (
                  <SelectItem key={warehouse.id} value={String(warehouse.id)}>
                    {warehouse.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <FieldDescription className="text-[10px]">
            {t("q1.hint")}
          </FieldDescription>
        </Field>
      </FieldGroup>
    )
  }

  if (activeQuery === "q2") {
    return (
      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel htmlFor="q2-customer">
            {t("q2.customerAddress")}
          </FieldLabel>
          <Select
            value={q2CustomerId === null ? "" : String(q2CustomerId)}
            onValueChange={(value) => {
              if (value) {
                onQ2CustomerChange(Number(value))
              }
            }}
          >
            <SelectTrigger id="q2-customer" className="w-full">
              <SelectValue placeholder={t("q2.selectCustomer")}>
                {(value) =>
                  customers.find((customer) => String(customer.id) === value)
                    ?.fullName ?? t("q2.selectCustomer")
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {customers.map((customer) => (
                  <SelectItem key={customer.id} value={String(customer.id)}>
                    {customer.fullName}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <div className="flex items-start gap-2 rounded-md border border-border/70 bg-muted/35 px-2.5 py-2">
          <Crosshair className="mt-0.5 size-3.5 shrink-0 text-terracotta" />
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-foreground">
              {q2Target.label}
            </p>
            <p className="font-mono text-[10px] text-muted-foreground">
              {q2Target.point[0].toFixed(5)}, {q2Target.point[1].toFixed(5)}
            </p>
          </div>
        </div>
        <FieldDescription className="text-[10px]">
          {t("q2.mapHint")}
        </FieldDescription>
      </FieldGroup>
    )
  }

  if (activeQuery === "q3") {
    return (
      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel htmlFor="q3-warehouse">{t("q3.warehouse")}</FieldLabel>
          <Select
            value={String(q3WarehouseId)}
            onValueChange={(value) => {
              if (value) {
                onQ3WarehouseChange(Number(value))
              }
            }}
          >
            <SelectTrigger id="q3-warehouse" className="w-full">
              <SelectValue>
                {(value) =>
                  warehouses.find((warehouse) => String(warehouse.id) === value)
                    ?.name ?? t("q1.selectWarehouse")
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {warehouses.map((warehouse) => (
                  <SelectItem key={warehouse.id} value={String(warehouse.id)}>
                    {warehouse.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel>{t("q3.radius")}</FieldLabel>
            <span className="rounded-md bg-sage/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sage">
              {q3Radius.toFixed(1)} km
            </span>
          </div>
          <Slider
            value={q3Radius}
            min={1}
            max={5}
            step={0.5}
            onValueChange={(value) => {
              const next = Array.isArray(value) ? value[0] : value
              if (typeof next === "number") {
                onQ3RadiusChange(next)
              }
            }}
            aria-label="Search radius in kilometres"
          />
          <FieldDescription className="flex justify-between text-[9px]">
            <span>1 km</span>
            <span>5 km</span>
          </FieldDescription>
        </Field>
      </FieldGroup>
    )
  }

  if (activeQuery === "q4") {
    return (
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-border/70 bg-muted/30 p-2.5">
          <p className="text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">
            {t("q4.activeRestrictions")}
          </p>
          <p className="mt-1 font-mono text-lg leading-none font-semibold text-terracotta">
            {restrictedAreas.filter((area) => area.isActive).length}
          </p>
        </div>
        <div className="rounded-md border border-border/70 bg-muted/30 p-2.5">
          <p className="text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">
            {t("q4.routesScanned")}
          </p>
          <p className="mt-1 font-mono text-lg leading-none font-semibold text-foreground">
            {orders.length}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="rounded-md border border-border/70 bg-muted/30 p-2.5">
        <p className="text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">
          {t("q5.reportingWindow")}
        </p>
        <p className="mt-1 text-sm leading-none font-semibold text-foreground">
          {t("q5.thisWeek")}
        </p>
      </div>
      <div className="rounded-md border border-border/70 bg-muted/30 p-2.5">
        <p className="text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">
          {t("q5.ordersSampled")}
        </p>
        <p className="mt-1 font-mono text-lg leading-none font-semibold text-foreground">
          {orders.length}
        </p>
      </div>
    </div>
  )
}

function QueryCard({
  definition,
  gistOn,
  running,
  latency,
  result,
  controls,
  onRun,
}: {
  definition: (typeof QUERY_DEFS)[QueryKind]
  gistOn: boolean
  running: boolean
  latency: number
  result?: QueryResult
  controls: React.ReactNode
  onRun: () => void
}) {
  const { t } = useI18n()
  const Icon = RUN_ICONS[definition.id]
  const count = rowCount(result)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-charcoal font-mono text-xs font-semibold text-[#FBFAF5]">
            Q{definition.index}
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] leading-tight font-semibold text-foreground">
              {t(`${definition.id}.title`)}
            </h2>
            <Badge
              variant="outline"
              className="mt-1 h-4 border-sage/30 bg-sage/5 px-1.5 font-mono text-[10px] text-sage"
            >
              {t(`${definition.id}.tag`)}
            </Badge>
          </div>
        </div>
        <span
          className={cn(
            "flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 font-mono text-[11px] tabular-nums",
            gistOn
              ? "border-sage/25 bg-sage/5 text-sage"
              : "border-terracotta/25 bg-terracotta/5 text-terracotta"
          )}
        >
          <Timer className="size-3" />
          {running ? "..." : latency.toFixed(1)} ms
        </span>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        {t(`${definition.id}.description`)}
      </p>

      <div className="rounded-lg border border-border/80 bg-card p-3.5 shadow-xs">
        {controls}
        <Button
          className="mt-3.5 h-9 w-full bg-sage text-[13px] text-[#FBFAF5] hover:bg-sage/90"
          onClick={onRun}
          disabled={running}
        >
          {running ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Icon data-icon="inline-start" />
          )}
          {running ? "..." : t(RUN_LABELS[definition.id])}
        </Button>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            {t("panel.resultSet")}
          </p>
          <span className="font-mono text-[10px] text-muted-foreground">
            {result ? `${count} ${t("panel.rows")}` : t("panel.notExecuted")}
          </span>
        </div>
        <QueryResultView result={result} />
      </div>

      <Collapsible>
        <CollapsibleTrigger className="gf-sql-trigger flex w-full items-center justify-between rounded-lg border border-border/80 bg-card px-3 py-2.5 text-start transition-colors hover:bg-muted/50">
          <span className="text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            {t("panel.postgisStatement")}
          </span>
          <span className="flex items-center gap-1 font-mono text-[10px] text-sage">
            {t("panel.viewSql")}
            <ChevronDown className="size-3.5 transition-transform duration-200" />
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <pre className="mt-1.5 max-h-56 overflow-auto rounded-lg border border-border/80 bg-charcoal p-3 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap text-[#E8E5D8]">
            <code>{result?.metrics.sqlQuery ?? definition.sql}</code>
          </pre>
        </CollapsibleContent>
      </Collapsible>

      <div className="flex items-center gap-1.5 rounded-md bg-muted/40 px-2.5 py-2 text-[10px] text-muted-foreground">
        <WarehouseIcon className="size-3.5 shrink-0" />
        {result
          ? `${result.metrics.planNodeType} · ${result.metrics.rowsScanned.toLocaleString()} ${t("panel.rowsScanned")}`
          : gistOn
            ? t("panel.gistActive")
            : t("panel.gistInactive")}
      </div>
    </div>
  )
}

export function SpatialQueryPanel({
  customers,
  orders,
  restrictedAreas,
  warehouses,
  telemetryRows,
  error,
  layers,
  onToggleLayer,
  demoMode,
  onToggleDemo,
  gistOn,
  activeQuery,
  onChangeQuery,
  running,
  latencies,
  results,
  q1WarehouseId,
  onQ1WarehouseChange,
  q2CustomerId,
  q2Target,
  onQ2CustomerChange,
  q3WarehouseId,
  onQ3WarehouseChange,
  q3Radius,
  onQ3RadiusChange,
  onRun,
  liveSnapshot,
  streamError,
  focusedOrderId,
  focusedAssignments,
  focusedLifecycle,
  assigningFocused,
  onAssignFocused,
  onFocusAssignment,
  onClearFocus,
  orderWarehouseId,
  onOrderWarehouseChange,
  orderCustomerId,
  onOrderCustomerChange,
  orderDropoff,
  orderPickMode,
  onOrderPickMode,
  orderQuote,
  orderQuoteLoading,
  orderQuoteError,
  orderCreating,
  createdOrder,
  createdAssignments,
  orderCreateError,
  onCreateOrder,
  onResetOrder,
}: SpatialQueryPanelProps) {
  const { t } = useI18n()
  return (
    <Tabs
      value={activeQuery}
      onValueChange={(value) => onChangeQuery(value as QueryKind)}
      className="flex h-full min-h-0 flex-col gap-0 bg-background"
    >
      <div className="border-b border-border bg-background px-4 pt-3.5 pb-3">
        <div className="mb-2.5 flex items-end justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold tracking-[0.16em] text-terracotta uppercase">
              {t("panel.workbench")}
            </p>
            <h2 className="mt-0.5 text-base font-semibold text-foreground">
              {t("panel.fiveQueries")}
            </h2>
          </div>
          <p className="text-end text-[10px] leading-tight text-muted-foreground">
            {gistOn ? t("panel.indexAssisted") : t("panel.seqScan")}
            <br />
            <span className="font-mono">
              {telemetryRows.toLocaleString()} {t("panel.rows")}
            </span>
          </p>
        </div>
        <TabsList className="mt-2 grid !h-[58px] w-full grid-cols-5 gap-1 overflow-hidden bg-muted p-1">
          {QUERY_ORDER.map((kind) => {
            const TabIcon = RUN_ICONS[kind]
            return (
              <TabsTrigger
                key={kind}
                value={kind}
                className="!h-full min-w-0 flex-col gap-1 px-0.5 text-[11px]"
              >
                <TabIcon className="size-4" />
                <span className="text-[10px] leading-none font-medium">
                  {t(`${kind}.tab`)}
                </span>
              </TabsTrigger>
            )
          })}
        </TabsList>
      </div>

      <TabsContent
        value={activeQuery}
        className="min-h-0 flex-1 overflow-y-auto p-4 pb-10"
      >
        <NewOrderPanel
          warehouses={warehouses}
          customers={customers}
          warehouseId={orderWarehouseId}
          onWarehouseChange={onOrderWarehouseChange}
          customerId={orderCustomerId}
          onCustomerChange={onOrderCustomerChange}
          dropoff={orderDropoff}
          pickMode={orderPickMode}
          onEnablePickMode={onOrderPickMode}
          quote={orderQuote}
          quoteLoading={orderQuoteLoading}
          quoteError={orderQuoteError}
          creating={orderCreating}
          createdOrder={createdOrder}
          createdAssignments={createdAssignments}
          createError={orderCreateError}
          onSubmit={onCreateOrder}
          onReset={onResetOrder}
        />
        <LivePanel
          snapshot={liveSnapshot}
          streamError={streamError}
          focusedOrderId={focusedOrderId}
          focusedAssignments={focusedAssignments}
          focusedLifecycle={focusedLifecycle}
          assigningFocused={assigningFocused}
          onAssignFocused={onAssignFocused}
          onFocusAssignment={onFocusAssignment}
          onClearFocus={onClearFocus}
        />
        <div className="mt-2 mb-3">
          <MapLayerControls
            layers={layers}
            onToggleLayer={onToggleLayer}
            demoMode={demoMode}
            onToggleDemo={onToggleDemo}
          />
        </div>
        {error ? (
          <p
            role="alert"
            className="mb-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
          >
            {error}
          </p>
        ) : null}
        <QueryCard
          definition={QUERY_DEFS[activeQuery]}
          gistOn={gistOn}
          running={running === activeQuery}
          latency={
            results[activeQuery]?.metrics.executionTimeMs ??
            latencies[activeQuery]
          }
          result={results[activeQuery]}
          controls={
            <QueryControls
              customers={customers}
              warehouses={warehouses}
              orders={orders}
              restrictedAreas={restrictedAreas}
              activeQuery={activeQuery}
              q1WarehouseId={q1WarehouseId}
              onQ1WarehouseChange={onQ1WarehouseChange}
              q2CustomerId={q2CustomerId}
              q2Target={q2Target}
              onQ2CustomerChange={onQ2CustomerChange}
              q3WarehouseId={q3WarehouseId}
              onQ3WarehouseChange={onQ3WarehouseChange}
              q3Radius={q3Radius}
              onQ3RadiusChange={onQ3RadiusChange}
            />
          }
          onRun={() => onRun(activeQuery)}
        />
      </TabsContent>
    </Tabs>
  )
}
