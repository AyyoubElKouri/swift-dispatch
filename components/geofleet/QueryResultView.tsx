"use client"

import { AlertTriangle, Bike, CheckCircle2, MapPin, Truck } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { OrderStatus } from "@/lib/geofleet-types"
import type { QueryResult } from "@/lib/spatialQueries"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

interface QueryResultViewProps {
  result?: QueryResult
}

function EmptyResult() {
  const { t } = useI18n()
  return (
    <Empty className="border border-dashed border-border bg-muted/25 p-4">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <MapPin />
        </EmptyMedia>
        <EmptyTitle>{t("result.emptyTitle")}</EmptyTitle>
        <EmptyDescription className="text-xs">
          {t("result.emptyDesc")}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const classes: Record<OrderStatus, string> = {
    PENDING: "bg-muted text-muted-foreground",
    ASSIGNED: "bg-sage/12 text-sage",
    PICKED_UP: "bg-sage/18 text-sage",
    IN_TRANSIT: "bg-terracotta/12 text-terracotta",
    DELIVERED: "bg-sage/12 text-sage",
    CANCELLED: "bg-destructive/10 text-destructive",
  }

  return (
    <Badge className={cn("h-5 px-1.5 text-[10px]", classes[status])}>
      {status.replace("_", " ")}
    </Badge>
  )
}

function VehicleBadge({ type }: { type: "BIKE" | "SCOOTER" | "VAN" }) {
  const Icon = type === "VAN" ? Truck : Bike
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Icon className="size-3.5" />
      {type}
    </span>
  )
}

export function QueryResultView({ result }: QueryResultViewProps) {
  const { t } = useI18n()
  if (!result) {
    return <EmptyResult />
  }

  if (result.kind === "q1") {
    return (
      <div className="overflow-hidden rounded-lg border border-border/80">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="h-8 w-8 px-2 text-[10px] uppercase">
                #
              </TableHead>
              <TableHead className="h-8 text-[10px] uppercase">
                {t("result.courier")}
              </TableHead>
              <TableHead className="h-8 text-[10px] uppercase">
                {t("result.distance")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((row, index) => (
              <TableRow key={row.driver.id}>
                <TableCell className="px-2 py-2">
                  <span className="grid size-5 place-items-center rounded-full bg-terracotta font-mono text-[10px] font-semibold text-[#FBFAF5]">
                    {index + 1}
                  </span>
                </TableCell>
                <TableCell className="py-2">
                  <p className="text-xs font-medium text-foreground">
                    {row.driver.fullName}
                  </p>
                  <VehicleBadge type={row.driver.vehicleType} />
                </TableCell>
                <TableCell className="py-2 font-mono text-xs font-semibold text-foreground tabular-nums">
                  {row.distanceKm.toFixed(2)} km
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    )
  }

  if (result.kind === "q2") {
    if (!result.zone) {
      return (
        <div className="flex items-start gap-2.5 rounded-lg border border-[#C1592B]/30 bg-[#C1592B]/8 p-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-terracotta" />
          <div>
            <p className="text-xs font-semibold text-foreground">
              {t("result.outsideTitle")}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              {result.point[0].toFixed(5)}, {result.point[1].toFixed(5)}
            </p>
          </div>
        </div>
      )
    }

    return (
      <div className="rounded-lg border border-sage/25 bg-sage/[0.06] p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              {t("result.matchedDistrict")}
            </p>
            <p className="mt-1 text-lg leading-tight font-semibold text-foreground">
              {result.zone.name}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {result.label}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] tracking-wide text-muted-foreground uppercase">
              {t("result.baseFee")}
            </p>
            <p className="font-mono text-lg font-semibold text-terracotta">
              {result.zone.baseFee}
              <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                MAD
              </span>
            </p>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-1.5 border-t border-sage/20 pt-2 font-mono text-[10px] text-muted-foreground">
          <MapPin className="size-3" />
          {result.point[0].toFixed(5)}, {result.point[1].toFixed(5)}
        </div>
      </div>
    )
  }

  if (result.kind === "q3") {
    if (result.rows.length === 0) {
      return (
        <div className="rounded-lg border border-border bg-muted/30 p-4 text-center text-xs text-muted-foreground">
          {t("result.noOrdersRadius", {
            radius: result.radiusKm.toFixed(1),
            warehouse: result.warehouse.name,
          })}
        </div>
      )
    }

    return (
      <div className="overflow-hidden rounded-lg border border-border/80">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="h-8 text-[10px] uppercase">{t("result.order")}</TableHead>
              <TableHead className="h-8 text-[10px] uppercase">
                {t("result.customer")}
              </TableHead>
              <TableHead className="h-8 text-[10px] uppercase">
                {t("result.status")}
              </TableHead>
              <TableHead className="h-8 text-end text-[10px] uppercase">
                {t("result.dist")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((row) => (
              <TableRow key={row.order.id}>
                <TableCell className="py-2 font-mono text-[11px] font-medium">
                  #{row.order.id}
                </TableCell>
                <TableCell className="max-w-[120px] truncate py-2 text-xs">
                  {row.customer.fullName}
                </TableCell>
                <TableCell className="py-2">
                  <OrderStatusBadge status={row.order.status} />
                </TableCell>
                <TableCell className="py-2 text-end font-mono text-[11px] font-semibold tabular-nums">
                  {row.distanceKm.toFixed(2)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    )
  }

  if (result.kind === "q4") {
    if (result.rows.length === 0) {
      return (
        <div className="flex items-center gap-2 rounded-lg border border-sage/30 bg-sage/8 p-3 text-xs text-sage">
          <CheckCircle2 className="size-4" />
          {t("result.noConflicts")}
        </div>
      )
    }

    return (
      <div className="rounded-lg border border-[#B3261E]/25 bg-[#B3261E]/[0.04]">
        <div className="flex items-center justify-between border-b border-[#B3261E]/20 px-3 py-2">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-[#B3261E] uppercase">
            <AlertTriangle className="size-3.5" />
            {result.rows.length} {t("result.routeConflicts")}
          </span>
          <Badge className="h-5 bg-[#B3261E] px-1.5 font-mono text-[10px] text-white">
            ST_Intersects
          </Badge>
        </div>
        <div className="flex flex-col divide-y divide-[#B3261E]/10">
          {result.rows.map((row) => (
            <div
              key={`${row.order.id}-${row.area.id}`}
              className="flex items-start gap-2.5 px-3 py-2"
            >
              <span className="mt-0.5 font-mono text-[11px] font-bold text-[#B3261E]">
                #{row.order.id}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[11px] font-medium text-foreground">
                  {row.area.reason}
                </p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {row.order.status.replace("_", " ")} · {t("result.fee")}{" "}
                  {row.order.deliveryFee} MAD
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border/80">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="h-8 text-[10px] uppercase">
              {t("result.district")}
            </TableHead>
            <TableHead className="h-8 text-end text-[10px] uppercase">
              {t("result.deliveries")}
            </TableHead>
            <TableHead className="h-8 text-end text-[10px] uppercase">
              {t("result.avgRoute")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {result.rows.map((row) => (
            <TableRow key={row.zone.id}>
              <TableCell className="py-2">
                <p className="text-xs font-medium text-foreground">
                  {row.zone.name}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {row.zone.baseFee} MAD base fee
                </p>
              </TableCell>
              <TableCell className="py-2 text-end font-mono text-xs font-semibold tabular-nums">
                {row.totalDeliveries}
              </TableCell>
              <TableCell className="py-2 text-end font-mono text-xs text-muted-foreground tabular-nums">
                {row.avgRouteKm.toFixed(2)} km
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
