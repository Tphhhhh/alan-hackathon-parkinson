// Score SIMULÉ, en attendant le vrai modèle.
// Il n'analyse pas la vidéo : il renvoie un score plausible selon le temps écoulé depuis la prise.

import type { AnalyseurVideo } from './contrat'
import { aleatoire, borner, detailsDepuisScore, PROFIL_GENERIQUE, severite } from '../lib/courbe'

export const analyserSimule: AnalyseurVideo = async (enregistrements, contexte) => {
  await new Promise((r) => setTimeout(r, 1500)) // le temps d'une vraie analyse
  const alea = aleatoire(Date.now())
  const base = severite(contexte.minutesDepuisPrise, PROFIL_GENERIQUE, contexte.repas)
  const score = borner(base + (alea() - 0.5) * 0.4)
  const parMain: Partial<Record<'droite' | 'gauche', number>> = {}
  for (const e of enregistrements) parMain[e.main] = borner(score + (alea() - 0.5) * 0.4)
  return {
    score,
    confiance: Math.round((0.8 + alea() * 0.18) * 100) / 100,
    mouvementsInvolontaires: false,
    details: detailsDepuisScore(score, alea),
    parMain,
  }
}
