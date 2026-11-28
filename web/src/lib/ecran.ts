// Taille d'écran : la version téléphone de l'espace patient s'affiche en dessous de 700 px de large.

import { useEffect, useState } from 'react'

const REQUETE_TELEPHONE = '(max-width: 700px)'

/** Vrai sur un écran de téléphone, mis à jour si la fenêtre change de taille. */
export function usePetitEcran(): boolean {
  const [petit, setPetit] = useState(() => window.matchMedia(REQUETE_TELEPHONE).matches)
  useEffect(() => {
    const m = window.matchMedia(REQUETE_TELEPHONE)
    const changer = () => setPetit(m.matches)
    m.addEventListener('change', changer)
    return () => m.removeEventListener('change', changer)
  }, [])
  return petit
}
