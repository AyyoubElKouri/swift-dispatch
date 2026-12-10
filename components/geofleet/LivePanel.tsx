"use client"

import { useEffect, useMemo, useState } from "react"
import {
  FilePlus2,
  ListOrdered,
  MapPin,
  Pause,
  Play,
  Radio,
  Route,
  ScanSearch,
  TriangleAlert,
  Trophy,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { controlProducer, getProducerStatus } from "@/lib/api-client"
import type {
  LiveAssignment,
  LiveSnapshot,
  OrderLifecycle,
  OrderStatus,
} from "@/lib/geofleet-types"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

interface LivePanelProps {
  snapshot: LiveSnapshot | null
  streamError: string | null
  focusedOrderId: number | null
  focusedAssignments: LiveAssignment[]
  focusedLifecycle: OrderLifecycle | null
  assigningFocused: boolean
  onAssignFocused: () => void
  onFocusAssignment: (orderId: number, assignments: LiveAssignment[]) => void
  onClearFocus: () => void
}

type ProducerStatus = {
  running: boolean
  sentPositions?: number
  sentOrders?: number
  speedFactor?: number
  loopCount?: number
  lastError?: string | null
}

function FlowStep({
  icon: Icon,
  title,
  detail,
  active,
  last,
}: {
  icon: typeof FilePlus2
  title: string
  detail: string
  active?: boolean
  last?: boolean
}) {
  return (
    <div className="flex gap-2.5">
      <div className="flex flex-col items-center">
        <span
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded-full border",
            active
              ? "border-terracotta bg-terracotta text-white"
              : "border-border bg-muted text-muted-foreground"
          )}
        >
          <Icon className="size-3" />
        </span>
        {last ? null : <span className="my-0.5 w-px flex-1 bg-border" />}
      </div>
      <div className="min-w-0 pb-2.5">
        <p className="text-[11px] leading-tight font-semibold text-foreground">
          {title}
        </p>
        <p className="text-[10px] leading-snug text-muted-foreground">
          {detail}
        </p>
      </div>
    </div>
  )
}

export function LivePanel({
  snapshot,
  streamError,
  focusedOrderId,
  focusedAssignments,
  focusedLifecycle,
  assigningFocused,
  onAssignFocused,
  onFocusAssignment,
  onClearFocus,
}: LivePanelProps) {
  const { t } = useI18n()
  const [producer, setProducer] = useState<ProducerStatus | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let mounted = true
    const refresh = async () => {
      try {
        const status = await getProducerStatus()
        if (mounted) setProducer(status)
      } catch {
        if (mounted) setProducer({ running: false })
      }
    }
    void refresh()
    const id = setInterval(refresh, 5000)
    return () => {
      mounted = false
      clearInterval(id)
    }
  }, [])

  const availableCount = useMemo(
    () =>
      snapshot?.drivers.filter((driver) => driver.status === "AVAILABLE")
        .length ?? 0,
    [snapshot]
  )

  const latest = snapshot?.assignments[0] ?? null

  const latestCandidates = useMemo(() => {
    if (!snapshot || !latest) return []
    return snapshot.assignments
      .filter((assignment) => assignment.orderId === latest.orderId)
      .slice()
      .sort((a, b) => a.rank - b.rank)
  }, [snapshot, latest])

  const activeOrderId = focusedOrderId ?? latest?.orderId ?? null
  const activeCandidates = useMemo(() => {
    if (focusedOrderId !== null) {
      return [...focusedAssignments].sort((a, b) => a.rank - b.rank)
    }
    return latestCandidates
  }, [focusedAssignments, focusedOrderId, latestCandidates])

  const maxDistance =
    activeCandidates.reduce(
      (maximum, candidate) => Math.max(maximum, candidate.distanceM),
      0
    ) || 1

  const recentOrders = useMemo(() => {
    const grouped = new Map<number, LiveAssignment[]>()
    for (const assignment of snapshot?.assignments ?? []) {
      const list = grouped.get(assignment.orderId) ?? []
      list.push(assignment)
      grouped.set(assignment.orderId, list)
    }
    return [...grouped.entries()]
      .map(([orderId, list]) => {
        const sorted = [...list].sort((a, b) => a.rank - b.rank)
        return { orderId, best: sorted[0], candidates: sorted }
      })
      .slice(0, 4)
  }, [snapshot])

  const throughput = useMemo(() => {
    if (!producer) return "—"
    const total = (producer.sentPositions ?? 0) + (producer.sentOrders ?? 0)
    return `${total.toLocaleString()} msg`
  }, [producer])

  const toggle = async () => {
    setBusy(true)
    try {
      const action = producer?.running ? "stop" : "start"
      const res = await controlProducer(action)
      setProducer((previous) => ({
        ...(previous ?? {}),
        running: res.running,
      }))
    } finally {
      setBusy(false)
    }
  }

  const focusOrder = (orderId: number, candidates: LiveAssignment[]) => {
    onFocusAssignment(
      orderId,
      candidates.length > 0 ? candidates : activeCandidates
    )
  }

  return (
    <div className="mt-2 rounded-lg border border-border/80 bg-card p-3.5 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold tracking-[0.14em] text-terracotta uppercase">
            {t("live.title")}
          </p>
          <p className="text-xs text-muted-foreground">{t("live.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge
            variant="outline"
            className={
              producer?.running
                ? "border-sage/30 text-sage"
                : "border-terracotta/30 text-terracotta"
            }
          >
            {producer?.running ? t("live.running") : t("live.stopped")}
          </Badge>
          <Button size="sm" variant="outline" onClick={toggle} disabled={busy}>
            {producer?.running ? (
              <Pause data-icon="inline-start" className="size-3.5" />
            ) : (
              <Play data-icon="inline-start" className="size-3.5" />
            )}
            {producer?.running ? t("live.stop") : t("live.start")}
          </Button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
        <span>
          <span className="font-mono font-semibold text-foreground">
            {snapshot?.metrics.drivers ?? 0}
          </span>{" "}
          {t("live.drivers")}
        </span>
        <span>
          <span className="font-mono font-semibold text-foreground">
            {throughput}
          </span>{" "}
          {t("live.throughput")}
        </span>
        <span>
          <span className="font-mono font-semibold text-foreground">
            {producer?.sentPositions ?? 0}
          </span>{" "}
          {t("live.sentPositions")}
        </span>
        <span>
          <span className="font-mono font-semibold text-foreground">
            {producer?.sentOrders ?? 0}
          </span>{" "}
          {t("live.sentOrders")}
        </span>
      </div>

      {streamError ? (
        <p className="mt-2 flex items-center gap-1 text-[11px] text-destructive">
          <TriangleAlert className="size-3.5" />
          {streamError}
        </p>
      ) : null}

      <div className="mt-3 rounded-md border border-border/70 bg-muted/20 p-2.5">
        <p className="text-[10px] font-semibold tracking-[0.14em] text-terracotta uppercase">
          {t("live.dispatchFlow")}
        </p>
        <p className="mt-0.5 mb-1 text-[9px] text-muted-foreground">
          {t("flow.model")}
        </p>
        <p className="mb-2 text-[9px] text-muted-foreground">
          Kafka → Sedona → PostGIS
        </p>
        <FlowStep
          icon={FilePlus2}
          title={t("flow.orderCreated")}
          detail={`${producer?.sentOrders ?? 0} ${t("flow.orders")} · ${t("flow.warehouseToCustomer")} · order.events`}
          active={(producer?.sentOrders ?? 0) > 0}
        />
        <FlowStep
          icon={ScanSearch}
          title={t("flow.spatialSearch")}
          detail={`${availableCount} ${t("flow.availableDrivers")} · ${t("flow.aroundWarehouse")} ≤ 5 km`}
          active={availableCount > 0}
        />
        <FlowStep
          icon={ListOrdered}
          title={t("flow.ranked")}
          detail={t("flow.rankedDetail")}
          active={activeCandidates.length > 0}
        />
        <FlowStep
          icon={Route}
          title={t("flow.assignment")}
          detail={`${snapshot?.metrics.assignments ?? 0} ${t("live.assignments")} · dispatch.assignments`}
          active={(snapshot?.metrics.assignments ?? 0) > 0}
          last
        />
      </div>

      <details className="mt-2 rounded-md border border-border/70 bg-muted/20">
        <summary className="cursor-pointer px-2.5 py-1.5 text-[10px] font-semibold text-muted-foreground">
          {t("flow.originTitle")}
        </summary>
        <div className="space-y-1.5 border-t border-border/70 p-2.5 text-[10px] leading-snug">
          <p>
            <span className="font-semibold text-foreground">
              {t("flow.originOrderLabel")}
            </span>{" "}
            {t("flow.originOrder")}
          </p>
          <p>
            <span className="font-semibold text-foreground">
              {t("flow.originDriverLabel")}
            </span>{" "}
            {t("flow.originDriver")}
          </p>
          <p>
            <span className="font-semibold text-foreground">
              {t("flow.originWarehouseLabel")}
            </span>{" "}
            {t("flow.originWarehouse")}
          </p>
        </div>
      </details>

      <div className="mt-3 rounded-md border border-terracotta/30 bg-terracotta/5 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-terracotta uppercase">
            <MapPin className="size-3" />
            {t("flow.latest")}
          </p>
          {activeOrderId !== null ? (
            <button
              type="button"
              onClick={() => focusOrder(activeOrderId, activeCandidates)}
              className="rounded border border-terracotta/40 px-1.5 py-0.5 text-[9px] font-semibold text-terracotta transition-colors hover:bg-terracotta/10"
            >
              {t("flow.viewOnMap")}
            </button>
          ) : null}
        </div>

        {activeOrderId !== null ? (
          <>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <p className="font-mono text-sm font-semibold text-foreground">
                #{activeOrderId}
              </p>
              {focusedOrderId !== null ? (
                <button
                  type="button"
                  onClick={onClearFocus}
                  className="text-[9px] text-muted-foreground underline underline-offset-2"
                >
                  {t("flow.clear")}
                </button>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
              {t("flow.warehouse")}:{" "}
              <span className="text-foreground">
                {activeCandidates[0]?.warehouseName ?? "—"}
              </span>{" "}
              → {t("flow.customer")}:{" "}
              <span className="text-foreground">
                {activeCandidates[0]?.customerName ?? "—"}
              </span>
            </p>
            {focusedLifecycle && focusedLifecycle.orderId === activeOrderId ? (
              <div className="mt-2 rounded border border-border/70 bg-card/70 p-2">
                <p className="text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">
                  {t("lifecycle.status")}
                  {focusedLifecycle.driverId !== null
                    ? ` · D${focusedLifecycle.driverId}`
                    : ""}
                </p>
                {focusedLifecycle.status === "CANCELLED" ? (
                  <p className="mt-1 text-[10px] font-semibold text-destructive">
                    {t("lifecycle.cancelled")}
                  </p>
                ) : (
                  <ol className="mt-1.5 flex flex-wrap items-center gap-1">
                    {(
                      [
                        "PENDING",
                        "ASSIGNED",
                        "PICKED_UP",
                        "IN_TRANSIT",
                        "DELIVERED",
                      ] as OrderStatus[]
                    ).map((status, index) => {
                      const currentIndex = (
                        [
                          "PENDING",
                          "ASSIGNED",
                          "PICKED_UP",
                          "IN_TRANSIT",
                          "DELIVERED",
                        ] as OrderStatus[]
                      ).indexOf(focusedLifecycle.status)
                      const reached = index <= currentIndex
                      return (
                        <li key={status} className="flex items-center gap-1">
                          <span
                            className={cn(
                              "rounded-full border px-1.5 py-0.5 text-[9px] font-semibold",
                              reached
                                ? "border-terracotta bg-terracotta text-white"
                                : "border-border text-muted-foreground"
                            )}
                          >
                            {t(
                              `lifecycle.${status.toLowerCase()}` as
                                | "lifecycle.pending"
                                | "lifecycle.assigned"
                                | "lifecycle.picked_up"
                                | "lifecycle.in_transit"
                                | "lifecycle.delivered"
                            )}
                          </span>
                          {index < 4 ? (
                            <span className="text-[9px] text-muted-foreground">
                              →
                            </span>
                          ) : null}
                        </li>
                      )
                    })}
                  </ol>
                )}
                {focusedLifecycle.status === "PENDING" ? (
                  <Button
                    size="sm"
                    className="mt-2 h-7 w-full text-[11px]"
                    onClick={onAssignFocused}
                    disabled={assigningFocused}
                  >
                    {assigningFocused
                      ? t("lifecycle.assigning")
                      : t("lifecycle.assign")}
                  </Button>
                ) : null}
                <p className="mt-1.5 text-[9px] leading-snug text-muted-foreground">
                  {t("lifecycle.autoNote")}
                </p>
              </div>
            ) : null}
            <div className="mt-1.5 space-y-1">
              {activeCandidates.map((candidate) => (
                <button
                  type="button"
                  key={`${candidate.orderId}-${candidate.driverId}-${candidate.rank}`}
                  onClick={() =>
                    focusOrder(candidate.orderId, activeCandidates)
                  }
                  className={cn(
                    "flex w-full items-center gap-2 rounded px-1.5 py-1 text-start transition-colors hover:bg-terracotta/10",
                    candidate.rank === 1 && "bg-terracotta/10"
                  )}
                >
                  <span
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-full text-[9px] font-bold",
                      candidate.rank === 1
                        ? "bg-terracotta text-white"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {candidate.rank === 1 ? (
                      <Trophy className="size-3" />
                    ) : (
                      candidate.rank
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-[11px] font-semibold text-foreground">
                      D{candidate.driverId}
                    </span>
                    <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className={cn(
                          "block h-1 rounded-full",
                          candidate.rank === 1 ? "bg-terracotta" : "bg-sage/60"
                        )}
                        style={{
                          width: `${Math.max(
                            8,
                            (candidate.distanceM / maxDistance) * 100
                          )}%`,
                        }}
                      />
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                    {(candidate.distanceM / 1000).toFixed(2)} km
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="mt-1 text-[11px] text-muted-foreground">
            {t("flow.noOrder")}
          </p>
        )}
      </div>

      <details className="mt-3 rounded-md border border-border/70 bg-muted/20">
        <summary className="flex cursor-pointer items-center gap-1 px-2.5 py-1.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
          <Radio className="size-3" />
          {t("live.events")} ({snapshot?.events.length ?? 0})
        </summary>
        <div className="max-h-28 space-y-1 overflow-auto border-t border-border/70 p-2 text-[11px]">
          {(snapshot?.events ?? []).slice(0, 6).map((event) => (
            <div
              key={event.eventId}
              className="flex items-center justify-between rounded bg-muted/25 px-2 py-1"
            >
              <span>
                #{event.driverId} {event.eventType} Z{event.zoneId}
              </span>
              <span className="font-mono text-muted-foreground">
                {new Date(event.recordedAt).toLocaleTimeString()}
              </span>
            </div>
          ))}
          {!snapshot?.events?.length ? (
            <p className="text-muted-foreground">{t("live.noEvents")}</p>
          ) : null}
        </div>
      </details>

      <div className="mt-3">
        <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
          <Route className="size-3" />
          {t("live.assignments")}
        </p>
        <p className="mb-1 text-[9px] text-muted-foreground">
          {t("flow.clickHint")}
        </p>
        <div className="max-h-24 space-y-1 overflow-auto text-[11px]">
          {recentOrders.map((order) => (
            <button
              type="button"
              key={order.orderId}
              onClick={() => focusOrder(order.orderId, order.candidates)}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-start transition-colors hover:bg-muted/50",
                focusedOrderId === order.orderId
                  ? "bg-terracotta/10 ring-1 ring-terracotta/40"
                  : "bg-muted/25"
              )}
            >
              <span className="min-w-0 truncate">
                O{order.orderId} → D{order.best.driverId}{" "}
                <span className="text-muted-foreground">
                  ({order.candidates.length} {t("flow.candidates")})
                </span>
              </span>
              <span className="shrink-0 font-mono text-muted-foreground">
                {(order.best.distanceM / 1000).toFixed(2)} km
              </span>
            </button>
          ))}
          {!recentOrders.length ? (
            <p className="text-muted-foreground">{t("live.noAssignments")}</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
