import http from "node:http"
import { createHash, randomUUID } from "node:crypto"
import { Kafka, logLevel } from "kafkajs"
import pg from "pg"

const { Pool } = pg

const DATABASE_URL = process.env.DATABASE_URL
const KAFKA_BROKERS = (process.env.KAFKA_BROKERS ?? "kafka:9092").split(",")
const PORT = Number(process.env.PRODUCER_PORT ?? 8090)
const SPEED_FACTOR = Math.max(1, Number(process.env.SPEED_FACTOR ?? 10))
const configuredOrderRate = Number(process.env.ORDERS_PER_SEC ?? 0.2)
const ORDERS_PER_SEC =
  Number.isFinite(configuredOrderRate) && configuredOrderRate > 0
    ? configuredOrderRate
    : 0.2
const LOOP = (process.env.LOOP ?? "true") === "true"
const AUTO_START = (process.env.AUTO_START ?? "false") === "true"
const AUTO_ASSIGN = (process.env.AUTO_ASSIGN ?? "true") === "true"
const TICK_MS = Math.max(500, Math.floor(3000 / SPEED_FACTOR))
const SIM_DT_S = (TICK_MS / 1000) * SPEED_FACTOR
const MAX_TURN_DEG = 25
const RUN_ID = randomUUID()

if (!DATABASE_URL) throw new Error("DATABASE_URL is required")

const pool = new Pool({ connectionString: DATABASE_URL, max: 2 })
const kafka = new Kafka({
  clientId: "geofleet-producer",
  brokers: KAFKA_BROKERS,
  logLevel: logLevel.NOTHING,
})
const producer = kafka.producer()

type TaskPhase = "TO_PICKUP" | "AT_PICKUP" | "TO_DROPOFF"

type DriverTask = {
  orderId: number
  phase: TaskPhase
  phaseTick: number
  pickupLat: number
  pickupLon: number
  dropoffLat: number
  dropoffLon: number
}

type DriverState = {
  driverId: number
  lat: number
  lon: number
  speedKmh: number
  heading: number
  status: string
  rand: () => number
  targetLat: number
  targetLon: number
  task: DriverTask | null
}
type OrderRow = {
  event_id: string
  order_id: number
  type: string
  customer_id: number
  warehouse_id: number
  pickup_lat: number
  pickup_lon: number
  dropoff_lat: number
  dropoff_lon: number
  ts: string
}

let running = AUTO_START
let stopRequested = false
let sentPositions = 0
let sentOrders = 0
let lastError: string | null = null
let loopCount = 0
let tick = 0
let activeTaskCount = 0

function mulberry32(seed: number) {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), t | 1)
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}
function randn(r: () => number) {
  let u = 0,
    v = 0
  while (u === 0) u = r()
  while (v === 0) v = r()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

type Pt = [number, number]
const LAND: Pt[] = [
  [-7.72, 33.5],
  [-7.7, 33.56],
  [-7.68, 33.58],
  [-7.66, 33.59],
  [-7.63, 33.6],
  [-7.59, 33.605],
  [-7.55, 33.61],
  [-7.51, 33.62],
  [-7.47, 33.64],
  [-7.44, 33.66],
  [-7.41, 33.68],
  [-7.38, 33.7],
  [-7.35, 33.72],
  [-7.33, 33.73],
  [-7.33, 33.5],
  [-7.72, 33.5],
]
function pointInPoly([x, y]: Pt, poly: Pt[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}
function onLand(p: Pt) {
  return pointInPoly(p, LAND)
}

/** Deterministic inland fallback for drivers seeded in the sea. */
function landPointFor(driverId: number): Pt {
  const r = mulberry32(1337 + driverId)
  for (let i = 0; i < 500; i++) {
    const lon = -7.72 + r() * 0.39
    const lat = 33.5 + r() * 0.23
    if (onLand([lon, lat])) return [lon, lat]
  }
  return [-7.613, 33.601]
}

function planTarget(d: DriverState) {
  const r = d.rand
  for (let i = 0; i < 24; i++) {
    const distanceKm = 0.3 + r() * 0.9
    const bearing = r() * Math.PI * 2
    const lat = d.lat + (distanceKm / 110.574) * Math.cos(bearing)
    const lon =
      d.lon +
      (distanceKm / (111.32 * Math.cos((d.lat * Math.PI) / 180))) *
        Math.sin(bearing)
    if (onLand([lon, lat])) {
      d.targetLat = lat
      d.targetLon = lon
      return
    }
  }
  d.targetLat = d.lat
  d.targetLon = d.lon
}

function bearingTo(d: DriverState, lat: number, lon: number) {
  const dLat = lat - d.lat
  const dLon = (lon - d.lon) * Math.cos((d.lat * Math.PI) / 180)
  return (Math.atan2(dLon, dLat) * 180) / Math.PI
}

function uuidFrom(parts: string[]) {
  const hex = createHash("sha1")
    .update(parts.join(":"))
    .digest("hex")
    .slice(0, 32)
    .split("")
  hex[12] = "5"
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)
  const h = hex.join("")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

async function loadDrivers(): Promise<DriverState[]> {
  const { rows } = await pool.query<{
    driver_id: number
    lat: number
    lon: number
    status: string
  }>(`
    SELECT id AS driver_id, ST_Y(current_location) AS lat, ST_X(current_location) AS lon, status::text AS status
    FROM drivers ORDER BY id ASC
  `)
  return rows.map((r, i) => {
    const rand = mulberry32(1337 + r.driver_id)
    let lat = Number(r.lat)
    let lon = Number(r.lon)
    if (!onLand([lon, lat])) {
      ;[lon, lat] = landPointFor(r.driver_id)
    }
    const driver: DriverState = {
      driverId: r.driver_id,
      lat,
      lon,
      speedKmh: 15 + (i % 35),
      heading: (i * 37) % 360,
      status: r.status || "AVAILABLE",
      rand,
      targetLat: lat,
      targetLon: lon,
      task: null,
    }
    planTarget(driver)
    return driver
  })
}

async function loadOrders(): Promise<OrderRow[]> {
  const { rows } = await pool.query<{
    id: number
    customer_id: number
    warehouse_id: number
    created_at: Date
    pickup_lat: number
    pickup_lon: number
    dropoff_lat: number
    dropoff_lon: number
  }>(`
    SELECT o.id, o.customer_id, o.warehouse_id, o.created_at,
           ST_Y(w.location) AS pickup_lat, ST_X(w.location) AS pickup_lon,
           ST_Y(COALESCE(o.dropoff_point, c.address_point)) AS dropoff_lat,
           ST_X(COALESCE(o.dropoff_point, c.address_point)) AS dropoff_lon
    FROM orders o
    JOIN warehouses w ON w.id = o.warehouse_id
    JOIN customers c ON c.id = o.customer_id
    WHERE w.location IS NOT NULL AND COALESCE(o.dropoff_point, c.address_point) IS NOT NULL
    ORDER BY o.created_at ASC, o.id ASC LIMIT 5000
  `)
  return rows.map((r) => ({
    event_id: uuidFrom(["order", String(r.id), r.created_at.toISOString()]),
    order_id: r.id,
    type: "CREATED",
    customer_id: r.customer_id,
    warehouse_id: r.warehouse_id,
    pickup_lat: Number(r.pickup_lat),
    pickup_lon: Number(r.pickup_lon),
    dropoff_lat: Number(r.dropoff_lat),
    dropoff_lon: Number(r.dropoff_lon),
    ts: r.created_at.toISOString(),
  }))
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}
async function publishBatch(
  topic: string,
  messages: { key: string; value: string }[]
) {
  if (messages.length) await producer.send({ topic, messages })
}

function stepDriver(d: DriverState) {
  const r = d.rand
  if (d.status === "OFFLINE") {
    if (r() < 0.01) d.status = "AVAILABLE"
    return
  }
  const targetSpeed = d.status === "BUSY" ? 28 : 22
  d.speedKmh = Math.max(
    5,
    Math.min(60, d.speedKmh + (targetSpeed - d.speedKmh) * 0.1 + randn(r) * 2)
  )

  const desired = bearingTo(d, d.targetLat, d.targetLon)
  let delta = ((desired - d.heading + 540) % 360) - 180
  delta = Math.max(-MAX_TURN_DEG, Math.min(MAX_TURN_DEG, delta))
  d.heading = (d.heading + delta + 360) % 360

  const distKm = d.speedKmh * (SIM_DT_S / 3600)
  const rad = (d.heading * Math.PI) / 180
  const nextLat = d.lat + (distKm / 110.574) * Math.cos(rad)
  const nextLon =
    d.lon +
    (distKm / (111.32 * Math.cos((d.lat * Math.PI) / 180))) * Math.sin(rad)

  if (onLand([nextLon, nextLat])) {
    d.lat = nextLat
    d.lon = nextLon
  } else {
    // bounce off water/edge; a tasked driver keeps its delivery target
    d.heading = (d.heading + 180) % 360
    if (!d.task) planTarget(d)
  }

  const remainingKm = Math.hypot(
    (d.targetLat - d.lat) * 110.574,
    (d.targetLon - d.lon) * 111.32 * Math.cos((d.lat * Math.PI) / 180)
  )
  if (remainingKm < 0.1 && !d.task) planTarget(d)

  // occasional status flip for realism (never while carrying an order)
  if (!d.task && r() < 0.002)
    d.status = d.status === "AVAILABLE" ? "BUSY" : "AVAILABLE"
}

type ManagedOrderRow = {
  order_id: number
  driver_id: number
  status: string
  pickup_lat: number
  pickup_lon: number
  dropoff_lat: number
  dropoff_lon: number
}

function distanceKmTo(d: DriverState, lat: number, lon: number) {
  return Math.hypot(
    (lat - d.lat) * 110.574,
    (lon - d.lon) * 111.32 * Math.cos((d.lat * Math.PI) / 180)
  )
}

function attachTask(
  d: DriverState,
  row: {
    order_id: number
    status: string
    pickup_lat: number
    pickup_lon: number
    dropoff_lat: number
    dropoff_lon: number
  }
) {
  const phase: TaskPhase =
    row.status === "PICKED_UP"
      ? "AT_PICKUP"
      : row.status === "ASSIGNED"
        ? "TO_PICKUP"
        : "TO_DROPOFF"
  d.task = {
    orderId: Number(row.order_id),
    phase,
    phaseTick: tick,
    pickupLat: Number(row.pickup_lat),
    pickupLon: Number(row.pickup_lon),
    dropoffLat: Number(row.dropoff_lat),
    dropoffLon: Number(row.dropoff_lon),
  }
  d.status = "BUSY"
  if (phase === "TO_PICKUP") {
    d.targetLat = d.task.pickupLat
    d.targetLon = d.task.pickupLon
  } else {
    d.targetLat = d.task.dropoffLat
    d.targetLon = d.task.dropoffLon
  }
}

/** Reconcile in-memory driver tasks with orders assigned in the database. */
async function syncTasks(drivers: DriverState[]) {
  const { rows } = await pool.query<ManagedOrderRow>(`
    SELECT o.id AS order_id, o.driver_id, o.status::text AS status,
           ST_Y(w.location) AS pickup_lat, ST_X(w.location) AS pickup_lon,
           ST_Y(COALESCE(o.dropoff_point, c.address_point)) AS dropoff_lat,
           ST_X(COALESCE(o.dropoff_point, c.address_point)) AS dropoff_lon
    FROM orders o
    JOIN warehouses w ON w.id = o.warehouse_id
    JOIN customers c ON c.id = o.customer_id
    WHERE o.driver_id IS NOT NULL
      AND o.assigned_at IS NOT NULL
      AND o.status IN ('ASSIGNED'::"OrderStatus", 'PICKED_UP'::"OrderStatus", 'IN_TRANSIT'::"OrderStatus")
      AND COALESCE(o.dropoff_point, c.address_point) IS NOT NULL
  `)
  const byId = new Map(drivers.map((d) => [d.driverId, d]))
  const activeIds = new Set<number>()
  for (const row of rows) {
    activeIds.add(Number(row.order_id))
    const d = byId.get(Number(row.driver_id))
    if (!d) continue
    if (d.task?.orderId === Number(row.order_id)) continue
    if (d.task) continue
    attachTask(d, row)
  }
  for (const d of drivers) {
    if (d.task && !activeIds.has(d.task.orderId)) {
      d.task = null
      if (d.status === "BUSY") d.status = "AVAILABLE"
      planTarget(d)
    }
  }
  activeTaskCount = drivers.filter((d) => d.task).length
}

/** Atomically claim an order for a driver (one active order per driver). */
async function claimOrder(orderId: number, driverId: number): Promise<boolean> {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const drv = await client.query(
      "SELECT id FROM drivers WHERE id = $1 FOR UPDATE",
      [driverId]
    )
    if (!drv.rows.length) {
      await client.query("ROLLBACK")
      return false
    }
    const active = await client.query(
      `SELECT 1 FROM orders
       WHERE driver_id = $1
         AND status IN ('ASSIGNED'::"OrderStatus", 'PICKED_UP'::"OrderStatus", 'IN_TRANSIT'::"OrderStatus")
       LIMIT 1`,
      [driverId]
    )
    if (active.rows.length) {
      await client.query("ROLLBACK")
      return false
    }
    const upd = await client.query(
      `UPDATE orders
       SET status = 'ASSIGNED'::"OrderStatus", driver_id = $1, assigned_at = now()
       WHERE id = $2 AND status = 'PENDING'::"OrderStatus" AND driver_id IS NULL
       RETURNING id`,
      [driverId, orderId]
    )
    if (!upd.rows.length) {
      await client.query("ROLLBACK")
      return false
    }
    await client.query(
      `UPDATE drivers SET status = 'BUSY'::"DriverStatus", updated_at = now() WHERE id = $1`,
      [driverId]
    )
    await client.query("COMMIT")
    return true
  } catch (err) {
    try {
      await client.query("ROLLBACK")
    } catch {}
    console.error("claimOrder error", err)
    return false
  } finally {
    client.release()
  }
}

/**
 * Auto-assign fresh pending orders to the best eligible driver from the
 * latest Sedona dispatch_assignments batch.
 */
async function autoAssignPending(drivers: DriverState[]) {
  if (!AUTO_ASSIGN) return
  const { rows } = await pool.query<ManagedOrderRow & { rank: number }>(`
    WITH recent AS (
      SELECT DISTINCT ON (da.order_id) da.order_id, da.recorded_at AS batch_at
      FROM dispatch_assignments da
      WHERE da.recorded_at > now() - interval '30 minutes'
      ORDER BY da.order_id, da.recorded_at DESC
    )
    SELECT o.id AS order_id, da.driver_id, da.rank,
           o.status::text AS status,
           ST_Y(w.location) AS pickup_lat, ST_X(w.location) AS pickup_lon,
           ST_Y(COALESCE(o.dropoff_point, c.address_point)) AS dropoff_lat,
           ST_X(COALESCE(o.dropoff_point, c.address_point)) AS dropoff_lon
    FROM recent r
    JOIN orders o ON o.id = r.order_id
    JOIN dispatch_assignments da
      ON da.order_id = r.order_id AND da.recorded_at = r.batch_at
    JOIN warehouses w ON w.id = o.warehouse_id
    JOIN customers c ON c.id = o.customer_id
    JOIN driver_positions_latest l
      ON l.driver_id = da.driver_id AND l.status = 'AVAILABLE'
    WHERE o.status = 'PENDING'::"OrderStatus"
      AND o.driver_id IS NULL
      AND o.assigned_at IS NULL
      AND o.created_at >= now() - interval '30 minutes'
      AND COALESCE(o.dropoff_point, c.address_point) IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM orders a
        WHERE a.driver_id = da.driver_id
          AND a.status IN ('ASSIGNED'::"OrderStatus", 'PICKED_UP'::"OrderStatus", 'IN_TRANSIT'::"OrderStatus")
      )
    ORDER BY da.rank ASC, r.batch_at DESC
    LIMIT 30
  `)
  const byId = new Map(drivers.map((d) => [d.driverId, d]))
  const attempted = new Set<number>()
  let claims = 0
  for (const row of rows) {
    if (claims >= 3) break
    const orderId = Number(row.order_id)
    if (attempted.has(orderId)) continue
    attempted.add(orderId)
    const d = byId.get(Number(row.driver_id))
    if (!d || d.task || d.status !== "AVAILABLE") continue
    if (await claimOrder(orderId, d.driverId)) {
      attachTask(d, { ...row, status: "ASSIGNED" })
      claims += 1
    }
  }
  activeTaskCount = drivers.filter((d) => d.task).length
}

/** After a short dwell at the warehouse, mark the order in transit. */
async function advancePickedUp(d: DriverState) {
  if (!d.task || d.task.phase !== "AT_PICKUP") return
  if (tick - d.task.phaseTick < 3) return
  await pool.query(
    `UPDATE orders SET status = 'IN_TRANSIT'::"OrderStatus"
     WHERE id = $1 AND status = 'PICKED_UP'::"OrderStatus"`,
    [d.task.orderId]
  )
  d.task.phase = "TO_DROPOFF"
  d.task.phaseTick = tick
  d.targetLat = d.task.dropoffLat
  d.targetLon = d.task.dropoffLon
}

async function handleArrivals(drivers: DriverState[]) {
  for (const d of drivers) {
    if (!d.task || d.task.phase === "AT_PICKUP") continue
    const targetLat =
      d.task.phase === "TO_PICKUP" ? d.task.pickupLat : d.task.dropoffLat
    const targetLon =
      d.task.phase === "TO_PICKUP" ? d.task.pickupLon : d.task.dropoffLon
    if (distanceKmTo(d, targetLat, targetLon) >= 0.08) continue

    if (d.task.phase === "TO_PICKUP") {
      await pool.query(
        `UPDATE orders SET status = 'PICKED_UP'::"OrderStatus"
         WHERE id = $1 AND status = 'ASSIGNED'::"OrderStatus"`,
        [d.task.orderId]
      )
      d.task.phase = "AT_PICKUP"
      d.task.phaseTick = tick
    } else {
      const orderId = d.task.orderId
      await pool.query(
        `UPDATE orders
         SET status = 'DELIVERED'::"OrderStatus", delivered_at = now()
         WHERE id = $1
           AND status IN ('PICKED_UP'::"OrderStatus", 'IN_TRANSIT'::"OrderStatus")`,
        [orderId]
      )
      await pool.query(
        `UPDATE drivers SET status = 'AVAILABLE'::"DriverStatus", updated_at = now()
         WHERE id = $1`,
        [d.driverId]
      )
      d.task = null
      d.status = "AVAILABLE"
      planTarget(d)
    }
  }
  activeTaskCount = drivers.filter((d) => d.task).length
}

async function runSimulation() {
  let drivers: DriverState[] | null = null
  while (true) {
    if (!running) {
      await sleep(500)
      continue
    }
    stopRequested = false
    lastError = null
    try {
      if (!drivers) drivers = await loadDrivers()
      const orders = await loadOrders()
      let oi = 0
      let orderBudget = 0
      // steady order replay for dispatch demo
      while (running && !stopRequested) {
        tick++
        await syncTasks(drivers)
        await autoAssignPending(drivers)
        for (const d of drivers) await advancePickedUp(d)
        const ts = new Date().toISOString()
        const batch: { key: string; value: string }[] = []
        for (const d of drivers) {
          stepDriver(d)
          batch.push({
            key: String(d.driverId),
            value: JSON.stringify({
              event_id: uuidFrom([
                "drv",
                RUN_ID,
                String(d.driverId),
                String(tick),
              ]),
              driver_id: d.driverId,
              lat: +d.lat.toFixed(6),
              lon: +d.lon.toFixed(6),
              speed_kmh: +d.speedKmh.toFixed(2),
              heading: +d.heading.toFixed(1),
              status: d.status,
              ts,
            }),
          })
        }
        await handleArrivals(drivers)
        for (let i = 0; i < batch.length; i += 200)
          await publishBatch("driver.positions", batch.slice(i, i + 200))
        sentPositions += batch.length

        // emit orders at a steady ORDERS_PER_SEC rate instead of bursts
        orderBudget += ORDERS_PER_SEC * (TICK_MS / 1000)
        if (orders.length > 0 && orderBudget >= 1) {
          const oBatch: { key: string; value: string }[] = []
          let wrapped = false
          while (orderBudget >= 1) {
            orderBudget -= 1
            const o = orders[oi]
            oBatch.push({
              key: String(o.order_id),
              value: JSON.stringify({
                ...o,
                ts,
                event_id: uuidFrom([
                  "ord",
                  String(o.order_id),
                  String(tick),
                  String(loopCount),
                ]),
              }),
            })
            oi += 1
            if (oi >= orders.length) {
              oi = 0
              loopCount += 1
              wrapped = true
              if (!LOOP) break
            }
          }
          await publishBatch("order.events", oBatch)
          sentOrders += oBatch.length
          if (wrapped && !LOOP) {
            running = false
            break
          }
        }

        await sleep(TICK_MS)
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      console.error("producer error", err)
      await sleep(2000)
    }
  }
}

type PublishedOrderEvent = {
  event_id: string
  order_id: number
  type: string
  customer_id: number
  warehouse_id: number
  pickup_lat: number
  pickup_lon: number
  dropoff_lat: number
  dropoff_lon: number
  ts: string
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = ""
    req.on("data", (chunk) => {
      body += chunk
      if (body.length > 1_000_000) {
        reject(new Error("payload too large"))
        req.destroy()
      }
    })
    req.on("end", () => resolve(body))
    req.on("error", reject)
  })
}

function validOrderEvent(event: PublishedOrderEvent) {
  return (
    typeof event.event_id === "string" &&
    Number.isInteger(event.order_id) &&
    event.type === "CREATED" &&
    Number.isInteger(event.customer_id) &&
    Number.isInteger(event.warehouse_id) &&
    Number.isFinite(event.pickup_lat) &&
    Number.isFinite(event.pickup_lon) &&
    Number.isFinite(event.dropoff_lat) &&
    Number.isFinite(event.dropoff_lon)
  )
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost")
  res.setHeader("Content-Type", "application/json")
  if (req.method === "GET" && url.pathname === "/status") {
    res.end(
      JSON.stringify({
        running,
        sentPositions,
        sentOrders,
        lastError,
        loopCount,
        speedFactor: SPEED_FACTOR,
        simDtS: SIM_DT_S,
        ordersPerSec: ORDERS_PER_SEC,
        runId: RUN_ID,
        autoAssign: AUTO_ASSIGN,
        activeTasks: activeTaskCount,
        loop: LOOP,
        tickMs: TICK_MS,
      })
    )
    return
  }
  if (req.method === "POST" && url.pathname === "/start") {
    running = true
    stopRequested = false
    res.end(JSON.stringify({ ok: true, running }))
    return
  }
  if (req.method === "POST" && url.pathname === "/stop") {
    running = false
    stopRequested = true
    res.end(JSON.stringify({ ok: true, running }))
    return
  }
  if (req.method === "POST" && url.pathname === "/publish-order") {
    try {
      const event = JSON.parse(await readBody(req)) as PublishedOrderEvent
      if (!validOrderEvent(event)) {
        res.statusCode = 400
        res.end(JSON.stringify({ error: "invalid order event" }))
        return
      }
      await producer.send({
        topic: "order.events",
        messages: [
          { key: String(event.order_id), value: JSON.stringify(event) },
        ],
      })
      res.end(JSON.stringify({ ok: true, eventId: event.event_id }))
    } catch (error) {
      res.statusCode = 400
      res.end(
        JSON.stringify({
          error: error instanceof Error ? error.message : "invalid request",
        })
      )
    }
    return
  }
  res.statusCode = 404
  res.end(JSON.stringify({ error: "not found" }))
})

await producer.connect()
server.listen(PORT, () => console.log(`producer control on :${PORT}`))
runSimulation().catch((e) => {
  console.error(e)
  process.exit(1)
})
