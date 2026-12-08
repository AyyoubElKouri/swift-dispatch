import {
  OrderServiceError,
  createOrder,
  parseOrderInput,
} from "@/lib/server/order-service"

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const created = await createOrder(parseOrderInput(body))
    return Response.json(created, { status: 201 })
  } catch (error) {
    if (error instanceof OrderServiceError) {
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status }
      )
    }
    console.error("order creation failed", error)
    return Response.json(
      { error: "Unable to create the order", code: "ORDER_CREATE_FAILED" },
      { status: 500 }
    )
  }
}
