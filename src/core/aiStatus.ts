type Status = { enabled: boolean; model: string; host: string }
export async function aiStatus(): Promise<Status> {
  const offline = { enabled: false, model: '', host: '' }
  try {
    const res = await fetch('/api/status', { cache: 'no-store' })
    if (!res.ok) return offline
    const info = await res.json()
    if (info.enabled === true && typeof info.model === 'string' && typeof info.host === 'string') return info
  } catch {
    /* A static offline build has no API. */
  }
  return offline
}
