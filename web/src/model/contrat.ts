// Contrat entre l'app web et le modèle qui note la vidéo.
// Le modèle tourne dans le navigateur : la vidéo ne quitte jamais l'appareil.
// Voir web/MODELE.md pour le mode d'emploi.

import type { Moment } from '../types'

/** Une vidéo de 10 s : tapotements pouce-index d'une main. */
export interface EnregistrementMain {
  main: 'droite' | 'gauche'
  /** Vidéo brute (webm ou mp4 selon le navigateur). Pour la lire : URL.createObjectURL(video). */
  video: Blob
  mimeType: string
  dureeMs: number
}

/** Contexte du test. Le vrai modèle n'en a pas besoin pour noter ; il sert au score simulé. */
export interface ContexteTest {
  moment: Moment
  minutesDepuisPrise: number | null
  repas: boolean
}

export interface ResultatModele {
  /** Sévérité de 0 (normal) à 4 (sévère), même échelle que l'item 3.4 du MDS-UPDRS. Nombre décimal accepté. */
  score: number
  /** Confiance de 0 à 1. En dessous de 0,5, l'app demande au patient de recommencer (main mal visible, flou…). */
  confiance: number
  /** Mouvements involontaires (dyskinésies) repérés. Mettre false si le modèle ne sait pas les détecter. */
  mouvementsInvolontaires: boolean
  /** Mesures brutes affichées au soignant, par ex. { vitesseMedianeDegParS: 410, amplitudeMedianeDeg: 48 }. */
  details: Record<string, number>
  /** Score de chaque main, si disponible. */
  parMain?: Partial<Record<'droite' | 'gauche', number>>
}

export type AnalyseurVideo = (enregistrements: EnregistrementMain[], contexte: ContexteTest) => Promise<ResultatModele>
