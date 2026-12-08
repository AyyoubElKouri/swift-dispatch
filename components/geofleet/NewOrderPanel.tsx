"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  Check,
  Crosshair,
  MapPin,
  Navigation,
  ReceiptText,
  Search,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type {
  Coord,
  CreatedOrder,
  Customer,
  LiveAssignment,
  OrderQuote,
  Warehouse,
} from "@/lib/geofleet-types"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

interface NewOrderPanelProps {
  warehouses: Warehouse[]
  customers: Customer[]
  warehouseId: number
  onWarehouseChange: (id: number) => void
  customerId: number | null
  onCustomerChange: (id: number) => void
  dropoff: Coord | null
  pickMode: boolean
  onEnablePickMode: () => void
  quote: OrderQuote | null
  quoteLoading: boolean
  quoteError: string | null
  creating: boolean
  createdOrder: CreatedOrder | null
  createdAssignments: LiveAssignment[]
  createError: string | null
  onSubmit: () => void
  onReset: () => void
}

function mad(value: number) {
  return `${value.toFixed(2)} MAD`
}

export function NewOrderPanel({
  warehouses,
  customers,
  warehouseId,
  onWarehouseChange,
  customerId,
  onCustomerChange,
  dropoff,
  pickMode,
  onEnablePickMode,
  quote,
  quoteLoading,
  quoteError,
  creating,
  createdOrder,
  createdAssignments,
  createError,
  onSubmit,
  onReset,
}: NewOrderPanelProps) {
  const { t } = useI18n()
  const [mode, setMode] = useState<"map" | "customer">("map")
  const [customerQuery, setCustomerQuery] = useState("")
  const lastCreatedRef = useRef<CreatedOrder | null>(null)
  const canValidate =
    Boolean(dropoff) &&
    Boolean(quote) &&
    !quoteLoading &&
    !creating &&
    !quoteError

  useEffect(() => {
    if (lastCreatedRef.current && !createdOrder) {
      setMode(customerId !== null ? "customer" : "map")
      setCustomerQuery("")
    }
    lastCreatedRef.current = createdOrder
  }, [createdOrder, customerId])

  const filteredCustomers = useMemo(() => {
    const query = customerQuery.trim().toLowerCase()
    const list = query
      ? customers.filter((customer) =>
          customer.fullName.toLowerCase().includes(query)
        )
      : customers
    return list.slice(0, 8)
  }, [customerQuery, customers])
  const selectedWarehouse = warehouses.find(
    (warehouse) => warehouse.id === warehouseId
  )

  return (
    <div className="rounded-lg border border-border/80 bg-card p-3.5 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-terracotta uppercase">
            <ReceiptText className="size-3" />
            {t("order.title")}
          </p>
          <p className="mt-0.5 text-[10px] text-muted-foreground">
            {t("order.subtitle")}
          </p>
        </div>
        {createdOrder ? (
          <Badge variant="outline" className="border-sage/30 text-sage">
            <Check className="size-3" />#{createdOrder.id}
          </Badge>
        ) : null}
      </div>

      <div className="mt-2.5 space-y-2">
        <div>
          <p className="mb-1 text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">
            {t("order.warehouse")}
          </p>
          <Select
            value={String(warehouseId)}
            onValueChange={(value) => {
              if (value) onWarehouseChange(Number(value))
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue>
                {(value) =>
                  warehouses.find((warehouse) => String(warehouse.id) === value)
                    ?.name ?? t("order.warehouse")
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
          {selectedWarehouse ? (
            <p className="mt-1 font-mono text-[9px] text-muted-foreground">
              {t("order.pickup")}: {selectedWarehouse.location[0].toFixed(5)},{" "}
              {selectedWarehouse.location[1].toFixed(5)}
            </p>
          ) : null}
        </div>

        <div>
          <p className="mb-1 text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">
            {t("order.arrival")}
          </p>
          <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1">
            <button
              type="button"
              onClick={() => setMode("map")}
              className={cn(
                "flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium transition-colors",
                mode === "map"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Crosshair className="size-3" />
              {pickMode ? t("order.picking") : t("order.modeMap")}
            </button>
            <button
              type="button"
              onClick={() => setMode("customer")}
              className={cn(
                "flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium transition-colors",
                mode === "customer"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <MapPin className="size-3" />
              {t("order.modeCustomer")}
            </button>
          </div>
        </div>

        {mode === "map" ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-dashed border-border px-2 py-1.5">
            <div className="min-w-0">
              <p className="truncate text-[10px] text-muted-foreground">
                {dropoff ? t("order.picked") : t("order.needDropoff")}
              </p>
              {dropoff ? (
                <p className="font-mono text-[10px] text-foreground">
                  {dropoff[0].toFixed(5)}, {dropoff[1].toFixed(5)}
                </p>
              ) : null}
            </div>
            <Button
              size="sm"
              variant={pickMode ? "default" : "outline"}
              className="h-7 shrink-0 text-[10px]"
              onClick={onEnablePickMode}
            >
              <Crosshair data-icon="inline-start" className="size-3" />
              {t("order.pickOnMap")}
            </Button>
          </div>
        ) : (
          <div>
            <p className="mb-1 text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">
              {t("order.selectCustomer")}
            </p>
            <div className="relative">
              <Search className="pointer-events-none absolute start-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={customerQuery}
                onChange={(event) => setCustomerQuery(event.target.value)}
                placeholder={t("order.searchCustomer")}
                className="h-8 ps-7 text-[11px]"
              />
            </div>
            <div className="mt-1 max-h-28 space-y-0.5 overflow-auto">
              {filteredCustomers.map((customer) => (
                <button
                  type="button"
                  key={customer.id}
                  onClick={() => onCustomerChange(customer.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-start text-[10px] transition-colors hover:bg-muted",
                    customerId === customer.id &&
                      "bg-terracotta/10 ring-1 ring-terracotta/30"
                  )}
                >
                  <span className="truncate">{customer.fullName}</span>
                  <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
                    #{customer.id}
                  </span>
                </button>
              ))}
              {!filteredCustomers.length ? (
                <p className="px-1.5 py-1 text-[10px] text-muted-foreground">
                  {t("order.noCustomer")}
                </p>
              ) : null}
            </div>
          </div>
        )}

        <div className="rounded-md border border-border/70 bg-muted/25 p-2.5">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1 text-[9px] font-semibold tracking-wide text-muted-foreground uppercase">
              <Navigation className="size-3" />
              {t("order.estimate")}
            </p>
            {quote?.zoneName ? (
              <span className="max-w-[55%] truncate text-[9px] text-muted-foreground">
                {quote.zoneName}
              </span>
            ) : quote ? (
              <span className="text-[9px] text-muted-foreground">
                {t("order.outsideZone")}
              </span>
            ) : null}
          </div>

          {quoteLoading ? (
            <p className="mt-1.5 text-[10px] text-muted-foreground">
              {t("order.estimating")}
            </p>
          ) : quoteError ? (
            <p className="mt-1.5 text-[10px] text-destructive">{quoteError}</p>
          ) : quote ? (
            <>
              <div className="mt-1.5 space-y-0.5 text-[10px]">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">
                    {t("order.distance")}
                  </span>
                  <span className="font-mono">
                    {quote.distanceKm.toFixed(2)} km
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">
                    {t("order.baseFee")}
                  </span>
                  <span className="font-mono">{mad(quote.baseFee)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">
                    {t("order.perKm")}
                  </span>
                  <span className="font-mono">{mad(quote.perKm)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">
                    {t("order.surge")}{" "}
                    <span className="font-mono">
                      ({quote.pendingOrders}/{quote.availableDrivers})
                    </span>
                  </span>
                  <span className="font-mono">×{quote.surge.toFixed(2)}</span>
                </div>
                <div className="mt-1 flex justify-between gap-2 border-t border-border/70 pt-1 text-xs font-semibold">
                  <span>{t("order.total")}</span>
                  <span className="font-mono text-terracotta">
                    {mad(quote.total)}
                  </span>
                </div>
              </div>
              <p className="mt-1 text-[9px] text-muted-foreground">
                {t("order.pendingOrders")}: {quote.pendingOrders} ·{" "}
                {t("order.availableDrivers")}: {quote.availableDrivers}
              </p>
            </>
          ) : (
            <p className="mt-1.5 text-[10px] text-muted-foreground">
              {t("order.needDropoff")}
            </p>
          )}
        </div>

        {createdOrder ? (
          <div className="rounded-md border border-sage/30 bg-sage/5 p-2.5">
            <p className="flex items-center gap-1 text-[11px] font-semibold text-sage">
              <Check className="size-3.5" />
              {t("order.created")} #{createdOrder.id}
            </p>
            <p className="mt-0.5 flex items-center justify-between text-[10px] text-muted-foreground">
              <span>{t("order.total")}</span>
              <span className="font-mono text-foreground">
                {mad(createdOrder.totalPrice)}
              </span>
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              {createdAssignments.length
                ? t("order.topCandidates")
                : t("order.waitingAssignment")}
            </p>
            {createdAssignments.length ? (
              <div className="mt-1 space-y-0.5">
                {[...createdAssignments]
                  .sort((a, b) => a.rank - b.rank)
                  .map((candidate) => (
                    <div
                      key={`${candidate.rank}-${candidate.driverId}`}
                      className="flex items-center justify-between gap-2 text-[10px]"
                    >
                      <span className="font-mono">
                        #{candidate.rank} D{candidate.driverId}
                      </span>
                      <span className="font-mono text-muted-foreground">
                        {(candidate.distanceM / 1000).toFixed(2)} km
                      </span>
                    </div>
                  ))}
              </div>
            ) : null}
            <div className="mt-1.5 flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-[10px]"
                onClick={onReset}
              >
                {t("order.reset")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <Button
              className="h-8 w-full bg-terracotta text-[11px] text-white hover:bg-terracotta/90"
              onClick={onSubmit}
              disabled={!canValidate}
            >
              {creating ? (
                <Spinner data-icon="inline-start" className="size-3.5" />
              ) : (
                <Check data-icon="inline-start" className="size-3.5" />
              )}
              {creating ? t("order.creating") : t("order.validate")}
            </Button>
            {createError ? (
              <p className="text-[10px] text-destructive">{createError}</p>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
