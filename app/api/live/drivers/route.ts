import { getLiveDrivers } from "@/lib/server/stream-service"

export async function GET() {
  try {
    return Response.json({ drivers: await getLiveDrivers() })
  } catch (error) {
    console.error("live drivers failed", error)
    return Response.json({ error: "Unable to load live drivers" }, { status: 503 })
  }
}
