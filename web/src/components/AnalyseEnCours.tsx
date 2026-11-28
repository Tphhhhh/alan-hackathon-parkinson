// Bandeau de l'analyse en arrière-plan, sur les écrans patient autres que le test (accueil, boutique) :
// « Analysing your video… » pendant que le modèle travaille, puis le résultat envoyé au neurologue.

import { useLocation, useNavigate } from 'react-router-dom'
import { oublierAnalyse, useAnalyse } from '../lib/analyseFond'
import { IMAGE_NENUPHAR } from '../lib/boutique'

export function AnalyseEnCours() {
  const a = useAnalyse()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  if (a.statut === 'aucune' || !pathname.startsWith('/patient') || pathname.startsWith('/patient/test')) return null

  return (
    <div className={`analyse-fond ${a.statut}`} role="status" aria-live="polite">
      {a.statut === 'en_cours' && (<><span className="analyse-fond-roue" aria-hidden="true" /> Analysing your video…</>)}
      {a.statut === 'fini' && (
        <>
          <span>✓ Sent to your neurologist{a.gain > 0 && <> · <img src={IMAGE_NENUPHAR} alt="" /> +{a.gain}</>}</span>
          <button onClick={oublierAnalyse}>OK</button>
        </>
      )}
      {a.statut === 'qualite' && (
        <>
          <span>I couldn't see your hand clearly</span>
          <button onClick={() => { oublierAnalyse(); navigate('/patient/test?moment=demande') }}>Try again</button>
        </>
      )}
      {a.statut === 'erreur' && (
        <>
          <span>The analysis failed</span>
          <button onClick={oublierAnalyse}>OK</button>
        </>
      )}
    </div>
  )
}
