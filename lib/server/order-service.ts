import { createHash } from "crypto"

import { prisma } from "@/lib/prisma"
import type {
  CreatedOrder,
  OrderLifecycle,
  OrderQuote,
} from "@/lib/geofleet-types"

const DEFAULT_TARIF_KM = 3
const DEFAULT_BASE_FEE = 25
const DEFAULT_SURGE_SENSITIVITY = 10
const MAX_DISTANCE_KM = 40
const ANONYMOUS_CUSTOMER_PHONE = "+212600000000"
const UUID_NAMESPACE_DNS = "6ba7b810-9dad-11d1-80b4-00c04fd430c8"

export class OrderServiceError extends Error {
  code: string
  status: number

  constructor(code: string, message: string, status = 400) {
    super(message)
    this.name = "OrderServiceError"
    this.code = code
    this.status = status
  }
}

function round(value: number, digits = 2) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function tariffPerKm() {
  const value = Number(process.env.TARIF_KM ?? DEFAULT_TARIF_KM)
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_TARIF_KM
}

function surgeSensitivity() {
  const value = Number(
    process.env.SURGE_SENSITIVITY ?? DEFAULT_SURGE_SENSITIVITY
  )
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_SURGE_SENSITIVITY
}

/**
 * UUID v5 (SHA-1, RFC 4122) so replaying the same order always yields the
 * same event id. This is what makes Kafka/Sedona replays idempotent.
 */
export function orderEventId(orderId: number) {
  const namespace = Buffer.from(UUID_NAMESPACE_DNS.replaceAll("-", ""), "hex")
  const hash = createHash("sha1")
    .update(
      Buffer.concat([namespace, Buffer.from(`geofleet:order:${orderId}`)])
    )
    .digest()
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

type QuoteInput = {
  warehouseId: number
  dropoffLat: number
  dropoffLon: number
}

type QuoteRow = {
  warehouseId: number
  warehouseName: string
  pickupLat: number
  pickupLon: number
  distanceKm: number
  zoneId: number | null
  zoneName: string | null
  baseFee: number | null
  pendingOrders: number
  availableDrivers: number
  inCorridor: boolean
}

export async function quoteOrder(input: QuoteInput): Promise<OrderQuote> {
  const rows = await prisma.$queryRaw<QuoteRow[]>`
    WITH w AS (
      SELECT id, name, location FROM warehouses WHERE id = ${input.warehouseId}
    ), p AS (
      SELECT ST_SetSRID(ST_MakePoint(${input.dropoffLon}, ${input.dropoffLat}), 4326) AS geom
    )
    SELECT w.id AS "warehouseId",
           w.name AS "warehouseName",
           ST_Y(w.location) AS "pickupLat",
           ST_X(w.location) AS "pickupLon",
           ST_Distance(w.location::geography, p.geom::geography) / 1000.0 AS "distanceKm",
           z.id AS "zoneId",
           z.name AS "zoneName",
           z.base_fee::float8 AS "baseFee",
           COALESCE(z."pendingInZone", 0) AS "pendingOrders",
           (
             SELECT count(*)::int
             FROM driver_positions_latest d
             WHERE d.status = 'AVAILABLE'
               AND ST_DWithin(d.geom::geography, p.geom::geography, 3000)
           ) AS "availableDrivers",
           EXISTS (SELECT 1 FROM cities c WHERE ST_Contains(c.boundary, p.geom)) AS "inCorridor"
    FROM w
    CROSS JOIN p
    LEFT JOIN LATERAL (
      SELECT dz.id, dz.name, dz.base_fee,
             (
               SELECT count(*)::int
               FROM orders o
               WHERE o.status = 'PENDING'
                 AND o.created_at > now() - interval '10 minutes'
                 AND (
                   (o.dropoff_point IS NOT NULL AND ST_Contains(dz.geom, o.dropoff_point))
                   OR (
                     o.dropoff_point IS NULL
                     AND EXISTS (
                       SELECT 1 FROM customers c
                       WHERE c.id = o.customer_id
                         AND ST_Contains(dz.geom, c.address_point)
                     )
                   )
                 )
             ) AS "pendingInZone"
      FROM delivery_zones dz
      WHERE ST_Contains(dz.geom, p.geom)
      ORDER BY dz.id
      LIMIT 1
    ) z ON true
  `

  const row = rows[0]
  if (!row) {
    throw new OrderServiceError(
      "WAREHOUSE_NOT_FOUND",
      `Warehouse ${input.warehouseId} not found`,
      404
    )
  }
  const distanceKm = round(Number(row.distanceKm), 3)
  if (distanceKm > MAX_DISTANCE_KM) {
    throw new OrderServiceError(
      "DISTANCE_TOO_FAR",
      `The drop-off point is ${distanceKm} km away (max ${MAX_DISTANCE_KM} km)`,
      400
    )
  }
  if (!row.inCorridor) {
    throw new OrderServiceError(
      "OUTSIDE_CORRIDOR",
      "The drop-off point is outside the service corridor",
      400
    )
  }

  const pendingOrders = Number(row.pendingOrders)
  const availableDrivers = Number(row.availableDrivers)
  const surge =
    pendingOrders === 0
      ? 1
      : round(
          Math.min(
            2,
            1 +
              (surgeSensitivity() * pendingOrders) /
                Math.max(1, availableDrivers)
          ),
          2
        )
  const baseFee = round(Number(row.baseFee ?? DEFAULT_BASE_FEE))
  const perKm = tariffPerKm()
  const subtotal = round(baseFee + distanceKm * perKm)
  const total = round(subtotal * surge)

  return {
    warehouseId: row.warehouseId,
    warehouseName: row.warehouseName,
    pickupLat: Number(row.pickupLat),
    pickupLon: Number(row.pickupLon),
    distanceKm,
    zoneId: row.zoneId,
    zoneName: row.zoneName,
    baseFee,
    perKm,
    surge,
    subtotal,
    total,
    pendingOrders,
    availableDrivers,
  }
}

type CreateOrderInput = QuoteInput & {
  customerId?: number | null
}

export function parseOrderInput(body: unknown): CreateOrderInput {
  if (!body || typeof body !== "object") {
    throw new OrderServiceError("INVALID_BODY", "JSON body is required", 400)
  }
  const value = body as Record<string, unknown>
  const warehouseId = Number(value.warehouseId)
  const dropoffLat = Number(value.dropoffLat)
  const dropoffLon = Number(value.dropoffLon)

  if (!Number.isInteger(warehouseId) || warehouseId <= 0) {
    throw new OrderServiceError(
      "INVALID_WAREHOUSE",
      "warehouseId is invalid",
      400
    )
  }
  if (!Number.isFinite(dropoffLat) || dropoffLat < -90 || dropoffLat > 90) {
    throw new OrderServiceError("INVALID_DROPOFF", "dropoffLat is invalid", 400)
  }
  if (!Number.isFinite(dropoffLon) || dropoffLon < -180 || dropoffLon > 180) {
    throw new OrderServiceError("INVALID_DROPOFF", "dropoffLon is invalid", 400)
  }

  let customerId: number | null = null
  if (value.customerId !== undefined && value.customerId !== null) {
    const parsed = Number(value.customerId)
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new OrderServiceError(
        "INVALID_CUSTOMER",
        "customerId is invalid",
        400
      )
    }
    customerId = parsed
  }

  return { warehouseId, dropoffLat, dropoffLon, customerId }
}

export async function createOrder(
  input: CreateOrderInput
): Promise<{ order: CreatedOrder; quote: OrderQuote }> {
  const quote = await quoteOrder(input)

  const created = await prisma.$transaction(async (tx) => {
    let customerId = input.customerId ?? null

    if (customerId !== null) {
      const existing = await tx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM customers WHERE id = ${customerId}
      `
      if (!existing[0]) {
        throw new OrderServiceError(
          "CUSTOMER_NOT_FOUND",
          `Customer ${customerId} not found`,
          404
        )
      }
    } else {
      // Map-picked drop-offs share one dedicated anonymous customer instead
      // of inserting a new customer row for every order.
      const anonymous = await tx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM customers
        WHERE phone = ${ANONYMOUS_CUSTOMER_PHONE}
        ORDER BY id
        LIMIT 1
      `
      if (anonymous[0]) {
        customerId = anonymous[0].id
      } else {
        const createdCustomer = await tx.$queryRaw<Array<{ id: number }>>`
          INSERT INTO customers (full_name, phone, street_address, address_point)
          VALUES (
            'Client anonyme',
            ${ANONYMOUS_CUSTOMER_PHONE},
            'Client anonyme',
            ST_SetSRID(ST_MakePoint(-7.613, 33.601), 4326)
          )
          RETURNING id
        `
        customerId = createdCustomer[0].id
      }
    }

    const orders = await tx.$queryRaw<Array<{ id: number }>>`
      INSERT INTO orders (
        warehouse_id, customer_id, status, delivery_fee, delivery_route,
        dropoff_point, distance_km, surge_multiplier, total_price, created_at
      )
      VALUES (
        ${input.warehouseId},
        ${customerId},
        'PENDING'::"OrderStatus",
        ${quote.baseFee},
        (
          SELECT ST_MakeLine(location, ST_SetSRID(ST_MakePoint(${input.dropoffLon}, ${input.dropoffLat}), 4326))
          FROM warehouses WHERE id = ${input.warehouseId}
        ),
        ST_SetSRID(ST_MakePoint(${input.dropoffLon}, ${input.dropoffLat}), 4326),
        ${quote.distanceKm},
        ${quote.surge},
        ${quote.total},
        now()
      )
      RETURNING id
    `

    return { orderId: orders[0].id, customerId }
  })

  const eventId = orderEventId(created.orderId)
  const ts = new Date().toISOString()
  const order: CreatedOrder = {
    id: created.orderId,
    eventId,
    status: "PENDING",
    customerId: created.customerId,
    warehouseId: quote.warehouseId,
    totalPrice: quote.total,
    distanceKm: quote.distanceKm,
    surgeMultiplier: quote.surge,
    baseFee: quote.baseFee,
    createdAt: ts,
    pickup: [quote.pickupLat, quote.pickupLon],
    dropoff: [input.dropoffLat, input.dropoffLon],
  }

  await publishOrderEvent({
    event_id: eventId,
    order_id: created.orderId,
    type: "CREATED",
    customer_id: created.customerId,
    warehouse_id: quote.warehouseId,
    pickup_lat: quote.pickupLat,
    pickup_lon: quote.pickupLon,
    dropoff_lat: input.dropoffLat,
    dropoff_lon: input.dropoffLon,
    ts,
  })

  return { order, quote }
}

type OrderEventPayload = {
  event_id: string
  order_id: number
  type: "CREATED"
  customer_id: number
  warehouse_id: number
  pickup_lat: number
  pickup_lon: number
  dropoff_lat: number
  dropoff_lon: number
  ts: string
}

async function publishOrderEvent(payload: OrderEventPayload) {
  const baseUrl = (process.env.PRODUCER_URL ?? "http://localhost:8090").replace(
    /\/$/,
    ""
  )
  let response: Response
  try {
    response = await fetch(`${baseUrl}/publish-order`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    })
  } catch (error) {
    throw new OrderServiceError(
      "PUBLISH_FAILED",
      `Unable to reach the producer: ${error instanceof Error ? error.message : "network error"}`,
      502
    )
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "")
    throw new OrderServiceError(
      "PUBLISH_FAILED",
      `Producer refused the order (${response.status})${detail ? `: ${detail}` : ""}`,
      502
    )
  }
}

type LifecycleRow = {
  orderId: number
  status: OrderLifecycle["status"]
  driverId: number | null
  assignedAt: Date | null
  deliveredAt: Date | null
  pickupLat: number
  pickupLon: number
  dropoffLat: number | null
  dropoffLon: number | null
  warehouseName: string
  customerName: string
}

function mapLifecycle(row: LifecycleRow): OrderLifecycle {
  return {
    orderId: Number(row.orderId),
    status: row.status,
    driverId: row.driverId === null ? null : Number(row.driverId),
    assignedAt: row.assignedAt ? row.assignedAt.toISOString() : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    pickup: [Number(row.pickupLat), Number(row.pickupLon)],
    dropoff:
      row.dropoffLat === null || row.dropoffLon === null
        ? null
        : [Number(row.dropoffLat), Number(row.dropoffLon)],
    warehouseName: row.warehouseName,
    customerName: row.customerName,
  }
}

export async function getOrderLifecycle(
  orderId: number
): Promise<OrderLifecycle> {
  const rows = await prisma.$queryRaw<LifecycleRow[]>`
    SELECT o.id AS "orderId", o.status::text AS status, o.driver_id AS "driverId",
           o.assigned_at AS "assignedAt", o.delivered_at AS "deliveredAt",
           ST_Y(w.location) AS "pickupLat", ST_X(w.location) AS "pickupLon",
           ST_Y(COALESCE(o.dropoff_point, c.address_point)) AS "dropoffLat",
           ST_X(COALESCE(o.dropoff_point, c.address_point)) AS "dropoffLon",
           w.name AS "warehouseName", c.full_name AS "customerName"
    FROM orders o
    JOIN warehouses w ON w.id = o.warehouse_id
    JOIN customers c ON c.id = o.customer_id
    WHERE o.id = ${orderId}
  `
  if (!rows[0]) {
    throw new OrderServiceError("ORDER_NOT_FOUND", "Order not found", 404)
  }
  return mapLifecycle(rows[0])
}

/**
 * Manually assign the best eligible driver from the latest Sedona
 * dispatch_assignments batch (rank order). The producer also auto-assigns
 * fresh orders; both paths use the same guards: one active order per driver.
 */
export async function assignBestDriver(
  orderId: number
): Promise<OrderLifecycle> {
  const current = await getOrderLifecycle(orderId)
  if (current.status !== "PENDING") {
    throw new OrderServiceError(
      "ORDER_NOT_PENDING",
      `Order is already ${current.status}`,
      409
    )
  }

  const candidates = await prisma.$queryRaw<Array<{ driverId: number }>>`
    WITH latest AS (
      SELECT MAX(recorded_at) AS recorded_at
      FROM dispatch_assignments
      WHERE order_id = ${orderId}
    )
    SELECT da.driver_id AS "driverId"
    FROM dispatch_assignments da
    JOIN latest l ON l.recorded_at = da.recorded_at
    WHERE da.order_id = ${orderId}
    ORDER BY da.rank ASC
  `
  if (!candidates.length) {
    throw new OrderServiceError(
      "ASSIGNMENTS_NOT_READY",
      "No Sedona candidates yet for this order",
      404
    )
  }

  for (const candidate of candidates) {
    const driverId = Number(candidate.driverId)
    const claimed = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM drivers WHERE id = ${driverId} FOR UPDATE
      `
      if (!locked[0]) return false
      const active = await tx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM orders
        WHERE driver_id = ${driverId}
          AND status IN ('ASSIGNED'::"OrderStatus", 'PICKED_UP'::"OrderStatus", 'IN_TRANSIT'::"OrderStatus")
        LIMIT 1
      `
      if (active.length) return false
      const live = await tx.$queryRaw<Array<{ driver_id: number }>>`
        SELECT driver_id FROM driver_positions_latest
        WHERE driver_id = ${driverId} AND status = 'AVAILABLE'
      `
      if (!live.length) return false
      const updated = await tx.$queryRaw<Array<{ id: number }>>`
        UPDATE orders
        SET status = 'ASSIGNED'::"OrderStatus", driver_id = ${driverId}, assigned_at = now()
        WHERE id = ${orderId}
          AND status = 'PENDING'::"OrderStatus"
          AND driver_id IS NULL
        RETURNING id
      `
      if (!updated.length) return false
      await tx.$queryRaw`
        UPDATE drivers
        SET status = 'BUSY'::"DriverStatus", updated_at = now()
        WHERE id = ${driverId}
      `
      return true
    })
    if (claimed) return getOrderLifecycle(orderId)
  }

  throw new OrderServiceError(
    "NO_DRIVER_AVAILABLE",
    "No candidate driver is currently available",
    409
  )
}
