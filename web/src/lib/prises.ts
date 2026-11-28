// Prises de médicament du jour, d'après les horaires saisis par le soignant.
// Le patient ne déclare plus ses prises : à l'heure prévue, l'app lui envoie un rappel et compte la prise
// comme faite à cette heure-là. S'il appuie sur « C'est fait », c'est l'heure réelle qui est gardée.

import type { EtatApp, Patient, Prise } from '../types'
import { aHoraire, cleJour, MINUTE } from './temps'

/** Pendant ce temps après l'heure prévue, le patient peut confirmer sa prise (« C'est fait »). */
export const FENETRE_CONFIRMATION_MIN = 120
/** Le patient peut aussi cocher sa prise jusqu'à 1 h en avance (s'il la prend plus tôt). */
export const AVANCE_CONFIRMATION_MIN = 60

export type StatutPrise = 'a_venir' | 'maintenant' | 'faite'

export interface PrisePrevue {
  id: string
  horaire: string
  prevue: Date
  /** « de 8 h », « de 12 h », « de 13 h 30 » : avec plusieurs prises, l'heure est le plus clair. */
  libelle: string
  prise: Prise | null
  statut: StatutPrise
  /**
   * Le patient peut appuyer sur « C'est fait » : de 1 h avant à 2 h après l'heure prévue, tant qu'il n'a pas confirmé.
   * Au-delà, appuyer donnerait une heure fausse : la prise reste comptée à l'heure prévue.
   */
  confirmable: boolean
}

export function libellePrise(horaire: string): string {
  const [h, m] = horaire.split(':').map(Number)
  return m ? `de ${h} h ${String(m).padStart(2, '0')}` : `de ${h} h`
}

/** Les prises prévues aujourd'hui et leur état. */
export function prisesPrevuesDuJour(e: EtatApp, patient: Patient, now: Date): PrisePrevue[] {
  return [...patient.horaires].sort().map((horaire) => {
    const prevue = aHoraire(horaire, now)
    const iso = prevue.toISOString()
    const prise = e.prises.find((p) => p.patientId === patient.id && (p.prevue
      ? p.prevue === iso
      : Math.abs(new Date(p.heure).getTime() - prevue.getTime()) <= 120 * MINUTE)) ?? null
    const enAttente = prise?.confirmee === false && now.getTime() - prevue.getTime() < FENETRE_CONFIRMATION_MIN * MINUTE
    const statut: StatutPrise = !prise ? (now < prevue ? 'a_venir' : 'maintenant') : enAttente ? 'maintenant' : 'faite'
    const ecartMin = (now.getTime() - prevue.getTime()) / MINUTE
    const confirmable = (!prise || prise.confirmee === false) && ecartMin >= -AVANCE_CONFIRMATION_MIN && ecartMin < FENETRE_CONFIRMATION_MIN
    return { id: `${patient.id}-${cleJour(now)}-prise-${horaire}`, horaire, prevue, libelle: libellePrise(horaire), prise, statut, confirmable }
  })
}
