import { getLiveZoneEvents } from "@/lib/server/stream-service"

export async function GET(request: Request) {
  try {
    const limit = Math.min(200, Math.max(1, Number(new URL(request.url).searchParams.get("limit") ?? 100)))
    return Response.json({ events: await getLiveZoneEvents(limit) })
  } catch (error) {
    console.error("live zone events failed", error)
    return Response.json({ error: "Unable to load zone events" }, { status: 503 })
  }
}
