export function formatModelTime(simTime: number): string {
  if (!Number.isFinite(simTime)) return '-'
  return `${simTime.toFixed(1)} tu`
}
