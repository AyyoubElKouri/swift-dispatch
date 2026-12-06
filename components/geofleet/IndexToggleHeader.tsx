"use client"

import { Layers3, Moon, Sun } from "lucide-react"

import { LanguageSwitcher } from "@/components/geofleet/LanguageSwitcher"
import { LatencyBadge } from "@/components/geofleet/LatencyBadge"
import { Switch } from "@/components/ui/switch"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import type { QueryKind } from "@/lib/spatialQueries"
import type { QueryMetrics } from "@/lib/geofleet-types"

interface IndexToggleHeaderProps {
  gistOn: boolean
  onToggleIndex: (checked: boolean) => void
  latency: number
  activeQuery: QueryKind
  running: boolean
  darkMode: boolean
  onToggleTheme: () => void
  metrics?: QueryMetrics
  indexBusy?: boolean
  telemetryRows: number
}

export function IndexToggleHeader({
  gistOn,
  onToggleIndex,
  latency,
  activeQuery,
  running,
  darkMode,
  onToggleTheme,
  metrics,
  indexBusy = false,
  telemetryRows,
}: IndexToggleHeaderProps) {
  const { t } = useI18n()
  return (
    <header className="border-b border-border bg-background/95 backdrop-blur">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3.5 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-charcoal text-[#FBFAF5]">
            <Layers3 className="size-5" />
            <span className="absolute -right-1 -bottom-1 size-3 rounded-full border-2 border-[#FBFAF5] bg-terracotta" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-lg leading-tight font-semibold tracking-tight text-foreground">
              GeoFleet
              <span className="ms-2 hidden font-normal text-muted-foreground sm:inline">
                {t("app.subtitle")}
              </span>
            </h1>
            <p className="mt-0.5 truncate text-[11px] tracking-wide text-muted-foreground uppercase">
              {t("app.corridor")} · {telemetryRows.toLocaleString()}{" "}
              {t("app.telemetryRows")} · PostGIS
            </p>
          </div>
        </div>

        <div className="ms-auto flex flex-wrap items-center gap-2">
          <LanguageSwitcher />
          <div
            className={cn(
              "flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors",
              gistOn
                ? "border-sage/35 bg-sage/[0.07]"
                : "border-terracotta/35 bg-terracotta/[0.06]"
            )}
          >
            <div>
              <p className="text-[9px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                {t("header.gist")}
              </p>
              <p
                className={cn(
                  "mt-0.5 flex items-center gap-1.5 text-xs font-semibold",
                  gistOn ? "text-sage" : "text-terracotta"
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    gistOn ? "bg-sage" : "bg-terracotta"
                  )}
                />
                {gistOn ? t("header.on") : t("header.off")}
                <span className="font-normal text-muted-foreground">
                  {gistOn ? t("header.indexActive") : t("header.seqScan")}
                </span>
              </p>
            </div>
            <Switch
              checked={gistOn}
              onCheckedChange={onToggleIndex}
              aria-label={t("header.gist")}
              disabled={indexBusy}
              className={cn(
                "data-checked:bg-sage",
                !gistOn && "data-unchecked:bg-terracotta/60"
              )}
            />
          </div>

          <LatencyBadge
            ms={latency}
            gistOn={gistOn}
            running={running}
            compact
            planNodeType={metrics?.planNodeType}
            rowsScanned={metrics?.rowsScanned}
          />

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={darkMode ? t("header.switchToLight") : t("header.switchToDark")}
            className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-card text-foreground shadow-sm hover:bg-accent"
          >
            {darkMode ? (
              <Sun className="size-4" />
            ) : (
              <Moon className="size-4" />
            )}
          </button>

          <div className="hidden max-w-[150px] border-s border-border ps-3 sm:block">
            <p className="text-[9px] tracking-wide text-muted-foreground uppercase">
              {t("header.benchmark")}
            </p>
            <p className="mt-0.5 truncate text-xs font-medium text-foreground">
              {t(`${activeQuery}.short`)} · {t(`${activeQuery}.tag`)}
            </p>
          </div>
        </div>
      </div>
    </header>
  )
}
