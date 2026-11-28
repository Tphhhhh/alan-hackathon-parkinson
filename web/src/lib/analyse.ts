// Calculs pour l'interface soignant et le rapport d'une page.

import type { EtatApp, Mesure, Moment, Patient } from '../types'
import { horaireApresMidi, horsHoraire, phaseDuJour } from './protocole'
import { sessions } from './alertes'
import { aHoraire, ajouterJours, cleJour, debutJour, fmtDuree, memeJour, MINUTE } from './temps'

const moyenne = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const fr = (x: number) => (Math.round(x * 10) / 10).toLocaleString('fr-FR')

export function mesuresPatient(e: EtatApp, patientId: string): Mesure[] {
  return e.mesures.filter((m) => m.patientId === patientId).sort((a, b) => a.heure.localeCompare(b.heure))
}

/** Jours passés en phase intensive qui ont au moins 2 vidéos, du plus récent au plus ancien. */
export function joursIntensifs(e: EtatApp, patient: Patient, now: Date): Date[] {
  const jours = new Map<string, Date>()
  for (const m of mesuresPatient(e, patient.id)) {
    const d = new Date(m.heure)
    if (d > now) continue
    if (phaseDuJour(e, patient, d).phase !== 'intensive') continue
    jours.set(cleJour(d), debutJour(d))
  }
  return [...jours.values()]
    .filter((j) => mesuresPatient(e, patient.id).filter((m) => memeJour(new Date(m.heure), j)).length >= 2)
    .sort((a, b) => b.getTime() - a.getTime())
}

export function mesuresDuJour(e: EtatApp, patientId: string, jour: Date): Mesure[] {
  return mesuresPatient(e, patientId).filter((m) => memeJour(new Date(m.heure), jour))
}

export interface Constat {
  titre: string
  texte: string
  important: boolean
}

function moyenneMoment(ms: Mesure[], moment: Moment, filtre?: (m: Mesure) => boolean): number | null {
  return moyenne(ms.filter((m) => m.moment === moment && (!filtre || filtre(m))).map((m) => m.score))
}

/** Phrases-clés sur les derniers jours intensifs (au plus 7). */
export function constats(e: EtatApp, patient: Patient, now: Date): Constat[] {
  const res: Constat[] = []
  const jours = joursIntensifs(e, patient, now).slice(0, 7)
  // Les vidéos filmées trop loin de leur heure prévue ne comptent pas dans les moyennes.
  const ms = jours.flatMap((j) => mesuresDuJour(e, patient.id, j)).filter((m) => !horsHoraire(m))
  const reveil = moyenneMoment(ms, 'reveil')
  const picMatin = moyenneMoment(ms, 'pic_matin', (m) => !m.repas)
  const finDose = moyenneMoment(ms, 'fin_dose')
  const hAprem = horaireApresMidi(patient)
  const horairesTries = [...patient.horaires].sort()
  const hPrecedente = hAprem ? horairesTries[horairesTries.indexOf(hAprem) - 1] : undefined

  if (reveil !== null && picMatin !== null) {
    res.push({ important: false, titre: 'Réponse à la 1re prise',
      texte: `Le score passe de ${fr(reveil)} au réveil à ${fr(picMatin)} 1 h à 1 h 30 après la 1re prise (amélioration de ${fr(reveil - picMatin)} point).` })
  }

  if (finDose !== null && reveil !== null && hAprem) {
    const epuise = finDose >= reveil - 0.5
    res.push({ important: epuise, titre: 'Fin de dose',
      texte: epuise
        ? `Juste avant la prise de ${hAprem}, le score remonte à ${fr(finDose)}, presque le niveau du réveil (${fr(reveil)}) : l'effet de la prise${hPrecedente ? ` de ${hPrecedente}` : ''} s'épuise avant la prise suivante.`
        : `Juste avant la prise de ${hAprem}, le score reste à ${fr(finDose)}, loin du niveau du réveil (${fr(reveil)}) : l'effet tient jusqu'à la prise suivante.` })
  }

  const demandes = ms.filter((m) => m.moment === 'demande' && m.minutesDepuisPrise !== null)
  if (demandes.length >= 2) {
    const delais = demandes.map((m) => m.minutesDepuisPrise!).sort((a, b) => a - b)
    const median = delais[Math.floor(delais.length / 2)]
    res.push({ important: true, titre: 'Blocages ressentis',
      texte: `${demandes.length} vidéos « je me sens bloqué(e) », en médiane ${fmtDuree(median)} après la dernière prise : c'est l'heure où l'effet s'épuise.` })
  }

  const picsAvecRepas = moyenne(ms.filter((m) => (m.moment === 'pic_matin' || m.moment === 'pic_aprem') && m.repas).map((m) => m.score))
  const picsSansRepas = moyenne(ms.filter((m) => (m.moment === 'pic_matin' || m.moment === 'pic_aprem') && !m.repas).map((m) => m.score))
  if (picsAvecRepas !== null && picsSansRepas !== null && picsAvecRepas - picsSansRepas >= 0.4) {
    res.push({ important: false, titre: 'Repas',
      texte: `Après un repas, la prise améliore moins : score au pic de ${fr(picsAvecRepas)} contre ${fr(picsSansRepas)} à jeun.` })
  }

  const s = sessions(e, patient.id, now).filter((x) => x.ecart !== null)
  if (s.length >= 5) {
    const debut = moyenne(s.slice(0, 3).map((x) => x.avant!))!
    const fin = moyenne(s.slice(-3).map((x) => x.avant!))!
    const semaines = Math.max(1, Math.round((s[s.length - 1].jour.getTime() - s[0].jour.getTime()) / (7 * 24 * 60 * MINUTE)))
    if (Math.abs(fin - debut) >= 0.3) {
      res.push({ important: fin - debut >= 0.5, titre: 'Tendance',
        texte: `En ${semaines} semaines, le score au réveil est passé de ${fr(debut)} à ${fr(fin)}${fin > debut ? ' (dégradation)' : ' (amélioration)'}.` })
    } else {
      res.push({ important: false, titre: 'Tendance',
        texte: `Score au réveil stable sur ${semaines} semaines (autour de ${fr(fin)}).` })
    }
  }

  return res
}

export interface LigneDose {
  horaire: string
  prises: number
  prevues: number
  retardMoyenMin: number | null
}

/** Observance et retard moyen par horaire prévu, sur les `nbJours` derniers jours. */
export function tableauDoses(e: EtatApp, patient: Patient, now: Date, nbJours = 7): LigneDose[] {
  const jours = Array.from({ length: nbJours }, (_, i) => ajouterJours(debutJour(now), -i - 1))
  return [...patient.horaires].sort().map((h) => {
    const retards: number[] = []
    for (const j of jours) {
      const prevue = aHoraire(h, j)
      const p = e.prises.find((x) => x.patientId === patient.id &&
        Math.abs(new Date(x.heure).getTime() - prevue.getTime()) <= 120 * MINUTE)
      if (p) retards.push((new Date(p.heure).getTime() - prevue.getTime()) / MINUTE)
    }
    const r = moyenne(retards)
    return { horaire: h, prises: retards.length, prevues: jours.length, retardMoyenMin: r === null ? null : Math.round(r) }
  })
}

/** Moyenne par moment sur les jours intensifs, pour la « journée type » du rapport. */
export function journeeType(e: EtatApp, patient: Patient, now: Date): { moment: Moment; heure: number; score: number }[] {
  const jours = joursIntensifs(e, patient, now).slice(0, 7)
  // Les vidéos filmées trop loin de leur heure prévue ne comptent pas dans les moyennes.
  const ms = jours.flatMap((j) => mesuresDuJour(e, patient.id, j)).filter((m) => !horsHoraire(m))
  const moments: Moment[] = ['reveil', 'pic_matin', 'fin_dose', 'pic_aprem']
  const res: { moment: Moment; heure: number; score: number }[] = []
  for (const mo of moments) {
    const xs = ms.filter((m) => m.moment === mo)
    if (!xs.length) continue
    const heure = moyenne(xs.map((m) => new Date(m.heure).getHours() + new Date(m.heure).getMinutes() / 60))!
    res.push({ moment: mo, heure, score: Math.round(moyenne(xs.map((m) => m.score))! * 10) / 10 })
  }
  return res
}
