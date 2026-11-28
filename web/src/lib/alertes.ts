// Déclencheurs automatiques et règles anti-fausses alertes (voir CONTEXTE.md).

import type { EtatApp, Patient, PhaseIntensive } from '../types'
import { horsHoraire, phaseDuJour, DUREE_PHASE_JOURS } from './protocole'
import { ajouterJours, cleJour, debutJour, fmtDate, JOUR } from './temps'

export interface Session {
  jour: Date
  /** Score au réveil, avant la 1re prise. */
  avant: number | null
  /** Score 1 h à 1 h 30 après la 1re prise. */
  apres: number | null
  /** Amélioration apportée par la prise (avant − après). */
  ecart: number | null
  mouvementsInvolontaires: boolean
}

/** Une session = un jour avec la paire « avant / après la 1re prise ». */
export function sessions(e: EtatApp, patientId: string, jusqua: Date): Session[] {
  const parJour = new Map<string, Session>()
  for (const m of e.mesures) {
    if (m.patientId !== patientId || (m.moment !== 'reveil' && m.moment !== 'pic_matin')) continue
    if (horsHoraire(m)) continue // filmée trop loin de son heure prévue : ne compte pas
    const d = new Date(m.heure)
    if (d > jusqua) continue
    const cle = cleJour(d)
    const s = parJour.get(cle) ?? { jour: debutJour(d), avant: null, apres: null, ecart: null, mouvementsInvolontaires: false }
    if (m.moment === 'reveil') s.avant = m.score
    else {
      s.apres = m.score
      s.mouvementsInvolontaires = m.mouvementsInvolontaires
    }
    parJour.set(cle, s)
  }
  const liste = [...parJour.values()].sort((a, b) => a.jour.getTime() - b.jour.getTime())
  for (const s of liste) if (s.avant !== null && s.apres !== null) s.ecart = Math.round((s.avant - s.apres) * 10) / 10
  return liste
}

export interface Alerte {
  id: string
  niveau: 'haute' | 'moyenne'
  titre: string
  detail: string
  /** L'alerte peut déclencher une phase intensive. */
  declenchante: boolean
}

const moyenne = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const arrondi = (x: number) => (Math.round(x * 10) / 10).toLocaleString('fr-FR')

export function alertes(e: EtatApp, patient: Patient, now: Date): Alerte[] {
  const res: Alerte[] = []
  const completes = sessions(e, patient.id, now).filter((s) => s.ecart !== null)

  // On compare le patient à lui-même : référence = ses 3 premières sessions.
  // Un signal doit se répéter sur les 2 dernières sessions d'affilée.
  if (completes.length >= 5) {
    const ref = completes.slice(0, 3)
    const recentes = completes.slice(-2)
    const refAvant = moyenne(ref.map((s) => s.avant!))
    const refEcart = moyenne(ref.map((s) => s.ecart!))

    if (recentes.every((s) => s.avant! >= refAvant + 0.5)) {
      res.push({ id: 'avant', niveau: 'moyenne', declenchante: true,
        titre: 'Le score avant la prise se dégrade',
        detail: `Au réveil : ${arrondi(refAvant)} au début du suivi, ${recentes.map((s) => arrondi(s.avant!)).join(' puis ')} sur les 2 dernières sessions.` })
    }
    if (refEcart > 0.3 && recentes.every((s) => s.ecart! <= refEcart * 0.6)) {
      res.push({ id: 'ecart', niveau: 'moyenne', declenchante: true,
        titre: "La prise améliore moins qu'avant",
        detail: `Amélioration apportée par la 1re prise : ${arrondi(refEcart)} point au début, ${recentes.map((s) => arrondi(s.ecart!)).join(' puis ')} sur les 2 dernières sessions.` })
    }
  }

  const avecPic = sessions(e, patient.id, now).filter((s) => s.apres !== null).slice(-2)
  if (avecPic.length === 2 && avecPic.every((s) => s.mouvementsInvolontaires)) {
    res.push({ id: 'dyskinesies', niveau: 'haute', declenchante: true,
      titre: 'Mouvements involontaires après la prise',
      detail: 'Détectés sur les 2 dernières vidéos « après la prise ». Possible surdosage au pic.' })
  }

  // Vidéos à la demande : la dernière semaine comparée aux 3 précédentes.
  const demandes = e.mesures.filter((m) => m.patientId === patient.id && m.moment === 'demande')
  const age = (iso: string) => (now.getTime() - new Date(iso).getTime()) / JOUR
  const recentes = demandes.filter((m) => age(m.heure) >= 0 && age(m.heure) < 7).length
  const avant = demandes.filter((m) => age(m.heure) >= 7 && age(m.heure) < 28).length / 3
  if (recentes >= 2 && recentes >= 2 * avant + 1) {
    res.push({ id: 'demandes', niveau: 'moyenne', declenchante: true,
      titre: 'Plus de vidéos « je me sens bloqué(e) »',
      detail: `${recentes} sur les 7 derniers jours, contre ${arrondi(avant)} par semaine avant.` })
  }

  for (const s of e.signalements) {
    if (s.patientId !== patient.id || age(s.heure) > 14 || age(s.heure) < 0) continue
    res.push({ id: `signalement-${s.id}`, niveau: s.type === 'chute' ? 'haute' : 'moyenne', declenchante: true,
      titre: s.type === 'chute' ? 'Chute signalée' : s.type === 'changement' ? 'Changement signalé' : 'Signalement du patient',
      detail: `${fmtDate(s.heure)} : ${s.texte || 'pas de précision'}` })
  }

  return res
}

/** Une phase intensive automatique au plus par mois. */
export function derniereAutomatique(e: EtatApp, patientId: string): PhaseIntensive | null {
  const auto = e.phases.filter((p) => p.patientId === patientId && p.type === 'automatique')
  return auto.sort((a, b) => b.debut.localeCompare(a.debut))[0] ?? null
}

export function declenchementBloque(e: EtatApp, patientId: string, now: Date): boolean {
  const d = derniereAutomatique(e, patientId)
  return d !== null && now.getTime() - new Date(d.debut).getTime() < 30 * JOUR
}

/** Renvoie la phase à créer si un déclencheur s'active, sinon null. */
export function phaseADeclencher(e: EtatApp, patient: Patient, now: Date): PhaseIntensive | null {
  if (phaseDuJour(e, patient, now).phase === 'intensive') return null
  if (declenchementBloque(e, patient.id, now)) return null
  const a = alertes(e, patient, now).find((x) => x.declenchante)
  if (!a) return null
  const debut = debutJour(now)
  return {
    id: `auto-${patient.id}-${cleJour(now)}`,
    patientId: patient.id,
    debut: debut.toISOString(),
    fin: ajouterJours(debut, DUREE_PHASE_JOURS).toISOString(),
    raison: `Déclenchée automatiquement : ${a.titre.toLowerCase()}`,
    type: 'automatique',
  }
}
