import { getLiveAssignments } from "@/lib/server/stream-service"

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams
    const limit = Math.min(200, Math.max(1, Number(params.get("limit") ?? 100)))
    const orderIdParam = params.get("orderId")
    const orderId =
      orderIdParam === null ? undefined : Number(orderIdParam)
    if (orderId !== undefined && (!Number.isInteger(orderId) || orderId <= 0)) {
      return Response.json({ error: "Invalid orderId" }, { status: 400 })
    }
    return Response.json({ assignments: await getLiveAssignments(limit, orderId) })
  } catch (error) {
    console.error("live assignments failed", error)
    return Response.json({ error: "Unable to load assignments" }, { status: 503 })
  }
}
