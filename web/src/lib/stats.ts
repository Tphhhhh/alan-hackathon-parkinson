// Petits outils statistiques pour les courbes du soignant : régression linéaire, intervalle de confiance,
// moyenne glissante, moyenne et écart-type. Aucune dépendance.

export interface Regression {
  n: number
  /** Pente (unité de y par unité de x). */
  pente: number
  ordonnee: number
  /** Intervalle de confiance à 95 % de la pente. */
  ic95: [number, number]
  r2: number
}

/** Quantile 97,5 % de la loi de Student, selon le nombre de degrés de liberté (1,96 au-delà de 30). */
const T975 = [12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.20, 2.18, 2.16, 2.14, 2.13,
  2.12, 2.11, 2.10, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05, 2.05, 2.04]
const student975 = (ddl: number) => (ddl < 1 ? Infinity : ddl <= 30 ? T975[ddl - 1] : 1.96)

/** Régression linéaire des moindres carrés, ou null s'il y a moins de 3 points. */
export function regression(points: { x: number; y: number }[]): Regression | null {
  const n = points.length
  if (n < 3) return null
  const mx = points.reduce((s, p) => s + p.x, 0) / n
  const my = points.reduce((s, p) => s + p.y, 0) / n
  let sxx = 0, sxy = 0, syy = 0
  for (const p of points) {
    sxx += (p.x - mx) ** 2
    sxy += (p.x - mx) * (p.y - my)
    syy += (p.y - my) ** 2
  }
  if (sxx === 0) return null
  const pente = sxy / sxx
  const ordonnee = my - pente * mx
  const sce = points.reduce((s, p) => s + (p.y - (ordonnee + pente * p.x)) ** 2, 0)
  const erreurPente = Math.sqrt(sce / (n - 2) / sxx)
  const marge = student975(n - 2) * erreurPente
  return { n, pente, ordonnee, ic95: [pente - marge, pente + marge], r2: syy === 0 ? 0 : 1 - sce / syy }
}

export function moyenne(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

export function ecartType(xs: number[]): number | null {
  const m = moyenne(xs)
  if (m === null || xs.length < 2) return null
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1))
}

/** Moyenne glissante centrée sur `fenetre` valeurs (plus courte aux bords). */
export function moyenneGlissante(ys: number[], fenetre = 5): number[] {
  const demi = Math.floor(fenetre / 2)
  return ys.map((_, i) => {
    const tranche = ys.slice(Math.max(0, i - demi), i + demi + 1)
    return tranche.reduce((a, b) => a + b, 0) / tranche.length
  })
}
