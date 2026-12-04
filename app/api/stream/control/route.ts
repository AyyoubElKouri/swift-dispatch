const PRODUCER_URL = process.env.PRODUCER_URL ?? "http://localhost:8090"

async function proxy(path: string, init?: RequestInit) {
  const res = await fetch(`${PRODUCER_URL}${path}`, { ...init, cache: "no-store" })
  const text = await res.text()
  return new Response(text, {
    status: res.status,
    headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
  })
}

export async function GET() {
  try {
    return await proxy("/status")
  } catch (error) {
    console.error("producer status failed", error)
    return Response.json({ error: "Producer unreachable", running: false }, { status: 503 })
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}))
    const action = body?.action === "stop" ? "/stop" : "/start"
    return await proxy(action, { method: "POST" })
  } catch (error) {
    console.error("producer control failed", error)
    return Response.json({ error: "Producer unreachable" }, { status: 503 })
  }
}
