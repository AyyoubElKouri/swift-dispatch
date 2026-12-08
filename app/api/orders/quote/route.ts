import {
  OrderServiceError,
  parseOrderInput,
  quoteOrder,
} from "@/lib/server/order-service"

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const quote = await quoteOrder(parseOrderInput(body))
    return Response.json({ quote })
  } catch (error) {
    if (error instanceof OrderServiceError) {
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status }
      )
    }
    console.error("order quote failed", error)
    return Response.json(
      { error: "Unable to compute the quote", code: "QUOTE_FAILED" },
      { status: 500 }
    )
  }
}
