import {
  OrderServiceError,
  getOrderLifecycle,
} from "@/lib/server/order-service"

export async function GET(
  _request: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId: raw } = await context.params
    const orderId = Number(raw)
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return Response.json({ error: "Invalid orderId" }, { status: 400 })
    }
    return Response.json({ order: await getOrderLifecycle(orderId) })
  } catch (error) {
    if (error instanceof OrderServiceError) {
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status }
      )
    }
    console.error("order lifecycle failed", error)
    return Response.json(
      { error: "Unable to load order lifecycle", code: "LIFECYCLE_FAILED" },
      { status: 500 }
    )
  }
}
