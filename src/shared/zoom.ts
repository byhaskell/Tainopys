export const MIN_ZOOM = 0.8
export const MAX_ZOOM = 2

export function nextZoom(current: number, step: 'in' | 'out' | 'reset'): number {
  if (step === 'reset') return 1
  const next = Math.round((current + (step === 'in' ? 0.1 : -0.1)) * 10) / 10
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
}
