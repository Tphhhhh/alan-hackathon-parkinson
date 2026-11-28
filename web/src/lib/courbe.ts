// Courbe d'effet d'une prise de lévodopa, utilisée par le score simulé et les données de démo.
// Ce n'est PAS le modèle : c'est une approximation pour produire des données réalistes.

export interface ProfilEffet {
  /** Score quand le médicament ne fait pas effet (OFF). */
  off: number
  /** Score au meilleur de l'effet (ON). */
  on: number
  /** Minutes avant que l'effet soit plein. */
  delaiMin: number
  /** Minutes pendant lesquelles l'effet tient avant de s'épuiser. */
  dureeEffetMin: number
}

export const PROFIL_GENERIQUE: ProfilEffet = { off: 2.4, on: 1.0, delaiMin: 45, dureeEffetMin: 180 }

function lisse(x: number): number {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

/** Score de sévérité attendu, de 0 (normal) à 4 (sévère). */
export function severite(minutesDepuisPrise: number | null, p: ProfilEffet, repas = false): number {
  if (minutesDepuisPrise === null) return p.off
  // Un repas retarde et affaiblit l'effet (protéines).
  const delai = p.delaiMin + (repas ? 30 : 0)
  const gain = (p.off - p.on) * (repas ? 0.55 : 1)
  const t = minutesDepuisPrise
  let effet: number
  if (t < p.dureeEffetMin) effet = lisse((t - delai * 0.25) / (delai * 0.75))
  else effet = 1 - lisse((t - p.dureeEffetMin) / 50)
  return p.off - gain * effet
}

export function borner(score: number): number {
  return Math.round(Math.min(4, Math.max(0, score)) * 10) / 10
}

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
export function aleatoire(graine: number): () => number {
  let a = graine >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Mesures détaillées cohérentes avec un score (pour le score simulé et la démo). */
export function detailsDepuisScore(score: number, alea: () => number): Record<string, number> {
  const bruit = (amp: number) => (alea() - 0.5) * 2 * amp
  return {
    vitesseMedianeDegParS: Math.round(620 - score * 115 + bruit(25)),
    amplitudeMedianeDeg: Math.round((62 - score * 9 + bruit(3)) * 10) / 10,
    decrementAmplitudePct: Math.round(Math.max(0, 4 + score * 8 + bruit(3))),
    frequenceHz: Math.round((3.6 - score * 0.45 + bruit(0.2)) * 100) / 100,
    interruptions: Math.max(0, Math.round(score * 1.2 + bruit(0.8))),
  }
}

export const LIBELLES_DETAILS: Record<string, string> = {
  vitesseMedianeDegParS: 'Vitesse médiane (°/s)',
  amplitudeMedianeDeg: 'Amplitude médiane (°)',
  decrementAmplitudePct: "Baisse d'amplitude (%)",
  frequenceHz: 'Fréquence (Hz)',
  interruptions: 'Interruptions',
}
