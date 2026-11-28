// Types partagés par l'interface patient et l'interface soignant.

/** Moment du test vidéo dans la journée. */
export type Moment =
  | 'reveil' // au réveil, avant la 1re prise (OFF du matin)
  | 'pic_matin' // 1 h à 1 h 30 après la 1re prise (pic ON)
  | 'fin_dose' // juste avant la prise de l'après-midi (fin de dose)
  | 'pic_aprem' // 1 h à 1 h 30 après cette prise (deuxième pic ON)
  | 'demande' // le patient se sent bloqué et se filme de lui-même

export type Phase = 'intensive' | 'entretien'

export interface Medicament {
  nom: string
  dose: string
}

export interface Patient {
  id: string
  /** Code donné par le soignant pour relier l'app du patient. */
  code: string
  prenom: string
  nom: string
  anneeNaissance: number
  anneeDiagnostic: number
  traitement: Medicament[]
  /** Horaires prévus des prises de lévodopa, au format "HH:MM". */
  horaires: string[]
  /** Date du prochain rendez-vous chez le neurologue (ISO), ou null. */
  prochainRdv: string | null
  /** Jours de vidéo en phase d'entretien (0 = dimanche, 1 = lundi…). */
  joursEntretien: number[]
  /** Dates des changements de traitement (ISO). */
  changementsTraitement: string[]
  creeLe: string
}

/** Phase intensive lancée à la main ou déclenchée automatiquement.
 *  Les phases liées au rendez-vous et aux changements de traitement sont calculées, pas stockées. */
export interface PhaseIntensive {
  id: string
  patientId: string
  debut: string
  fin: string
  raison: string
  type: 'manuelle' | 'automatique'
}

export interface Prise {
  id: string
  patientId: string
  heure: string
}

export interface Mesure {
  id: string
  patientId: string
  heure: string
  moment: Moment
  /** Minutes écoulées depuis la dernière prise, null si aucune prise dans les 8 h. */
  minutesDepuisPrise: number | null
  /** Repas dans l'heure précédente. */
  repas: boolean
  /** Score de sévérité de 0 (normal) à 4 (sévère), échelle de l'item 3.4 du MDS-UPDRS. */
  score: number
  confiance: number
  mouvementsInvolontaires: boolean
  details: Record<string, number>
  source: 'modele' | 'simule'
}

export interface Signalement {
  id: string
  patientId: string
  heure: string
  type: 'chute' | 'changement' | 'autre'
  texte: string
}

export interface EtatApp {
  version: 1
  patients: Patient[]
  prises: Prise[]
  mesures: Mesure[]
  signalements: Signalement[]
  phases: PhaseIntensive[]
  /** Identifiants des rappels déjà notifiés, pour ne pas notifier deux fois. */
  notifies: string[]
  /** Décalage de l'horloge de démo, en minutes. */
  decalageMinutes: number
  /** Patient connecté dans l'interface patient. */
  patientConnecte: string | null
}
