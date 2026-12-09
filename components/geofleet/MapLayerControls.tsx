"use client"

import { useState } from "react"
import {
  Bike,
  ChevronDown,
  Layers3,
  MapPin,
  Package,
  Radar,
  Route,
  ShieldAlert,
  Sparkles,
  Warehouse,
} from "lucide-react"

import type { LayerState } from "@/components/geofleet/MapCanvas"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

const items: Array<{
  key: keyof LayerState
  labelKey: string
  icon: typeof Layers3
}> = [
  { key: "zones", labelKey: "layers.zones", icon: Layers3 },
  { key: "restricted", labelKey: "layers.restricted", icon: ShieldAlert },
  { key: "warehouses", labelKey: "layers.warehouses", icon: Warehouse },
  { key: "customers", labelKey: "layers.customers", icon: MapPin },
  { key: "orders", labelKey: "layers.orders", icon: Package },
  { key: "drivers", labelKey: "layers.drivers", icon: Bike },
  { key: "routes", labelKey: "layers.routes", icon: Route },
  { key: "telemetry", labelKey: "layers.telemetry", icon: Radar },
]

export function MapLayerControls({
  layers,
  onToggleLayer,
  demoMode,
  onToggleDemo,
}: {
  layers: LayerState
  onToggleLayer: (key: keyof LayerState) => void
  demoMode: boolean
  onToggleDemo: () => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const activeCount = Object.values(layers).filter(Boolean).length

  return (
    <section className="mx-4 mt-3 rounded-lg border border-border bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between px-3 py-2 text-start"
      >
        <span className="text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          {t("layers.title")}{" "}
          <span className="ms-1 font-normal">
            {activeCount}/{items.length}
          </span>
        </span>
        <ChevronDown
          className={cn("size-3.5 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div className="border-t border-border p-2">
          <button
            type="button"
            aria-pressed={demoMode}
            onClick={onToggleDemo}
            className={cn(
              "mb-1 flex w-full items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-[10px]",
              demoMode
                ? "border-terracotta/40 bg-terracotta/10 text-foreground"
                : "border-border text-muted-foreground hover:bg-muted/60"
            )}
          >
            <span className="flex items-center gap-1.5">
              <Sparkles className="size-3.5" />
              {t("layers.demo")}
            </span>
            <span className="font-medium">
              {demoMode ? t("layers.demoSample") : t("layers.demoAll")}
            </span>
          </button>
          <div className="grid grid-cols-2 gap-1">
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={layers[item.key]}
                onClick={() => onToggleLayer(item.key)}
                className={cn(
                  "flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-start text-[10px]",
                  layers[item.key]
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted/60"
                )}
              >
                <item.icon className="size-3.5 shrink-0" />
                <span className="truncate">{t(item.labelKey)}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  )
}
