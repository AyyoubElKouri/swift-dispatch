import http from "node:http"
import { createHash } from "node:crypto"
import { Kafka, logLevel } from "kafkajs"
import pg from "pg"

const { Pool } = pg

const DATABASE_URL = process.env.DATABASE_URL
const KAFKA_BROKERS = (process.env.KAFKA_BROKERS ?? "kafka:9092").split(",")
const PORT = Number(process.env.PRODUCER_PORT ?? 8090)
const SPEED_FACTOR = Math.max(1, Number(process.env.SPEED_FACTOR ?? 10))
const LOOP = (process.env.LOOP ?? "true") === "true"
const AUTO_START = (process.env.AUTO_START ?? "false") === "true"
const TICK_MS = Math.max(500, Math.floor(3000 / SPEED_FACTOR))

if (!DATABASE_URL) throw new Error("DATABASE_URL is required")

const pool = new Pool({ connectionString: DATABASE_URL, max: 2 })
const kafka = new Kafka({ clientId: "geofleet-producer", brokers: KAFKA_BROKERS, logLevel: logLevel.NOTHING })
const producer = kafka.producer()

type DriverState = { driverId: number; lat: number; lon: number; speedKmh: number; heading: number; status: string }
type OrderRow = { event_id: string; order_id: number; type: string; customer_id: number; pickup_lat: number; pickup_lon: number; ts: string }

let running = AUTO_START
let stopRequested = false
let sentPositions = 0
let sentOrders = 0
let lastError: string | null = null
let loopCount = 0
let tick = 0

function mulberry32(seed: number) {
  let t = seed >>> 0
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296 }
}
const rand = mulberry32(1337)
function randn() { let u=0,v=0; while(u===0)u=rand(); while(v===0)v=rand(); return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v) }

type Pt=[number,number]
const LAND: Pt[] = [
  [-7.72,33.56],[-7.70,33.57],[-7.67,33.585],[-7.64,33.595],[-7.61,33.602],[-7.58,33.608],[-7.55,33.612],[-7.52,33.618],
  [-7.49,33.625],[-7.46,33.635],[-7.43,33.655],[-7.40,33.675],[-7.37,33.695],[-7.35,33.71],[-7.35,33.72],[-7.38,33.72],
  [-7.45,33.71],[-7.52,33.69],[-7.58,33.67],[-7.63,33.65],[-7.67,33.63],[-7.70,33.61],[-7.72,33.59],[-7.72,33.56],
]
function pointInPoly([x,y]:Pt, poly:Pt[]){ let inside=false; for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [xi,yi]=poly[i];const [xj,yj]=poly[j]; const intersect=yi>y!==yj>y && x<((xj-xi)*(y-yi))/((yj-yi)||1e-12)+xi; if(intersect) inside=!inside;} return inside }
function onLand(p:Pt){ return pointInPoly(p,LAND) }

function uuidFrom(parts: string[]) {
  const hex = createHash("sha1").update(parts.join(":")).digest("hex").slice(0, 32).split("")
  hex[12] = "5"; hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)
  const h = hex.join("")
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`
}

async function loadDrivers(): Promise<DriverState[]> {
  const { rows } = await pool.query<{ driver_id:number; lat:number; lon:number; status:string }>(`
    SELECT id AS driver_id, ST_Y(current_location) AS lat, ST_X(current_location) AS lon, status::text AS status
    FROM drivers ORDER BY id ASC
  `)
  return rows.map((r, i) => ({
    driverId: r.driver_id, lat: Number(r.lat), lon: Number(r.lon),
    speedKmh: 15 + (i % 35), heading: (i * 37) % 360, status: r.status || "AVAILABLE",
  }))
}

async function loadOrders(): Promise<OrderRow[]> {
  const { rows } = await pool.query<{ id:number; customer_id:number; created_at:Date; lat:number; lon:number }>(`
    SELECT o.id, o.customer_id, o.created_at, ST_Y(c.address_point) AS lat, ST_X(c.address_point) AS lon
    FROM orders o JOIN customers c ON c.id=o.customer_id
    WHERE c.address_point IS NOT NULL
    ORDER BY o.created_at ASC, o.id ASC LIMIT 5000
  `)
  return rows.map((r) => ({
    event_id: uuidFrom(["order", String(r.id), r.created_at.toISOString()]),
    order_id: r.id, type: "CREATED", customer_id: r.customer_id,
    pickup_lat: Number(r.lat), pickup_lon: Number(r.lon), ts: r.created_at.toISOString(),
  }))
}

async function sleep(ms:number){ return new Promise((r)=>setTimeout(r,ms)) }
async function publishBatch(topic:string, messages:{key:string;value:string}[]) { if(messages.length) await producer.send({topic,messages}) }

function stepDriver(d: DriverState) {
  if (d.status === "OFFLINE") { if (rand() < 0.01) d.status = "AVAILABLE"; return }
  // random walk: small heading drift, speed variation
  d.heading = (d.heading + randn() * 18 + 360) % 360
  const targetSpeed = d.status === "BUSY" ? 28 : 22
  d.speedKmh = Math.max(5, Math.min(60, d.speedKmh + (targetSpeed - d.speedKmh) * 0.1 + randn() * 2))
  const dtHours = (TICK_MS / 1000) / 3600
  const distKm = d.speedKmh * dtHours
  const dLat = (distKm / 110.574) * Math.cos((d.heading * Math.PI) / 180)
  const dLon = (distKm / (111.320 * Math.cos((d.lat * Math.PI) / 180))) * Math.sin((d.heading * Math.PI) / 180)
  const next: Pt = [d.lon + dLon, d.lat + dLat]
  if (onLand(next)) { d.lon = next[0]; d.lat = next[1] }
  else { d.heading = (d.heading + 120 + rand() * 120) % 360 } // bounce off water/edge
  // occasional status flip for realism, deterministic
  if (rand() < 0.002) d.status = d.status === "AVAILABLE" ? "BUSY" : "AVAILABLE"
}

async function runSimulation() {
  while (true) {
    if (!running) { await sleep(500); continue }
    stopRequested = false; lastError = null
    try {
      const [drivers, orders] = await Promise.all([loadDrivers(), loadOrders()])
      let oi = 0
      // initial order burst for dispatch demo
      while (running && !stopRequested) {
        tick++
        const ts = new Date().toISOString()
        const batch: {key:string;value:string}[] = []
        for (const d of drivers) {
          stepDriver(d)
          batch.push({ key: String(d.driverId), value: JSON.stringify({
            event_id: uuidFrom(["drv", String(d.driverId), String(tick), String(loopCount)]),
            driver_id: d.driverId, lat: +d.lat.toFixed(6), lon: +d.lon.toFixed(6),
            speed_kmh: +d.speedKmh.toFixed(2), heading: +d.heading.toFixed(1), status: d.status, ts,
          })})
        }
        for (let i = 0; i < batch.length; i += 200) await publishBatch("driver.positions", batch.slice(i, i + 200))
        sentPositions += batch.length

        // emit some orders periodically
        if (oi < orders.length && tick % Math.max(1, Math.floor(10 / SPEED_FACTOR)) === 0) {
          const oBatch: {key:string;value:string}[] = []
          for (let k=0; k<20 && oi < orders.length; k++, oi++) {
            const o = orders[oi]
            oBatch.push({ key: String(o.order_id), value: JSON.stringify({ ...o, ts, event_id: uuidFrom(["ord", String(o.order_id), String(tick), String(loopCount)]) }) })
          }
          await publishBatch("order.events", oBatch)
          sentOrders += oBatch.length
        }

        if (oi >= orders.length) { loopCount++; oi = 0; if (!LOOP) { running = false; break } }
        await sleep(TICK_MS)
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      console.error("producer error", err)
      await sleep(2000)
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost")
  res.setHeader("Content-Type", "application/json")
  if (req.method === "GET" && url.pathname === "/status") {
    res.end(JSON.stringify({ running, sentPositions, sentOrders, lastError, loopCount, speedFactor: SPEED_FACTOR, loop: LOOP, tickMs: TICK_MS }))
    return
  }
  if (req.method === "POST" && url.pathname === "/start") { running = true; stopRequested = false; res.end(JSON.stringify({ ok:true, running })); return }
  if (req.method === "POST" && url.pathname === "/stop") { running = false; stopRequested = true; res.end(JSON.stringify({ ok:true, running })); return }
  res.statusCode = 404; res.end(JSON.stringify({ error: "not found" }))
})

await producer.connect()
server.listen(PORT, () => console.log(`producer control on :${PORT}`))
runSimulation().catch((e) => { console.error(e); process.exit(1) })
