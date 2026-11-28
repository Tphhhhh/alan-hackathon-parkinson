import { Link } from 'react-router-dom'
import { allerDemainMatin, avancerHorloge, heureReelle, reinitialiserDemo, useEtat, useMaintenant } from '../lib/store'
import { fmtDateCourte, fmtHeure } from '../lib/temps'

/** Barre noire en haut : horloge de démo pour simuler le temps qui passe pendant le pitch. */
export function DemoBarre() {
  const e = useEtat()
  const now = useMaintenant()
  // Dans le cadre de téléphone (aperçu), la barre est déjà affichée par la page autour : on ne la répète pas.
  if (window.self !== window.top) return null
  return (
    <div className="demo-barre">
      <span className="etiquette">DÉMO</span>
      <span>
        Heure simulée : <strong>{fmtDateCourte(now)} · {fmtHeure(now)}</strong>
        {e.decalageMinutes !== 0 && <> (décalage {e.decalageMinutes > 0 ? '+' : ''}{Math.round(e.decalageMinutes / 6) / 10} h)</>}
      </span>
      <button onClick={() => avancerHorloge(15)}>+15 min</button>
      <button onClick={() => avancerHorloge(60)}>+1 h</button>
      <button onClick={() => avancerHorloge(180)}>+3 h</button>
      <button onClick={allerDemainMatin}>Demain 7:00</button>
      {e.decalageMinutes !== 0 && <button onClick={heureReelle}>Heure réelle</button>}
      <span className="espace" />
      <Link to="/patient" target="_blank">Ouvrir l'espace patient ↗</Link>
      <Link to="/apercu-telephone" target="_blank">Aperçu téléphone ↗</Link>
      <Link to="/soignant" target="_blank">Ouvrir l'espace soignant ↗</Link>
      <button onClick={() => { if (confirm('Effacer toutes les données et recharger les patients de démo ?')) reinitialiserDemo() }}>
        Réinitialiser la démo
      </button>
    </div>
  )
}
