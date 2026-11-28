// Gamification : chaque pincée réussie pendant le test rapporte un nénuphar (10 par main, 20 par test),
// et les nénuphars achètent des tenues pour la grenouille. Les images sont dans public/skins/.

import type { Boutique, EtatApp } from '../types'
import { lireEtat, modifier, useEtat } from './store'

/** `nom` : affiché dans la boutique (la démo est en anglais). */
export interface Tenue { id: string; nom: string; prix: number }

/** Rangées par prix : la première tenue s'achète après un ou deux tests. */
export const TENUES: Tenue[] = [
  { id: 'classique', nom: 'Classic', prix: 0 },
  { id: 'tropical', nom: 'Tropical', prix: 20 },
  { id: 'hiver', nom: 'Winter', prix: 30 },
  { id: 'explorateur', nom: 'Explorer', prix: 40 },
  { id: 'bonbon', nom: 'Candy', prix: 50 },
  { id: 'ninja', nom: 'Ninja', prix: 60 },
  { id: 'magicien', nom: 'Wizard', prix: 80 },
  { id: 'roi', nom: 'King', prix: 100 },
]

export const imageTenue = (id: string) => `/skins/${id}.webp`
/** Le nénuphar entier, utilisé comme pièce (compteur, prix, envol pendant le test). */
export const IMAGE_NENUPHAR = '/nenuphar/0.webp'
/** Nénuphars gagnés par main : un par pincée, jusqu'à la 10e (le test s'arrête là). */
export const NENUPHARS_PAR_MAIN = 10

/** La patiente de démo a déjà quelques semaines de tests derrière elle : de quoi acheter une première tenue. */
const DEPART: Boutique = { nenuphars: 30, achetes: ['classique'], porte: 'classique' }

export function boutique(e: EtatApp): Boutique {
  return e.boutique ?? DEPART
}

export function useBoutique(): Boutique {
  return boutique(useEtat())
}

export function gagnerNenuphars(n: number) {
  if (n <= 0) return
  modifier((e) => ({ ...e, boutique: { ...boutique(e), nenuphars: boutique(e).nenuphars + n } }))
}

/** Achète la tenue et la met tout de suite. Renvoie false si elle est déjà achetée ou trop chère. */
export function acheterTenue(id: string): boolean {
  const t = TENUES.find((x) => x.id === id)
  const b = boutique(lireEtat())
  if (!t || b.achetes.includes(id) || b.nenuphars < t.prix) return false
  modifier((e) => ({ ...e, boutique: { nenuphars: b.nenuphars - t.prix, achetes: [...b.achetes, id], porte: id } }))
  return true
}

export function porterTenue(id: string) {
  modifier((e) => (boutique(e).achetes.includes(id) ? { ...e, boutique: { ...boutique(e), porte: id } } : e))
}
