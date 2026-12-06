import { getLiveAssignments, getLiveDrivers, getLiveZoneEvents } from "@/lib/server/stream-service"

export const dynamic = "force-dynamic"

export async function GET() {
  const encoder = new TextEncoder()
  let closed = false

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }

      const tick = async () => {
        try {
          const [drivers, events, assignments] = await Promise.all([
            getLiveDrivers(),
            getLiveZoneEvents(50),
            getLiveAssignments(50),
          ])
          send("snapshot", {
            ts: new Date().toISOString(),
            drivers,
            events,
            assignments,
            metrics: {
              drivers: drivers.length,
              events: events.length,
              assignments: assignments.length,
            },
          })
        } catch (error) {
          send("error", { error: error instanceof Error ? error.message : "stream error" })
        }
      }

      await tick()
      const interval = setInterval(tick, 2000)
      const close = () => { closed = true; clearInterval(interval) }
      ;(controller as unknown as { _close?: () => void })._close = close
    },
    cancel(controller) {
      closed = true
      const c = controller as unknown as { _close?: () => void }
      c._close?.()
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  })
}
