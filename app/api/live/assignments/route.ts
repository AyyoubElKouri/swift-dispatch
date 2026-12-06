import { getLiveAssignments } from "@/lib/server/stream-service"

export async function GET(request: Request) {
  try {
    const limit = Math.min(200, Math.max(1, Number(new URL(request.url).searchParams.get("limit") ?? 100)))
    return Response.json({ assignments: await getLiveAssignments(limit) })
  } catch (error) {
    console.error("live assignments failed", error)
    return Response.json({ error: "Unable to load assignments" }, { status: 503 })
  }
}
