// Protocole de tournage (voir CONTEXTE.md) : quelle phase, quelles vidéos aujourd'hui, et quand.

import type { EtatApp, Mesure, Moment, Patient, Phase, Prise } from '../types'
import { ajouterJours, ajouterMinutes, aHoraire, cleJour, debutJour, fmtDate, memeJour, MINUTE } from './temps'

export const LIBELLES_MOMENT: Record<Moment, string> = {
  reveil: 'Au réveil',
  // « 1 h » : début de la fenêtre de la vidéo (DELAI_PIC_DEBUT), c'est aussi l'heure du rappel.
  pic_matin: '1 h après la 1re prise',
  fin_dose: "Avant la prise de l'après-midi",
  pic_aprem: "1 h après la prise de l'après-midi",
  demande: 'Je me sens bloqué(e)',
}

/** Libellés vus par le soignant (vocabulaire ON/OFF). */
export const LIBELLES_MOMENT_SOIGNANT: Record<Moment, string> = {
  reveil: 'Réveil (OFF du matin)',
  pic_matin: 'Pic ON matin',
  fin_dose: 'Fin de dose',
  pic_aprem: 'Pic ON après-midi',
  demande: 'À la demande',
}

/** Délais du protocole, en minutes. */
export const DELAI_PIC_DEBUT = 60
export const DELAI_PIC_FIN = 90
export const DELAI_PIC_LIMITE = 150 // au-delà, la vidéo du pic est considérée comme manquée
export const AVANCE_FIN_DOSE = 30 // la vidéo de fin de dose est proposée 30 min avant la prise
export const DUREE_PHASE_JOURS = 7

export interface InfoPhase {
  phase: Phase
  raison: string | null
  /** Dernier jour de la phase intensive (inclus). */
  jusquAu: Date | null
}

/** Phase intensive en cours ce jour-là, ou entretien. */
export function phaseDuJour(e: EtatApp, patient: Patient, jour: Date): InfoPhase {
  const j = debutJour(jour).getTime()
  const fenetres: { debut: Date; fin: Date; raison: string }[] = []

  if (patient.prochainRdv) {
    const rdv = debutJour(new Date(patient.prochainRdv))
    fenetres.push({
      debut: ajouterJours(rdv, -DUREE_PHASE_JOURS),
      fin: rdv,
      raison: `Rendez-vous du ${fmtDate(patient.prochainRdv)}`,
    })
  }
  for (const c of patient.changementsTraitement) {
    const debut = ajouterJours(debutJour(new Date(c)), 14)
    fenetres.push({ debut, fin: ajouterJours(debut, DUREE_PHASE_JOURS), raison: `Changement de traitement du ${fmtDate(c)}` })
  }
  for (const p of e.phases) {
    if (p.patientId !== patient.id) continue
    fenetres.push({ debut: debutJour(new Date(p.debut)), fin: debutJour(new Date(p.fin)), raison: p.raison })
  }

  const active = fenetres.find((f) => f.debut.getTime() <= j && j < f.fin.getTime())
  if (active) return { phase: 'intensive', raison: active.raison, jusquAu: ajouterJours(active.fin, -1) }
  return { phase: 'entretien', raison: null, jusquAu: null }
}

export function estJourVideo(e: EtatApp, patient: Patient, jour: Date): boolean {
  return phaseDuJour(e, patient, jour).phase === 'intensive' || patient.joursEntretien.includes(jour.getDay())
}

export function prisesDuJour(e: EtatApp, patientId: string, jour: Date): Prise[] {
  return e.prises
    .filter((p) => p.patientId === patientId && memeJour(new Date(p.heure), jour))
    .sort((a, b) => a.heure.localeCompare(b.heure))
}

/** Horaire prévu de la prise de l'après-midi : la 1re entre 13 h et 19 h, sinon la 2e prise. */
export function horaireApresMidi(patient: Patient): string | null {
  const tries = [...patient.horaires].sort()
  const h = tries.find((x) => x >= '13:00' && x < '19:00')
  return h ?? tries[1] ?? null
}

export type StatutTache = 'fait' | 'maintenant' | 'a_venir' | 'attente_prise' | 'manquee'

export interface TacheVideo {
  id: string
  moment: Moment
  statut: StatutTache
  /** Début de la fenêtre où filmer. */
  debut: Date | null
  /** Fin conseillée de la fenêtre. */
  finConseillee: Date | null
  /** Texte court qui explique quand filmer. */
  quand: string
  mesureId?: string
}

export interface Journee {
  info: InfoPhase
  jourVideo: boolean
  taches: TacheVideo[]
  prochainePrise: Date | null
}

function fenetrePic(prise: Date, now: Date): Pick<TacheVideo, 'statut' | 'debut' | 'finConseillee'> {
  const debut = ajouterMinutes(prise, DELAI_PIC_DEBUT)
  const finConseillee = ajouterMinutes(prise, DELAI_PIC_FIN)
  const limite = ajouterMinutes(prise, DELAI_PIC_LIMITE)
  const statut: StatutTache = now < debut ? 'a_venir' : now <= limite ? 'maintenant' : 'manquee'
  return { statut, debut, finConseillee }
}

/** Les vidéos attendues aujourd'hui et leur état, à partir des prises enregistrées. */
export function journee(e: EtatApp, patient: Patient, now: Date): Journee {
  const info = phaseDuJour(e, patient, now)
  const jourVideo = info.phase === 'intensive' || patient.joursEntretien.includes(now.getDay())
  const jour = debutJour(now)
  const prises = prisesDuJour(e, patient.id, now)
  const mesures = e.mesures.filter((m) => m.patientId === patient.id && memeJour(new Date(m.heure), now))
  const mesureDe = (moment: Moment) => mesures.find((m) => m.moment === moment)
  const premiere = prises[0] ? new Date(prises[0].heure) : null
  const idDe = (moment: Moment) => `${patient.id}-${cleJour(now)}-${moment}`

  const horairesDuJour = [...patient.horaires].sort().map((h) => aHoraire(h, now))
  const prochainePrise = horairesDuJour.find((h) => h.getTime() > now.getTime() - 15 * MINUTE &&
    !prises.some((p) => Math.abs(new Date(p.heure).getTime() - h.getTime()) < 90 * MINUTE)) ?? null

  const taches: TacheVideo[] = []
  if (!jourVideo) return { info, jourVideo, taches, prochainePrise }

  // 1. Au réveil, avant la 1re prise
  {
    const m = mesureDe('reveil')
    const debut = new Date(jour)
    debut.setHours(5, 0, 0, 0)
    const statut: StatutTache = m ? 'fait' : premiere ? 'manquee' : now >= debut ? 'maintenant' : 'a_venir'
    taches.push({ id: idDe('reveil'), moment: 'reveil', statut, debut, finConseillee: horairesDuJour[0] ?? null,
      quand: 'Dès le réveil, avant de prendre votre 1er médicament', mesureId: m?.id })
  }

  // 2. 1 h à 1 h 30 après la 1re prise
  {
    const m = mesureDe('pic_matin')
    const base = { id: idDe('pic_matin'), moment: 'pic_matin' as const, mesureId: m?.id }
    if (m) taches.push({ ...base, statut: 'fait', debut: null, finConseillee: null, quand: 'Fait' })
    else if (!premiere) taches.push({ ...base, statut: 'attente_prise', debut: null, finConseillee: null,
      quand: '1 h à 1 h 30 après votre 1re prise' })
    else taches.push({ ...base, ...fenetrePic(premiere, now), quand: '1 h à 1 h 30 après votre 1re prise' })
  }

  if (info.phase === 'intensive') {
    const hAprem = horaireApresMidi(patient)
    if (hAprem) {
      const prevue = aHoraire(hAprem, now)
      const priseAprem = prises.find((p, i) => i > 0 &&
        Math.abs(new Date(p.heure).getTime() - prevue.getTime()) <= 150 * MINUTE)
      const heurePriseAprem = priseAprem ? new Date(priseAprem.heure) : null

      // 3. Juste avant la prise de l'après-midi
      const mFin = mesureDe('fin_dose')
      const debutFin = ajouterMinutes(prevue, -AVANCE_FIN_DOSE)
      const statutFin: StatutTache = mFin ? 'fait' : heurePriseAprem ? 'manquee' : now >= debutFin ? 'maintenant' : 'a_venir'
      taches.push({ id: idDe('fin_dose'), moment: 'fin_dose', statut: statutFin, debut: debutFin, finConseillee: prevue,
        quand: `Juste avant votre prise de ${hAprem}`, mesureId: mFin?.id })

      // 4. 1 h à 1 h 30 après cette prise
      const mPic = mesureDe('pic_aprem')
      const base = { id: idDe('pic_aprem'), moment: 'pic_aprem' as const, mesureId: mPic?.id,
        quand: `1 h à 1 h 30 après votre prise de ${hAprem}` }
      if (mPic) taches.push({ ...base, statut: 'fait', debut: null, finConseillee: null })
      else if (!heurePriseAprem) taches.push({ ...base, statut: 'attente_prise', debut: null, finConseillee: null })
      else taches.push({ ...base, ...fenetrePic(heurePriseAprem, now) })
    }
  }

  return { info, jourVideo, taches, prochainePrise }
}

// ---------------------------------------------------------------------------
// Écart à l'heure prévue. Le patient peut filmer à tout moment ; une vidéo trop loin de sa fenêtre
// ne mesure plus la même chose (par exemple « 1 h après la prise » filmée avant que le médicament agisse).
// Elle reste affichée au soignant, mais elle est exclue des moyennes et des alertes.

/** Au-delà de cet écart (en minutes), la vidéo est « hors horaire ». */
export const TOLERANCE_ECART_MIN = 15

/** Écart (minutes) entre l'heure de la vidéo et sa fenêtre prévue : < 0 trop tôt, > 0 trop tard, 0 dans la fenêtre. */
export function ecartHeurePrevue(e: EtatApp, patient: Patient, moment: Moment, heure: Date): number | null {
  if (moment === 'demande') return null
  const ecart = (debut: Date, fin: Date) => {
    if (heure < debut) return -Math.round((debut.getTime() - heure.getTime()) / MINUTE)
    if (heure > fin) return Math.round((heure.getTime() - fin.getTime()) / MINUTE)
    return 0
  }
  const prises = prisesDuJour(e, patient.id, heure).filter((p) => new Date(p.heure) <= heure)
  const horaires = [...patient.horaires].sort()

  if (moment === 'reveil') {
    // Avant la 1re prise : si une prise a déjà eu lieu, la vidéo est trop tardive.
    const debut = debutJour(heure)
    debut.setHours(5, 0, 0, 0)
    const fin = prises[0] ? new Date(prises[0].heure) : horaires[0] ? aHoraire(horaires[0], heure) : heure
    return ecart(debut, fin)
  }
  const tache = journee(e, patient, heure).taches.find((t) => t.moment === moment)
  if (tache?.debut && tache.finConseillee) return ecart(tache.debut, tache.finConseillee)
  // Vidéo « après la prise » filmée alors qu'aucune prise n'est notée : on se base sur l'horaire prévu.
  const h = moment === 'pic_matin' ? horaires[0] : moment === 'pic_aprem' ? horaireApresMidi(patient) : null
  if (!h) return null
  const prise = aHoraire(h, heure)
  return ecart(ajouterMinutes(prise, DELAI_PIC_DEBUT), ajouterMinutes(prise, DELAI_PIC_FIN))
}

/** Vidéo filmée trop loin de son heure prévue : exclue des moyennes et des alertes. */
export function horsHoraire(m: Mesure): boolean {
  return m.ecartPrevuMin != null && Math.abs(m.ecartPrevuMin) > TOLERANCE_ECART_MIN
}

/** « 35 min trop tôt », « 1 h 10 trop tard ». */
export function texteEcart(minutes: number): string {
  const a = Math.abs(minutes)
  const duree = a < 60 ? `${a} min` : `${Math.floor(a / 60)} h${a % 60 ? ` ${String(a % 60).padStart(2, '0')}` : ''}`
  return `${duree} trop ${minutes < 0 ? 'tôt' : 'tard'}`
}
