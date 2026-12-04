import { getMapData } from "@/lib/server/spatial-service"

export async function GET() {
  try {
    return Response.json(await getMapData())
  } catch (error) {
    console.error("Map data request failed", error)
    return Response.json({ error: "Unable to load map data" }, { status: 503 })
  }
}
