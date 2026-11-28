import { useEffect } from 'react'
import { phaseADeclencher } from '../lib/alertes'
import { ajouterPhase, lireEtat, useEtat, useMaintenant } from '../lib/store'

/** Vérifie en continu les déclencheurs automatiques et crée les phases intensives nécessaires. */
export function Declencheurs() {
  const e = useEtat()
  const now = useMaintenant()
  useEffect(() => {
    for (const p of e.patients) {
      const phase = phaseADeclencher(lireEtat(), p, now)
      if (phase && !lireEtat().phases.some((x) => x.id === phase.id)) ajouterPhase(phase)
    }
  }, [e, now])
  return null
}
