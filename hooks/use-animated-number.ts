"use client"

import { useEffect, useRef, useState } from "react"

export function useAnimatedNumber(value: number, duration = 420): number {
  const [display, setDisplay] = useState(value)
  const currentRef = useRef(value)

  useEffect(() => {
    const from = currentRef.current
    if (from === value) {
      setDisplay(value)
      return
    }

    const start = performance.now()
    let frame = 0

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      const next = from + (value - from) * eased
      currentRef.current = next
      setDisplay(next)

      if (progress < 1) {
        frame = requestAnimationFrame(tick)
      } else {
        currentRef.current = value
        setDisplay(value)
      }
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value, duration])

  return display
}
