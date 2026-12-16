import { useEffect, useState } from 'react'

/** Seconds left until a deadline, with a way to start again (e.g. "Resend in 0:42"). */
export const useCountdown = (seconds: number) => {
  const [deadline, setDeadline] = useState(() => Date.now() + seconds * 1000)
  const [now, setNow] = useState(Date.now)
  const done = now >= deadline

  useEffect(() => {
    if (done) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [done])

  const restart = () => {
    const start = Date.now()
    setNow(start)
    setDeadline(start + seconds * 1000)
  }

  return {
    remaining: Math.max(0, Math.ceil((deadline - now) / 1000)),
    deadline,
    now,
    done,
    restart,
  }
}
