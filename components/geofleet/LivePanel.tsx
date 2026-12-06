"use client"

import { useEffect, useMemo, useState } from "react"
import { Pause, Play, Radio, Route, TriangleAlert } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { controlProducer, getProducerStatus, openLiveStream } from "@/lib/api-client"
import type { LiveSnapshot } from "@/lib/geofleet-types"
import { useI18n } from "@/lib/i18n"

export function LivePanel() {
  const { t } = useI18n()
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null)
  const [producer, setProducer] = useState<{ running: boolean; sentPositions?: number; sentOrders?: number; speedFactor?: number; loopCount?: number; lastError?: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let mounted = true
    const refresh = async () => {
      try {
        const s = await getProducerStatus()
        if (mounted) setProducer(s)
      } catch {
        if (mounted) setProducer({ running: false })
      }
    }
    refresh()
    const id = setInterval(refresh, 5000)
    const close = openLiveStream(
      (snap) => mounted && setSnapshot(snap),
      () => mounted && setError(t("live.error"))
    )
    return () => { mounted = false; clearInterval(id); close() }
  }, [t])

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
      setProducer((p) => ({ ...(p ?? {}), running: res.running }))
    } finally { setBusy(false) }
  }

  return (
    <div className="mt-4 rounded-lg border border-border/80 bg-card p-3.5 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold tracking-[0.14em] text-terracotta uppercase">{t("live.title")}</p>
          <p className="text-xs text-muted-foreground">{t("live.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className={producer?.running ? "border-sage/30 text-sage" : "border-terracotta/30 text-terracotta"}>
            {producer?.running ? t("live.running") : t("live.stopped")}
          </Badge>
          <Button size="sm" variant="outline" onClick={toggle} disabled={busy}>
            {producer?.running ? <Pause data-icon="inline-start" className="size-3.5" /> : <Play data-icon="inline-start" className="size-3.5" />}
            {producer?.running ? t("live.stop") : t("live.start")}
          </Button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
        <div className="rounded-md bg-muted/35 p-2"><p className="text-muted-foreground">{t("live.drivers")}</p><p className="font-mono font-semibold">{snapshot?.metrics.drivers ?? 0}</p></div>
        <div className="rounded-md bg-muted/35 p-2"><p className="text-muted-foreground">{t("live.throughput")}</p><p className="font-mono font-semibold">{throughput}</p></div>
        <div className="rounded-md bg-muted/35 p-2"><p className="text-muted-foreground">{t("live.sentPositions")}</p><p className="font-mono font-semibold">{producer?.sentPositions ?? 0}</p></div>
        <div className="rounded-md bg-muted/35 p-2"><p className="text-muted-foreground">{t("live.sentOrders")}</p><p className="font-mono font-semibold">{producer?.sentOrders ?? 0}</p></div>
      </div>

      {error ? <p className="mt-2 flex items-center gap-1 text-[11px] text-destructive"><TriangleAlert className="size-3.5" />{error}</p> : null}

      <details className="mt-3 rounded-md border border-border/70 bg-muted/20">
        <summary className="cursor-pointer px-2.5 py-2 text-[11px] font-semibold text-foreground">
          {t("flow.title")}
        </summary>
        <div className="grid grid-cols-2 gap-2 border-t border-border/70 p-2 text-[10px]">
          <div><p className="font-semibold text-foreground">{t("flow.seed")}</p><p className="mt-0.5 text-muted-foreground">{t("flow.seedDetail")}</p></div>
          <div><p className="font-semibold text-foreground">{t("flow.postgis")}</p><p className="mt-0.5 text-muted-foreground">{t("flow.postgisDetail")}</p></div>
          <div><p className="font-semibold text-foreground">{t("flow.stream")}</p><p className="mt-0.5 text-muted-foreground">{t("flow.streamDetail")}</p></div>
          <div><p className="font-semibold text-foreground">{t("flow.view")}</p><p className="mt-0.5 text-muted-foreground">{t("flow.viewDetail")}</p></div>
        </div>
      </details>

      <div className="mt-3">
        <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Radio className="size-3" />{t("live.events")}</p>
        <div className="max-h-28 space-y-1 overflow-auto text-[11px]">
          {(snapshot?.events ?? []).slice(0, 8).map((e) => (
            <div key={e.eventId} className="flex items-center justify-between rounded bg-muted/25 px-2 py-1">
              <span>#{e.driverId} {e.eventType} Z{e.zoneId}</span>
              <span className="font-mono text-muted-foreground">{new Date(e.recordedAt).toLocaleTimeString()}</span>
            </div>
          ))}
          {!snapshot?.events?.length ? <p className="text-muted-foreground">{t("live.noEvents")}</p> : null}
        </div>
      </div>

      <div className="mt-3">
        <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Route className="size-3" />{t("live.assignments")}</p>
        <div className="max-h-28 space-y-1 overflow-auto text-[11px]">
          {(snapshot?.assignments ?? []).slice(0, 8).map((a) => (
            <div key={a.eventId} className="flex items-center justify-between rounded bg-muted/25 px-2 py-1">
              <span>O{a.orderId} → D{a.driverId} (#{a.rank})</span>
              <span className="font-mono text-muted-foreground">{(a.distanceM / 1000).toFixed(2)} km</span>
            </div>
          ))}
          {!snapshot?.assignments?.length ? <p className="text-muted-foreground">{t("live.noAssignments")}</p> : null}
        </div>
      </div>
    </div>
  )
}
