export function hill(A: number, theta: number, n: number): number {
  const aPow = A ** n
  const tPow = theta ** n

  return aPow === 0 && tPow === 0 ? 0 : aPow / (aPow + tPow)
}

export function updateQ(A: number, currentQ: number, dt: number, theta: number, n: number, tau: number): number {
  const next = currentQ + ((dt * (hill(A, theta, n) - currentQ)) / tau)

  return Math.min(1, Math.max(0, next))
}
