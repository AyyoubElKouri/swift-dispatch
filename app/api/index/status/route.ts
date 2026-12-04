import { getSpatialIndexStatus } from "@/lib/server/index-service"

export async function GET() {
  try {
    return Response.json(await getSpatialIndexStatus())
  } catch (error) {
    console.error("Spatial index status request failed", error)
    return Response.json(
      { error: "Unable to read spatial index status" },
      { status: 503 }
    )
  }
}
