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

const zones = [
  { name: "Maarif", fee: 15, west: -7.68, east: -7.614 },
  { name: "Roches Noires", fee: 18, west: -7.614, east: -7.548 },
  { name: "Ain Sebaa", fee: 22, west: -7.548, east: -7.482 },
  { name: "Sidi Bernoussi", fee: 25, west: -7.482, east: -7.416 },
  { name: "Mohammedia Centre", fee: 30, west: -7.416, east: -7.35 },
]

const restrictions = [
  { reason: "Boulevard Zerktouni roadworks", lon: -7.62, lat: 33.59 },
  { reason: "Habous pedestrian zone", lon: -7.61, lat: 33.58 },
  { reason: "Ain Sebaa water main works", lon: -7.52, lat: 33.62 },
  { reason: "Mohammedia market access", lon: -7.39, lat: 33.68 },
]

const warehouses = [
  { name: "Casa Port Hub", lon: -7.62, lat: 33.6, capacity: 800 },
  { name: "Maarif Fulfillment", lon: -7.63, lat: 33.58, capacity: 600 },
  { name: "Ain Sebaa Depot", lon: -7.52, lat: 33.61, capacity: 500 },
  { name: "Mohammedia Hub", lon: -7.39, lat: 33.69, capacity: 450 },
]

const firstNames = [
  "Nour",
  "Youssef",
  "Salma",
  "Hamza",
  "Aya",
  "Mehdi",
  "Imane",
  "Omar",
  "Sara",
  "Amine",
  "Lina",
  "Rachid",
  "Meryem",
  "Karim",
  "Hiba",
  "Anas",
]
const lastNames = [
  "Sabri",
  "El Amrani",
  "Bennani",
  "Tazi",
  "Alaoui",
  "Idrissi",
  "Fassi",
  "Berrada",
  "Lahlou",
  "Chraibi",
  "Mansouri",
  "Ziani",
  "El Khatib",
  "Naciri",
]
const streets = [
  "Boulevard Zerktouni",
  "Rue Al Massira",
  "Avenue Hassan II",
  "Rue Ibn Sina",
  "Boulevard Moulay Youssef",
  "Rue de la Resistance",
  "Avenue des FAR",
]

function pointWkt(lon: number, lat: number) {
  return `POINT(${lon} ${lat})`
}

function rectangleWkt(
  west: number,
  south: number,
  east: number,
  north: number
) {
  return `POLYGON((${west} ${south},${east} ${south},${east} ${north},${west} ${north},${west} ${south}))`
}

async function main() {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")

    await client.query(
      `INSERT INTO cities (id, name, country_code, boundary)
       VALUES ($1, 'Casablanca-Mohammedia Corridor', 'MA',
         ST_GeomFromText($2, 4326))
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name,
         country_code = EXCLUDED.country_code, boundary = EXCLUDED.boundary`,
      [cityId, rectangleWkt(-7.68, 33.54, -7.35, 33.71)]
    )

    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i]
      await client.query(
        `INSERT INTO delivery_zones (id, city_id, name, base_fee, geom)
         VALUES ($1, $2, $3, $4, ST_GeomFromText($5, 4326))
         ON CONFLICT (id) DO UPDATE SET city_id = EXCLUDED.city_id,
           name = EXCLUDED.name, base_fee = EXCLUDED.base_fee, geom = EXCLUDED.geom`,
        [
          zoneStart + i,
          cityId,
          zone.name,
          zone.fee,
          rectangleWkt(zone.west, 33.54, zone.east, 33.71),
        ]
      )
    }

    for (let i = 0; i < restrictions.length; i++) {
      const area = restrictions[i]
      await client.query(
        `INSERT INTO restricted_areas
           (id, city_id, reason, is_active, valid_until, geom)
         VALUES ($1, $2, $3, TRUE, now() + interval '30 days',
           ST_GeomFromText($4, 4326))
         ON CONFLICT (id) DO UPDATE SET city_id = EXCLUDED.city_id,
           reason = EXCLUDED.reason, is_active = EXCLUDED.is_active,
           valid_until = EXCLUDED.valid_until, geom = EXCLUDED.geom`,
        [
          restrictionStart + i,
          cityId,
          area.reason,
          rectangleWkt(
            area.lon - 0.004,
            area.lat - 0.003,
            area.lon + 0.004,
            area.lat + 0.003
          ),
        ]
      )
    }

    for (let i = 0; i < warehouses.length; i++) {
      const warehouse = warehouses[i]
      await client.query(
        `INSERT INTO warehouses (id, city_id, name, capacity, location)
         VALUES ($1, $2, $3, $4, ST_GeomFromText($5, 4326))
         ON CONFLICT (id) DO UPDATE SET city_id = EXCLUDED.city_id,
           name = EXCLUDED.name, capacity = EXCLUDED.capacity,
           location = EXCLUDED.location`,
        [
          warehouseStart + i,
          cityId,
          warehouse.name,
          warehouse.capacity,
          pointWkt(warehouse.lon, warehouse.lat),
        ]
      )
    }

    for (let offset = 0; offset < 15000; offset += 1000) {
      const ids: number[] = []
      const fullNames: string[] = []
      const phones: string[] = []
      const addresses: string[] = []
      const longitudes: number[] = []
      const latitudes: number[] = []
      for (let j = offset; j < Math.min(offset + 1000, 15000); j++) {
        const zone = zones[j % zones.length]
        const x = ((j * 7919) % 10000) / 10000
        const y = ((j * 3571) % 10000) / 10000
        ids.push(customerStart + j)
        fullNames.push(
          `${firstNames[j % firstNames.length]} ${lastNames[(j * 7) % lastNames.length]}`
        )
        phones.push(`+2126${String(50000000 + j).slice(-8)}`)
        addresses.push(
          `${streets[j % streets.length]}, ${zone.name}, Casablanca`
        )
        longitudes.push(zone.west + 0.002 + x * (zone.east - zone.west - 0.004))
        latitudes.push(33.543 + y * 0.164)
      }
      await client.query(
        `INSERT INTO customers (id, full_name, phone, street_address, address_point)
         SELECT r.id, r.full_name, r.phone, r.street_address,
           ST_SetSRID(ST_MakePoint(r.lon, r.lat), 4326)
         FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::float8[], $6::float8[])
           AS r(id, full_name, phone, street_address, lon, lat)
         ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name,
           phone = EXCLUDED.phone, street_address = EXCLUDED.street_address,
           address_point = EXCLUDED.address_point`,
        [ids, fullNames, phones, addresses, longitudes, latitudes]
      )
    }

    const driverIds: number[] = []
    const driverNames: string[] = []
    const vehicleTypes: string[] = []
    const statuses: string[] = []
    const driverLons: number[] = []
    const driverLats: number[] = []
    for (let i = 0; i < 1000; i++) {
      driverIds.push(driverStart + i)
      driverNames.push(
        `${firstNames[(i * 5) % firstNames.length]} ${lastNames[(i * 3) % lastNames.length]}`
      )
      vehicleTypes.push(["BICYCLE", "MOTORCYCLE", "VAN"][i % 3])
      statuses.push(i % 10 < 5 ? "AVAILABLE" : i % 10 < 8 ? "BUSY" : "OFFLINE")
      driverLons.push(-7.675 + (((i * 7919) % 10000) / 10000) * 0.32)
      driverLats.push(33.545 + (((i * 3571) % 10000) / 10000) * 0.16)
    }
    await client.query(
      `INSERT INTO drivers (id, full_name, vehicle_type, status, current_location)
       SELECT r.id, r.full_name, r.vehicle_type::"VehicleType",
         r.status::"DriverStatus", ST_SetSRID(ST_MakePoint(r.lon, r.lat), 4326)
       FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::float8[], $6::float8[])
         AS r(id, full_name, vehicle_type, status, lon, lat)
       ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name,
         vehicle_type = EXCLUDED.vehicle_type, status = EXCLUDED.status,
         current_location = EXCLUDED.current_location, updated_at = now()`,
      [driverIds, driverNames, vehicleTypes, statuses, driverLons, driverLats]
    )

    const orderIds: number[] = []
    const warehouseIds: number[] = []
    const customerIds: number[] = []
    const orderDriverIds: Array<number | null> = []
    const orderStatuses: string[] = []
    const fees: number[] = []
    for (let i = 0; i < 2500; i++) {
      orderIds.push(orderStart + i)
      warehouseIds.push(warehouseStart + (i % warehouses.length))
      customerIds.push(customerStart + ((i * 37) % 15000))
      orderDriverIds.push(i % 10 === 0 ? null : driverStart + ((i * 13) % 1000))
      orderStatuses.push(
        i < 40
          ? "IN_TRANSIT"
          : ["PENDING", "ASSIGNED", "PICKED_UP", "IN_TRANSIT", "DELIVERED"][
              i % 5
            ]
      )
      fees.push(zones[i % zones.length].fee)
    }
    await client.query(
      `INSERT INTO orders
         (id, warehouse_id, customer_id, driver_id, status, delivery_fee, delivery_route, created_at, delivered_at)
       SELECT r.id, r.warehouse_id, r.customer_id, r.driver_id,
         r.status::"OrderStatus", r.fee,
         CASE WHEN r.id < $2 + 40 THEN ST_MakeLine(ARRAY[
           w.location, ST_Centroid(ra.geom), c.address_point
         ]) ELSE ST_MakeLine(w.location, c.address_point) END,
         now() - (r.id % 60) * interval '1 day',
         CASE WHEN r.status = 'DELIVERED' THEN now() - interval '1 hour' ELSE NULL END
       FROM unnest($1::int[], $3::int[], $4::int[], $5::int[], $6::text[], $7::numeric[])
         AS r(id, warehouse_id, customer_id, driver_id, status, fee)
       JOIN warehouses w ON w.id = r.warehouse_id
       JOIN customers c ON c.id = r.customer_id
       LEFT JOIN restricted_areas ra ON ra.id = $8 + ((r.id - $2) % 4)
       ON CONFLICT (id) DO UPDATE SET warehouse_id = EXCLUDED.warehouse_id,
         customer_id = EXCLUDED.customer_id, driver_id = EXCLUDED.driver_id,
         status = EXCLUDED.status, delivery_fee = EXCLUDED.delivery_fee,
         delivery_route = EXCLUDED.delivery_route, created_at = EXCLUDED.created_at,
         delivered_at = EXCLUDED.delivered_at`,
      [
        orderIds,
        orderStart,
        warehouseIds,
        customerIds,
        orderDriverIds,
        orderStatuses,
        fees,
        restrictionStart,
      ]
    )

    await client.query(
      `INSERT INTO driver_gps_logs
         (id, driver_id, order_id, speed_kmh, recorded_point, recorded_at)
       SELECT $1::bigint + g.i,
         $2 + (g.i % 1000)::int,
         $3 + (g.i % 2500)::int,
         (18 + (g.i % 5300) / 100.0)::numeric(6,2),
         ST_SetSRID(ST_MakePoint(
           -7.68 + ((g.i * 7919) % 10000) / 10000.0 * 0.33,
           33.54 + ((g.i * 3571) % 10000) / 10000.0 * 0.17
         ), 4326),
         now() - (g.i % 86400) * interval '1 second'
       FROM generate_series(0, 149999) AS g(i)
       ON CONFLICT (id) DO UPDATE SET driver_id = EXCLUDED.driver_id,
         order_id = EXCLUDED.order_id, speed_kmh = EXCLUDED.speed_kmh,
         recorded_point = EXCLUDED.recorded_point, recorded_at = EXCLUDED.recorded_at`,
      [gpsStart, driverStart, orderStart]
    )

    for (const [table, sequence] of [
      ["cities", "cities_id_seq"],
      ["delivery_zones", "delivery_zones_id_seq"],
      ["restricted_areas", "restricted_areas_id_seq"],
      ["warehouses", "warehouses_id_seq"],
      ["customers", "customers_id_seq"],
      ["drivers", "drivers_id_seq"],
      ["orders", "orders_id_seq"],
      ["driver_gps_logs", "driver_gps_logs_id_seq"],
    ]) {
      await client.query(
        `SELECT setval($1::regclass, GREATEST((SELECT COALESCE(MAX(id), 1) FROM ${table}), 1))`,
        [sequence]
      )
    }

    await client.query("ANALYZE")
    await client.query("COMMIT")
    console.log(
      "Seeded GeoFleet corridor, entities, orders, and 150,000 GPS logs."
    )
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((error) => {
  console.error("GeoFleet seed failed:", error)
  process.exitCode = 1
})
