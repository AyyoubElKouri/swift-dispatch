import "dotenv/config"
import { Pool } from "pg"

const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error("DATABASE_URL is not set")

const pool = new Pool({ connectionString, max: 2 })
const cityId = 900001
const zoneStart = 910001
const restrictionStart = 920001
const warehouseStart = 930001
const customerStart = 940001
const driverStart = 960001
const orderStart = 970001
const gpsStart = 980000000

// Deterministic PRNG (mulberry32)
function mulberry32(seed: number) {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), t | 1)
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(42)
function randn() { // Box-Muller
  let u = 0, v = 0
  while (u === 0) u = rand()
  while (v === 0) v = rand()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)) }

type Pt = [number, number] // [lon, lat]

// Simplified land polygon for Casablanca-Mohammedia corridor (excludes sea).
// Coarse coastline approximation; good enough to keep points off water.
const LAND: Pt[] = [
  [-7.72, 33.56], [-7.70, 33.57], [-7.67, 33.585], [-7.64, 33.595],
  [-7.61, 33.602], [-7.58, 33.608], [-7.55, 33.612], [-7.52, 33.618],
  [-7.49, 33.625], [-7.46, 33.635], [-7.43, 33.655], [-7.40, 33.675],
  [-7.37, 33.695], [-7.35, 33.71], [-7.35, 33.72], [-7.38, 33.72],
  [-7.45, 33.71], [-7.52, 33.69], [-7.58, 33.67], [-7.63, 33.65],
  [-7.67, 33.63], [-7.70, 33.61], [-7.72, 33.59], [-7.72, 33.56],
]

function pointInPoly([x, y]: Pt, poly: Pt[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j]
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function onLand(p: Pt) { return pointInPoly(p, LAND) }

const clusters: Array<{ name: string; lon: number; lat: number; sigmaLon: number; sigmaLat: number; weight: number }> = [
  { name: "Casa Centre", lon: -7.618, lat: 33.595, sigmaLon: 0.018, sigmaLat: 0.012, weight: 0.32 },
  { name: "Maarif", lon: -7.642, lat: 33.586, sigmaLon: 0.014, sigmaLat: 0.010, weight: 0.18 },
  { name: "Ain Sebaa", lon: -7.541, lat: 33.608, sigmaLon: 0.016, sigmaLat: 0.010, weight: 0.16 },
  { name: "Sidi Bernoussi", lon: -7.505, lat: 33.615, sigmaLon: 0.015, sigmaLat: 0.009, weight: 0.10 },
  { name: "Mohammedia", lon: -7.383, lat: 33.686, sigmaLon: 0.014, sigmaLat: 0.010, weight: 0.14 },
  { name: "Port/Aero", lon: -7.60, lat: 33.605, sigmaLon: 0.020, sigmaLat: 0.008, weight: 0.10 },
]
const cumWeights: number[] = []
{ let s = 0; for (const c of clusters) { s += c.weight; cumWeights.push(s) } }

function pickCluster() {
  const r = rand()
  const i = cumWeights.findIndex((w) => r <= w)
  return clusters[Math.max(0, i)]
}

function sampleLandPoint(sigmaScale = 1): Pt {
  for (let attempt = 0; attempt < 200; attempt++) {
    const c = pickCluster()
    const lon = c.lon + randn() * c.sigmaLon * sigmaScale
    const lat = c.lat + randn() * c.sigmaLat * sigmaScale
    const p: Pt = [clamp(lon, -7.72, -7.35), clamp(lat, 33.56, 33.72)]
    if (onLand(p)) return p
  }
  return [-7.60, 33.60]
}

const zones = [
  { name: "Maarif", fee: 15, poly: [[-7.67,33.575],[-7.63,33.572],[-7.615,33.585],[-7.625,33.598],[-7.655,33.602],[-7.675,33.592],[-7.67,33.575]] as Pt[] },
  { name: "Sidi Belyout / Centre", fee: 18, poly: [[-7.63,33.585],[-7.59,33.59],[-7.585,33.603],[-7.605,33.612],[-7.625,33.605],[-7.63,33.585]] as Pt[] },
  { name: "Ain Sebaa", fee: 22, poly: [[-7.565,33.595],[-7.52,33.602],[-7.515,33.618],[-7.535,33.628],[-7.565,33.622],[-7.575,33.608],[-7.565,33.595]] as Pt[] },
  { name: "Sidi Bernoussi", fee: 25, poly: [[-7.52,33.602],[-7.475,33.612],[-7.465,33.628],[-7.485,33.638],[-7.515,33.632],[-7.52,33.602]] as Pt[] },
  { name: "Mohammedia", fee: 30, poly: [[-7.41,33.665],[-7.365,33.675],[-7.355,33.695],[-7.375,33.71],[-7.405,33.705],[-7.42,33.685],[-7.41,33.665]] as Pt[] },
]

const restrictions = [
  { reason: "Boulevard Zerktouni roadworks", lon: -7.62, lat: 33.593, dLon: 0.006, dLat: 0.0035 },
  { reason: "Habous pedestrian zone", lon: -7.605, lat: 33.583, dLon: 0.004, dLat: 0.003 },
  { reason: "Ain Sebaa water main works", lon: -7.535, lat: 33.612, dLon: 0.005, dLat: 0.0035 },
  { reason: "Mohammedia market access", lon: -7.385, lat: 33.69, dLon: 0.0045, dLat: 0.003 },
]

const warehouses = [
  { name: "Casa Port Hub", lon: -7.613, lat: 33.601, capacity: 800 },
  { name: "Maarif Fulfillment", lon: -7.647, lat: 33.588, capacity: 600 },
  { name: "Ain Sebaa Depot", lon: -7.544, lat: 33.613, capacity: 500 },
  { name: "Mohammedia Hub", lon: -7.389, lat: 33.692, capacity: 450 },
]

const firstNames = ["Nour","Youssef","Salma","Hamza","Aya","Mehdi","Imane","Omar","Sara","Amine","Lina","Rachid","Meryem","Karim","Hiba","Anas"]
const lastNames = ["Sabri","El Amrani","Bennani","Tazi","Alaoui","Idrissi","Fassi","Berrada","Lahlou","Chraibi","Mansouri","Ziani","El Khatib","Naciri"]
const streets = ["Boulevard Zerktouni","Rue Al Massira","Avenue Hassan II","Rue Ibn Sina","Boulevard Moulay Youssef","Rue de la Resistance","Avenue des FAR"]

function pointWkt(lon: number, lat: number) { return `POINT(${lon} ${lat})` }
function polyWkt(coords: Pt[]) {
  const ring = coords.map(([lon, lat]) => `${lon} ${lat}`).join(",")
  return `POLYGON((${ring}))`
}
function rectPoly(lon: number, lat: number, dLon: number, dLat: number): Pt[] {
  return [[lon-dLon,lat-dLat],[lon+dLon,lat-dLat],[lon+dLon,lat+dLat],[lon-dLon,lat+dLat],[lon-dLon,lat-dLat]]
}

async function main() {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")

    await client.query(
      `INSERT INTO cities (id, name, country_code, boundary)
       VALUES ($1, 'Casablanca-Mohammedia Corridor', 'MA', ST_GeomFromText($2, 4326))
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, country_code=EXCLUDED.country_code, boundary=EXCLUDED.boundary`,
      [cityId, polyWkt(LAND)]
    )

    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i]
      await client.query(
        `INSERT INTO delivery_zones (id, city_id, name, base_fee, geom)
         VALUES ($1,$2,$3,$4,ST_GeomFromText($5,4326))
         ON CONFLICT (id) DO UPDATE SET city_id=EXCLUDED.city_id, name=EXCLUDED.name, base_fee=EXCLUDED.base_fee, geom=EXCLUDED.geom`,
        [zoneStart + i, cityId, zone.name, zone.fee, polyWkt(zone.poly)]
      )
    }

    for (let i = 0; i < restrictions.length; i++) {
      const area = restrictions[i]
      const poly = rectPoly(area.lon, area.lat, area.dLon, area.dLat)
      await client.query(
        `INSERT INTO restricted_areas (id, city_id, reason, is_active, valid_until, geom)
         VALUES ($1,$2,$3,TRUE, now()+interval '30 days', ST_GeomFromText($4,4326))
         ON CONFLICT (id) DO UPDATE SET city_id=EXCLUDED.city_id, reason=EXCLUDED.reason, is_active=EXCLUDED.is_active, valid_until=EXCLUDED.valid_until, geom=EXCLUDED.geom`,
        [restrictionStart + i, cityId, area.reason, polyWkt(poly)]
      )
    }

    for (let i = 0; i < warehouses.length; i++) {
      const w = warehouses[i]
      await client.query(
        `INSERT INTO warehouses (id, city_id, name, capacity, location)
         VALUES ($1,$2,$3,$4,ST_GeomFromText($5,4326))
         ON CONFLICT (id) DO UPDATE SET city_id=EXCLUDED.city_id, name=EXCLUDED.name, capacity=EXCLUDED.capacity, location=EXCLUDED.location`,
        [warehouseStart + i, cityId, w.name, w.capacity, pointWkt(w.lon, w.lat)]
      )
    }

    // Customers: clustered on land
    for (let offset = 0; offset < 15000; offset += 1000) {
      const ids:number[]=[]; const fullNames:string[]=[]; const phones:string[]=[]; const addresses:string[]=[]; const lons:number[]=[]; const lats:number[]=[]
      for (let j = offset; j < Math.min(offset + 1000, 15000); j++) {
        const zone = zones[j % zones.length]
        const [lon, lat] = sampleLandPoint(1.1)
        ids.push(customerStart + j)
        fullNames.push(`${firstNames[j % firstNames.length]} ${lastNames[(j * 7) % lastNames.length]}`)
        phones.push(`+2126${String(50000000 + j).slice(-8)}`)
        addresses.push(`${streets[j % streets.length]}, ${zone.name}, Casablanca`)
        lons.push(lon); lats.push(lat)
      }
      await client.query(
        `INSERT INTO customers (id, full_name, phone, street_address, address_point)
         SELECT r.id, r.full_name, r.phone, r.street_address, ST_SetSRID(ST_MakePoint(r.lon,r.lat),4326)
         FROM unnest($1::int[],$2::text[],$3::text[],$4::text[],$5::float8[],$6::float8[])
           AS r(id, full_name, phone, street_address, lon, lat)
         ON CONFLICT (id) DO UPDATE SET full_name=EXCLUDED.full_name, phone=EXCLUDED.phone, street_address=EXCLUDED.street_address, address_point=EXCLUDED.address_point`,
        [ids, fullNames, phones, addresses, lons, lats]
      )
    }

    // Drivers: clustered on land, deterministic
    const driverIds:number[]=[]; const driverNames:string[]=[]; const vehicleTypes:string[]=[]; const statuses:string[]=[]; const driverLons:number[]=[]; const driverLats:number[]=[]
    for (let i = 0; i < 1000; i++) {
      const [lon, lat] = sampleLandPoint(0.95)
      driverIds.push(driverStart + i)
      driverNames.push(`${firstNames[(i * 5) % firstNames.length]} ${lastNames[(i * 3) % lastNames.length]}`)
      vehicleTypes.push(["MOTORCYCLE","VAN","BICYCLE"][i % 3])
      statuses.push(i % 10 < 6 ? "AVAILABLE" : i % 10 < 9 ? "BUSY" : "OFFLINE")
      driverLons.push(lon); driverLats.push(lat)
    }
    await client.query(
      `INSERT INTO drivers (id, full_name, vehicle_type, status, current_location)
       SELECT r.id, r.full_name, r.vehicle_type::"VehicleType", r.status::"DriverStatus", ST_SetSRID(ST_MakePoint(r.lon,r.lat),4326)
       FROM unnest($1::int[],$2::text[],$3::text[],$4::text[],$5::float8[],$6::float8[])
         AS r(id, full_name, vehicle_type, status, lon, lat)
       ON CONFLICT (id) DO UPDATE SET full_name=EXCLUDED.full_name, vehicle_type=EXCLUDED.vehicle_type, status=EXCLUDED.status, current_location=EXCLUDED.current_location, updated_at=now()`,
      [driverIds, driverNames, vehicleTypes, statuses, driverLons, driverLats]
    )

    // Orders
    const orderIds:number[]=[]; const warehouseIds:number[]=[]; const customerIds:number[]=[]; const orderDriverIds:Array<number|null>=[]; const orderStatuses:string[]=[]; const fees:number[]=[]
    for (let i = 0; i < 2500; i++) {
      orderIds.push(orderStart + i)
      warehouseIds.push(warehouseStart + (i % warehouses.length))
      customerIds.push(customerStart + ((i * 37) % 15000))
      orderDriverIds.push(i % 10 === 0 ? null : driverStart + ((i * 13) % 1000))
      orderStatuses.push(i < 40 ? "IN_TRANSIT" : ["PENDING","ASSIGNED","PICKED_UP","IN_TRANSIT","DELIVERED"][i % 5])
      fees.push(zones[i % zones.length].fee)
    }
    await client.query(
      `INSERT INTO orders
         (id, warehouse_id, customer_id, driver_id, status, delivery_fee, delivery_route, created_at, delivered_at)
       SELECT r.id, r.warehouse_id, r.customer_id, r.driver_id,
         r.status::"OrderStatus", r.fee,
         CASE WHEN r.id < $2 + 40 THEN ST_MakeLine(ARRAY[w.location, ST_Centroid(ra.geom), c.address_point])
              ELSE ST_MakeLine(w.location, c.address_point) END,
         now() - (r.id % 60) * interval '1 day',
         CASE WHEN r.status='DELIVERED' THEN now()-interval '1 hour' ELSE NULL END
       FROM unnest($1::int[],$3::int[],$4::int[],$5::int[],$6::text[],$7::numeric[])
         AS r(id, warehouse_id, customer_id, driver_id, status, fee)
       JOIN warehouses w ON w.id=r.warehouse_id
       JOIN customers c ON c.id=r.customer_id
       LEFT JOIN restricted_areas ra ON ra.id = $8 + ((r.id - $2) % 4)
       ON CONFLICT (id) DO UPDATE SET warehouse_id=EXCLUDED.warehouse_id, customer_id=EXCLUDED.customer_id, driver_id=EXCLUDED.driver_id,
         status=EXCLUDED.status, delivery_fee=EXCLUDED.delivery_fee, delivery_route=EXCLUDED.delivery_route, created_at=EXCLUDED.created_at, delivered_at=EXCLUDED.delivered_at`,
      [orderIds, orderStart, warehouseIds, customerIds, orderDriverIds, orderStatuses, fees, restrictionStart]
    )

    // GPS logs: realistic random walks on land (150k rows, 150 per driver)
    const gpsBatch = 5000
    for (let base = 0; base < 150000; base += gpsBatch) {
      const ids: string[]=[]; const dIds:number[]=[]; const oIds:number[]=[]; const speeds:number[]=[]; const lons:number[]=[]; const lats:number[]=[]; const times:string[]=[]
      for (let i = base; i < base + gpsBatch; i++) {
        const driverIdx = i % 1000
        const step = Math.floor(i / 1000)
        // deterministic walk from driver initial position
        const seedStep = driverIdx * 1009 + step * 9176
        const r2 = mulberry32(seedStep)
        const baseLon = driverLons[driverIdx]
        const baseLat = driverLats[driverIdx]
        const angle = r2() * Math.PI * 2
        const dist = (step * 0.00008) * (0.5 + r2())
        let lon = baseLon + Math.cos(angle) * dist + (r2()-0.5)*0.002
        let lat = baseLat + Math.sin(angle) * dist * 0.8 + (r2()-0.5)*0.002
        if (!onLand([lon,lat])) { lon = baseLon; lat = baseLat }
        ids.push(String(gpsStart + i))
        dIds.push(driverStart + driverIdx)
        oIds.push(orderStart + (i % 2500))
        speeds.push(Number((10 + r2() * 55).toFixed(2)))
        lons.push(lon); lats.push(lat)
        times.push(new Date(Date.now() - (150000 - i) * 1000).toISOString())
      }
      await client.query(
        `INSERT INTO driver_gps_logs (id, driver_id, order_id, speed_kmh, recorded_point, recorded_at)
         SELECT r.id::bigint, r.driver_id, r.order_id, r.speed_kmh,
                ST_SetSRID(ST_MakePoint(r.lon,r.lat),4326), r.recorded_at::timestamptz
         FROM unnest($1::text[],$2::int[],$3::int[],$4::float8[],$5::float8[],$6::float8[],$7::text[])
           AS r(id, driver_id, order_id, speed_kmh, lon, lat, recorded_at)
         ON CONFLICT (id) DO UPDATE SET driver_id=EXCLUDED.driver_id, order_id=EXCLUDED.order_id, speed_kmh=EXCLUDED.speed_kmh,
           recorded_point=EXCLUDED.recorded_point, recorded_at=EXCLUDED.recorded_at`,
        [ids, dIds, oIds, speeds, lons, lats, times]
      )
    }

    for (const [table, sequence] of [
      ["cities","cities_id_seq"],["delivery_zones","delivery_zones_id_seq"],["restricted_areas","restricted_areas_id_seq"],
      ["warehouses","warehouses_id_seq"],["customers","customers_id_seq"],["drivers","drivers_id_seq"],
      ["orders","orders_id_seq"],["driver_gps_logs","driver_gps_logs_id_seq"],
    ]) {
      await client.query(`SELECT setval($1::regclass, GREATEST((SELECT COALESCE(MAX(id),1) FROM ${table}), 1))`, [sequence])
    }

    await client.query("ANALYZE")
    await client.query("COMMIT")
    console.log("Seeded GeoFleet corridor with realistic land-clustered positions.")
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((error) => { console.error("GeoFleet seed failed:", error); process.exitCode = 1 })
