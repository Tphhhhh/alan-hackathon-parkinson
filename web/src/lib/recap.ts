// Récapitulatif d'une journée pour le patient : médicaments et vidéos, dans l'ordre des heures, faits ou non.
// Fonctionne pour aujourd'hui, les jours passés (historique) et les jours à venir (ce qui est prévu).

import type { EtatApp, Patient } from '../types'
import { horaireApresMidi, journee, LIBELLES_MOMENT } from './protocole'
import type { TacheVideo } from './protocole'
import { prisesPrevuesDuJour } from './prises'
import type { PrisePrevue } from './prises'
import { aHoraire, ajouterMinutes, debutJour, fmtHeure, memeJour } from './temps'

export type EtatLigne = 'fait' | 'manque' | 'maintenant' | 'a_venir'

export interface LigneRecap {
  id: string
  type: 'prise' | 'video'
  /** Heure affichée (null : « après la prise », pas encore connue). */
  heure: Date | null
  /** Heure servant à trier les lignes. */
  tri: number
  /** Numéro de la prise à laquelle la ligne se rattache (0 : 1re prise, 1 : 2e prise…). */
  groupe: number
  /** Ordre dans le groupe : 0 vidéo avant la prise, 1 médicament, 2 vidéo après, 3 vidéo « je me sens bloqué(e) ». */
  ordre: number
  titre: string
  etat: EtatLigne
  detail: string
  prise?: PrisePrevue
  tache?: TacheVideo
}

export type Periode = 'passe' | 'aujourdhui' | 'futur'

export function periode(jour: Date, now: Date): Periode {
  if (memeJour(jour, now)) return 'aujourdhui'
  return debutJour(jour) < debutJour(now) ? 'passe' : 'futur'
}

export function recapJour(e: EtatApp, patient: Patient, jour: Date, now: Date): LigneRecap[] {
  const p = periode(jour, now)
  if (debutJour(jour) < debutJour(new Date(patient.creeLe))) return [] // avant l'inscription : rien à montrer
  // Heure de référence : maintenant pour aujourd'hui, la fin du jour pour le passé, le début du jour pour le futur.
  const ref = p === 'aujourdhui' ? now : p === 'passe' ? ajouterMinutes(debutJour(jour), 24 * 60 - 1) : debutJour(jour)
  const lignes: LigneRecap[] = []
  const horaires = [...patient.horaires].sort()
  const hAprem = horaireApresMidi(patient)
  const groupeAprem = Math.max(0, hAprem ? horaires.indexOf(hAprem) : 1)
  const GROUPE: Record<string, [number, number]> = {
    reveil: [0, 0], pic_matin: [0, 2], fin_dose: [groupeAprem, 0], pic_aprem: [groupeAprem, 2],
  }

  for (const [i, pr] of prisesPrevuesDuJour(e, patient, ref).entries()) {
    const heure = pr.prise && pr.prise.confirmee !== false ? new Date(pr.prise.heure) : pr.prevue
    const etat: EtatLigne = pr.statut === 'faite' ? 'fait' : pr.statut === 'maintenant' ? (p === 'passe' ? 'manque' : 'maintenant') : 'a_venir'
    const detail = etat === 'fait'
      ? (pr.prise?.confirmee === false ? `Pris vers ${fmtHeure(pr.prevue)}` : `Pris à ${fmtHeure(heure)}`)
      : etat === 'manque' ? 'Pas noté' : etat === 'maintenant' ? "C'est l'heure" : 'À venir'
    // Prise faite : on affiche l'heure réelle (celle de « C'est fait ») ; sinon l'heure prévue.
    lignes.push({ id: pr.id, type: 'prise', heure: etat === 'fait' ? heure : pr.prevue, tri: heure.getTime(), groupe: i, ordre: 1, titre: 'Médicament', etat, detail, prise: pr })
  }

  for (const t of journee(e, patient, ref).taches) {
    const mesure = t.mesureId ? e.mesures.find((m) => m.id === t.mesureId) : undefined
    const heure = mesure ? new Date(mesure.heure) : t.debut
    // Sans heure connue (« 1 h après la prise »), on la place 1 h après la prise prévue correspondante.
    const prevuePrise = t.moment === 'pic_aprem' && hAprem ? hAprem : horaires[0]
    const tri = heure ? heure.getTime() : ajouterMinutes(aHoraire(prevuePrise ?? '08:00', jour), 60).getTime()
    const etat: EtatLigne = t.statut === 'fait' ? 'fait' : t.statut === 'manquee' ? 'manque'
      : t.statut === 'maintenant' ? (p === 'passe' ? 'manque' : 'maintenant') : 'a_venir'
    const detail = etat === 'fait' ? `Faite à ${fmtHeure(heure!)}` : etat === 'manque' ? 'Pas faite'
      : etat === 'maintenant' ? 'À faire maintenant' : t.debut && t.statut === 'a_venir' ? `À partir de ${fmtHeure(t.debut)}` : '1 h après la prise'
    lignes.push({ id: t.id, type: 'video', heure: etat === 'fait' ? heure : t.debut, tri, groupe: GROUPE[t.moment]?.[0] ?? 0, ordre: GROUPE[t.moment]?.[1] ?? 3, titre: `Vidéo · ${LIBELLES_MOMENT[t.moment]}`, etat, detail, tache: t })
  }

  // Vidéos « je me sens bloqué(e) » faites ce jour-là.
  for (const m of e.mesures) {
    if (m.patientId !== patient.id || m.moment !== 'demande' || !memeJour(new Date(m.heure), jour)) continue
    const heure = new Date(m.heure)
    // Rattachée à la dernière prise prévue avant la vidéo.
    const hh = `${String(heure.getHours()).padStart(2, '0')}:${String(heure.getMinutes()).padStart(2, '0')}`
    const groupe = Math.max(0, horaires.filter((h) => h <= hh).length - 1)
    lignes.push({ id: m.id, type: 'video', heure, tri: heure.getTime(), groupe, ordre: 3, titre: `Vidéo · ${LIBELLES_MOMENT.demande}`, etat: 'fait', detail: `Faite à ${fmtHeure(heure)}` })
  }

  // Un jour passé n'a plus rien « à venir » : ce qui n'a pas été fait est manqué.
  if (p === 'passe') {
    for (const l of lignes) {
      if (l.etat !== 'a_venir') continue
      l.etat = 'manque'
      l.detail = l.type === 'prise' ? 'Pas noté' : 'Pas faite'
    }
  }
  return lignes.sort((a, b) => a.groupe - b.groupe || a.ordre - b.ordre || a.tri - b.tri)
}

/** Résumé d'un jour pour le calendrier. */
export type BilanJour = 'complet' | 'incomplet' | 'prevu' | 'rien'

export function bilanJour(e: EtatApp, patient: Patient, jour: Date, now: Date): BilanJour {
  const lignes = recapJour(e, patient, jour, now)
  if (periode(jour, now) === 'futur') return lignes.some((l) => l.type === 'video') ? 'prevu' : 'rien'
  const attendues = lignes.filter((l) => l.etat !== 'a_venir' && l.etat !== 'maintenant')
  if (!attendues.length) return 'rien'
  return attendues.every((l) => l.etat === 'fait') ? 'complet' : 'incomplet'
}
