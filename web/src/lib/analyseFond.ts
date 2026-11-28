// Analyse d'un test vidéo en arrière-plan, hors de l'écran du test : la patiente peut aller ailleurs (boutique)
// pendant que le modèle travaille, l'analyse continue. À la fin, la mesure est enregistrée (le médecin la voit
// tout de suite, données partagées) et les nénuphars sont crédités.
// Tant que l'app reste ouverte (navigation dans l'app, sans recharger la page), rien n'est perdu.

import { useSyncExternalStore } from 'react'
import type { Moment, Patient } from '../types'
import { analyser, MODELE_REEL } from '../model'
import type { EnregistrementMain } from '../model'
import { ecartHeurePrevue } from './protocole'
import { ajouterMesure, lireEtat, maintenant, minutesDepuisDernierePrise, uid } from './store'
import { gagnerNenuphars } from './boutique'

export type EtatAnalyse =
  | { statut: 'aucune' }
  | { statut: 'en_cours'; gain: number }
  | { statut: 'fini'; gain: number; mesureId: string }
  | { statut: 'qualite' } // main mal vue : il faut recommencer
  | { statut: 'erreur' }

let etat: EtatAnalyse = { statut: 'aucune' }
const abonnes = new Set<() => void>()

function changer(e: EtatAnalyse) {
  etat = e
  abonnes.forEach((f) => f())
}

export function useAnalyse(): EtatAnalyse {
  return useSyncExternalStore((f) => { abonnes.add(f); return () => { abonnes.delete(f) } }, () => etat)
}

export function lireAnalyse(): EtatAnalyse {
  return etat
}

/** Le résultat a été vu : on n'en parle plus. */
export function oublierAnalyse() {
  if (etat.statut !== 'en_cours') changer({ statut: 'aucune' })
}

/** Lance l'analyse et rend la main tout de suite. `gain` : nénuphars gagnés pendant le test, crédités à la fin. */
export function lancerAnalyse(p: { patient: Patient; moment: Moment; repas: boolean; enregistrements: EnregistrementMain[]; gain: number }) {
  if (etat.statut === 'en_cours') return
  const now = maintenant()
  const minutes = minutesDepuisDernierePrise(lireEtat(), p.patient.id, now)
  changer({ statut: 'en_cours', gain: p.gain })
  void (async () => {
    try {
      const r = await analyser(p.enregistrements, { moment: p.moment, minutesDepuisPrise: minutes, repas: p.repas })
      if (r.confiance < 0.5) { changer({ statut: 'qualite' }); return }
      const id = uid()
      ajouterMesure({
        id, patientId: p.patient.id, heure: now.toISOString(), moment: p.moment, minutesDepuisPrise: minutes, repas: p.repas,
        score: Math.round(r.score * 10) / 10, confiance: r.confiance, mouvementsInvolontaires: r.mouvementsInvolontaires,
        details: r.details, parMain: r.parMain, source: MODELE_REEL ? 'modele' : 'simule',
        ecartPrevuMin: ecartHeurePrevue(lireEtat(), p.patient, p.moment, now),
      })
      gagnerNenuphars(p.gain)
      changer({ statut: 'fini', gain: p.gain, mesureId: id })
    } catch {
      changer({ statut: 'erreur' })
    }
    // La vidéo n'est ni stockée ni envoyée : les Blob sont libérés avec `p`.
  })()
}
