import { setSpatialIndexes } from "@/lib/server/index-service"

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: "Expected JSON body" }, { status: 400 })
  }
  if (
    !body ||
    typeof body !== "object" ||
    typeof (body as { enabled?: unknown }).enabled !== "boolean"
  ) {
    return Response.json(
      { error: "enabled must be a boolean" },
      { status: 400 }
    )
  }
  try {
    return Response.json(
      await setSpatialIndexes((body as { enabled: boolean }).enabled)
    )
  } catch (error) {
    console.error("Spatial index toggle failed", error)
    return Response.json(
      { error: "Unable to change spatial indexes" },
      { status: 503 }
    )
  }
}
