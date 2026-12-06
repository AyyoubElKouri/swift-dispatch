import { runSpatialQuery } from "@/lib/server/spatial-service"
import type { QueryKind } from "@/lib/spatialQueries"

const queryNames: Record<string, QueryKind> = {
  "nearest-drivers": "q1",
  "customer-zone": "q2",
  "orders-radius": "q3",
  "restricted-alerts": "q4",
  "district-stats": "q5",
}

function numberParam(value: string | null, fallback: number) {
  if (value === null) return fallback
  const number = Number(value)
  return Number.isFinite(number) ? number : NaN
}

export async function GET(
  request: Request,
  context: { params: Promise<{ query: string }> }
) {
  const { query } = await context.params
  const kind = queryNames[query]
  if (!kind) return Response.json({ error: "Unknown query" }, { status: 404 })

  const search = new URL(request.url).searchParams
  const warehouseId = numberParam(search.get("warehouseId"), 930001)
  const radiusKm = numberParam(search.get("radiusKm"), 2.5)
  const customerId = search.has("customerId")
    ? numberParam(search.get("customerId"), NaN)
    : undefined
  const lat = search.has("lat")
    ? numberParam(search.get("lat"), NaN)
    : undefined
  const lon = search.has("lon")
    ? numberParam(search.get("lon"), NaN)
    : undefined

  if (!Number.isInteger(warehouseId) || warehouseId < 1) {
    return Response.json(
      { error: "warehouseId must be a positive integer" },
      { status: 400 }
    )
  }
  if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 50) {
    return Response.json(
      { error: "radiusKm must be between 0 and 50" },
      { status: 400 }
    )
  }
  if (
    customerId !== undefined &&
    (!Number.isInteger(customerId) || customerId < 1)
  ) {
    return Response.json(
      { error: "customerId must be a positive integer" },
      { status: 400 }
    )
  }
  if (
    (lat === undefined) !== (lon === undefined) ||
    (lat !== undefined &&
      (!Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon! < -180 ||
        lon! > 180))
  ) {
    return Response.json(
      { error: "Provide a valid lat and lon pair" },
      { status: 400 }
    )
  }
  if (kind === "q2" && customerId === undefined && lat === undefined) {
    return Response.json(
      { error: "customer-zone requires customerId or lat and lon" },
      { status: 400 }
    )
  }

  try {
    const result = await runSpatialQuery(kind, {
      warehouseId,
      radiusKm,
      customerId,
      lat,
      lon,
    })
    return Response.json({ data: result, metrics: result.metrics })
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Customer not found or has no address point"
    ) {
      return Response.json({ error: error.message }, { status: 404 })
    }
    console.error(`Spatial query ${query} failed`, error)
    return Response.json(
      {
        error: "Spatial query failed; check the database connection and schema",
      },
      { status: 503 }
    )
  }
}
