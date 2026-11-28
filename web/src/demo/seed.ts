// Données de démonstration : 3 patients avec plusieurs semaines d'historique.
// Elles sont recréées par le bouton « Réinitialiser la démo ».

import type { EtatApp, Mesure, Moment, Patient, Prise, Signalement } from '../types'
import { aleatoire, borner, detailsDepuisScore, severite } from '../lib/courbe'
import type { ProfilEffet } from '../lib/courbe'
import { aHoraire, ajouterJours, ajouterMinutes, debutJour, MINUTE } from '../lib/temps'

interface Config {
  patient: Patient
  joursHistorique: number
  /** Profil au début et à la fin de l'historique (la maladie évolue entre les deux). */
  profilDebut: ProfilEffet
  profilFin: ProfilEffet
  /** Jours (relatifs à aujourd'hui, négatifs) en phase intensive. */
  joursIntensifs: number[]
  /** Vidéos « je me sens bloqué(e) » : [jour relatif, minutes après la prise de l'après-midi]. */
  demandes: [number, number][]
  graine: number
}

function interpoler(a: ProfilEffet, b: ProfilEffet, t: number): ProfilEffet {
  const l = (x: number, y: number) => x + (y - x) * t
  return { off: l(a.off, b.off), on: l(a.on, b.on), delaiMin: l(a.delaiMin, b.delaiMin), dureeEffetMin: l(a.dureeEffetMin, b.dureeEffetMin) }
}

function generer(c: Config, maintenant: Date) {
  const alea = aleatoire(c.graine)
  const bruit = (amp: number) => (alea() - 0.5) * 2 * amp
  const prises: Prise[] = []
  const mesures: Mesure[] = []
  const aujourdhui = debutJour(maintenant)
  const horaires = [...c.patient.horaires].sort()
  const hAprem = horaires.find((h) => h >= '13:00' && h < '19:00') ?? horaires[1]
  let n = 0

  for (let j = -c.joursHistorique; j <= -1; j++) {
    const jour = ajouterJours(aujourdhui, j)
    const profil = interpoler(c.profilDebut, c.profilFin, (j + c.joursHistorique) / c.joursHistorique)
    const prisesJour: Date[] = horaires.map((h, i) => {
      // Quelques prises en retard, surtout l'après-midi.
      const retard = bruit(12) + (alea() < 0.12 && i > 0 ? 35 : 0)
      return ajouterMinutes(aHoraire(h, jour), Math.round(retard))
    })
    prisesJour.forEach((d) => prises.push({ id: `${c.patient.id}-p${n++}`, patientId: c.patient.id, heure: d.toISOString() }))

    const derniere = (t: Date) => {
      const avant = prisesJour.filter((p) => p <= t)
      return avant.length ? Math.round((t.getTime() - avant[avant.length - 1].getTime()) / MINUTE) : null
    }
    const mesurer = (moment: Moment, t: Date, repas = false, involontaires = false) => {
      const min = derniere(t)
      const score = borner(severite(min, profil, repas) + bruit(0.15))
      mesures.push({
        id: `${c.patient.id}-m${n++}`, patientId: c.patient.id, heure: t.toISOString(), moment,
        minutesDepuisPrise: min, repas, score, confiance: Math.round((0.82 + alea() * 0.15) * 100) / 100,
        mouvementsInvolontaires: involontaires, details: detailsDepuisScore(score, alea), source: 'simule',
      })
    }

    const intensif = c.joursIntensifs.includes(j)
    const jourVideo = intensif || c.patient.joursEntretien.includes(jour.getDay())
    if (jourVideo) {
      mesurer('reveil', ajouterMinutes(prisesJour[0], -25 - Math.round(alea() * 20)))
      mesurer('pic_matin', ajouterMinutes(prisesJour[0], 65 + Math.round(alea() * 20)))
    }
    if (intensif) {
      const iAprem = horaires.indexOf(hAprem)
      const priseAprem = prisesJour[iAprem]
      mesurer('fin_dose', ajouterMinutes(priseAprem, -10 - Math.round(alea() * 15)))
      mesurer('pic_aprem', ajouterMinutes(priseAprem, 65 + Math.round(alea() * 20)), alea() < 0.35)
    }
    for (const [jr, minApres] of c.demandes) {
      if (jr !== j) continue
      const iPrec = Math.max(0, horaires.indexOf(hAprem) - 1)
      mesurer('demande', ajouterMinutes(prisesJour[iPrec], minApres + Math.round(bruit(10))))
    }
  }
  return { prises, mesures }
}

export function creerEtatDemo(maintenant: Date): EtatApp {
  const aujourdhui = debutJour(maintenant)
  const rdvJean = ajouterJours(aujourdhui, 4)
  rdvJean.setHours(10, 30, 0, 0)

  const jean: Patient = {
    id: 'jean-martin', code: 'JM4K2P', prenom: 'Jean', nom: 'Martin', anneeNaissance: 1959, anneeDiagnostic: 2019,
    traitement: [{ nom: 'Modopar (lévodopa/bensérazide)', dose: '125 mg × 4 par jour' }, { nom: 'Azilect (rasagiline)', dose: '1 mg le matin' }],
    horaires: ['08:00', '12:00', '16:00', '20:00'], prochainRdv: rdvJean.toISOString(), joursEntretien: [1, 3, 5],
    changementsTraitement: [], creeLe: ajouterJours(aujourdhui, -36).toISOString(),
  }
  const marie: Patient = {
    id: 'marie-dubois', code: 'MD7Q3X', prenom: 'Marie', nom: 'Dubois', anneeNaissance: 1954, anneeDiagnostic: 2021,
    traitement: [{ nom: 'Sinemet (lévodopa/carbidopa)', dose: '100 mg × 3 par jour' }],
    horaires: ['08:00', '13:00', '19:00'], prochainRdv: ajouterJours(aujourdhui, 75).toISOString(), joursEntretien: [2, 4],
    changementsTraitement: [], creeLe: ajouterJours(aujourdhui, -29).toISOString(),
  }
  const paul: Patient = {
    id: 'paul-lefevre', code: 'PL9T5R', prenom: 'Paul', nom: 'Lefèvre', anneeNaissance: 1963, anneeDiagnostic: 2016,
    traitement: [{ nom: 'Modopar (lévodopa/bensérazide)', dose: '125 mg × 5 par jour' }, { nom: 'Ropinirole LP', dose: '8 mg le soir' }],
    horaires: ['07:00', '10:00', '13:00', '16:00', '19:00'], prochainRdv: ajouterJours(aujourdhui, 48).toISOString(),
    joursEntretien: [1, 4], changementsTraitement: [], creeLe: ajouterJours(aujourdhui, -29).toISOString(),
  }

  // Jean : l'effet de chaque prise raccourcit et le réveil se dégrade. Phase intensive avant son rendez-vous.
  const dJean = generer({
    patient: jean, joursHistorique: 35, graine: 11,
    profilDebut: { off: 1.9, on: 0.8, delaiMin: 40, dureeEffetMin: 230 },
    profilFin: { off: 2.75, on: 1.5, delaiMin: 40, dureeEffetMin: 150 },
    joursIntensifs: [-3, -2, -1],
    demandes: [[-20, 200], [-6, 175], [-4, 170], [-3, 185], [-2, 175], [-1, 165]],
  }, maintenant)
  // Marie : stable, bonne réponse.
  const dMarie = generer({
    patient: marie, joursHistorique: 28, graine: 23,
    profilDebut: { off: 1.4, on: 0.5, delaiMin: 40, dureeEffetMin: 260 },
    profilFin: { off: 1.5, on: 0.6, delaiMin: 40, dureeEffetMin: 250 },
    joursIntensifs: [], demandes: [],
  }, maintenant)
  // Paul : stade plus avancé, une chute signalée hier.
  const dPaul = generer({
    patient: paul, joursHistorique: 28, graine: 37,
    profilDebut: { off: 2.7, on: 1.2, delaiMin: 45, dureeEffetMin: 150 },
    profilFin: { off: 2.8, on: 1.3, delaiMin: 45, dureeEffetMin: 140 },
    joursIntensifs: [], demandes: [[-9, 150]],
  }, maintenant)

  const hier = ajouterJours(aujourdhui, -1)
  hier.setHours(18, 10, 0, 0)
  const signalements: Signalement[] = [
    { id: 'sig-paul-1', patientId: 'paul-lefevre', heure: hier.toISOString(), type: 'chute',
      texte: "Chute dans la cuisine en fin d'après-midi, sans blessure (signalé par son épouse)" },
  ]

  return {
    version: 1,
    patients: [jean, marie, paul],
    prises: [...dJean.prises, ...dMarie.prises, ...dPaul.prises],
    mesures: [...dJean.mesures, ...dMarie.mesures, ...dPaul.mesures],
    signalements,
    phases: [],
    notifies: [],
    decalageMinutes: 0,
    patientConnecte: null,
  }
}
