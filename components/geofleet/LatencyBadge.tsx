"use client"

import { DatabaseZap, TableProperties } from "lucide-react"

import { useAnimatedNumber } from "@/hooks/use-animated-number"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

interface LatencyBadgeProps {
  ms: number
  gistOn: boolean
  running?: boolean
  compact?: boolean
  planNodeType?: string
  rowsScanned?: number
}

export function LatencyBadge({
  ms,
  gistOn,
  running = false,
  compact = false,
  planNodeType,
  rowsScanned,
}: LatencyBadgeProps) {
  const { t } = useI18n()
  const animated = useAnimatedNumber(ms)
  const Icon = gistOn ? DatabaseZap : TableProperties

  return (
    <div
      className={cn(
        "flex items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors",
        gistOn
          ? "border-sage/25 bg-sage/5"
          : "border-terracotta/25 bg-terracotta/5",
        compact && "gap-2 px-2.5 py-1.5"
      )}
      aria-live="polite"
    >
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-md",
          gistOn ? "bg-sage text-[#FBFAF5]" : "bg-terracotta text-[#FBFAF5]",
          compact && "size-6"
        )}
      >
        <Icon className={compact ? "size-3.5" : "size-4"} />
      </span>
      <div className="min-w-0">
        <div className="flex items-baseline gap-1">
          <span
            className={cn(
              "font-mono text-lg leading-none font-semibold text-foreground tabular-nums",
              compact && "text-sm"
            )}
          >
            {running ? "..." : animated.toFixed(1)}
          </span>
          <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
            {t("latency.ms")}
          </span>
        </div>
        <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
          {planNodeType ??
            (gistOn ? t("latency.gistActive") : t("latency.gistInactive"))}
          {rowsScanned !== undefined
            ? ` · ${rowsScanned.toLocaleString()} ${t("latency.rows")}`
            : ""}
        </p>
      </div>
    </div>
  )
}
