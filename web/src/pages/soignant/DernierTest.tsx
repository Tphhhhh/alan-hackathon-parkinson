// En tête de la fiche patient : le dernier test vidéo noté par le modèle (en direct), bien visible pour la démo.
// Score 0-4 (item 3.4 du MDS-UPDRS, recalé sur les notes des neurologues), score de chaque main,
// comparaison avec la vidéo précédente du même jour (effet de la prise) et mesures du geste.

import type { Patient } from '../../types'
import { mesuresPatient } from '../../lib/analyse'
import { LIBELLES_DETAILS } from '../../lib/courbe'
import { LIBELLES_MOMENT_SOIGNANT } from '../../lib/protocole'
import { useEtat, useMaintenant } from '../../lib/store'
import { fmtDuree, fmtHeure, memeJour, MINUTE } from '../../lib/temps'
import { fr1 } from './commun'

/** Libellés de l'item 3.4 : la note arrondie donne la zone. */
const ZONES = [
  { libelle: 'Normal', couleur: 'var(--vert)', fond: 'var(--vert-clair)' },
  { libelle: 'Minime', couleur: '#4f7d17', fond: '#eef6dc' },
  { libelle: 'Léger', couleur: 'var(--orange)', fond: 'var(--orange-clair)' },
  { libelle: 'Modéré', couleur: '#c2410c', fond: '#fde8dc' },
  { libelle: 'Sévère', couleur: 'var(--rouge)', fond: 'var(--rouge-clair)' },
]
const zone = (score: number) => ZONES[Math.max(0, Math.min(4, Math.round(score)))]
const DETAILS_AFFICHES = ['vitesseMedianeDegParS', 'amplitudeMedianeDeg', 'decrementAmplitudePct']

export function DernierTest({ patient }: { patient: Patient }) {
  const e = useEtat()
  const now = useMaintenant()
  const toutes = mesuresPatient(e, patient.id)
  const enDirect = toutes.filter((m) => m.source === 'modele')
  const m = enDirect[enDirect.length - 1]

  if (!m) {
    return (
      <div className="carte dernier-test attente">
        <p className="titre-section" style={{ margin: 0 }}>Dernier test vidéo</p>
        <p className="discret">En attente d'un test de {patient.prenom} : le score s'affichera ici dès la fin de la vidéo.</p>
      </div>
    )
  }

  const z = zone(m.score)
  const heure = new Date(m.heure)
  const recent = Math.abs(now.getTime() - heure.getTime()) < 30 * MINUTE
  // Vidéo précédente du même jour : l'écart montre l'effet de la prise (plus bas = mieux).
  const avant = toutes.filter((x) => x.id !== m.id && x.heure < m.heure && memeJour(new Date(x.heure), heure)).pop()
  const ecart = avant ? Math.round((m.score - avant.score) * 10) / 10 : null
  const mains = (['droite', 'gauche'] as const).filter((c) => m.parMain?.[c] != null)

  return (
    // key : l'encadré se rejoue (léger flash) à chaque nouveau test.
    <div key={m.id} className={`carte dernier-test ${recent ? 'recent' : ''}`}>
      <div className="dernier-test-note" style={{ background: z.fond, color: z.couleur }}>
        <span className="dernier-test-chiffre">{fr1(m.score)}</span>
        <span className="dernier-test-sur">/ 4</span>
        <strong>{z.libelle}</strong>
      </div>

      <div className="dernier-test-corps">
        <div className="ligne" style={{ gap: 8 }}>
          <p className="titre-section" style={{ margin: 0 }}>Dernier test vidéo</p>
          {recent && <span className="pastille dernier-test-direct">en direct</span>}
        </div>
        <p className="dernier-test-contexte">
          <strong>{LIBELLES_MOMENT_SOIGNANT[m.moment]}</strong> · {fmtHeure(heure)}
          {m.minutesDepuisPrise !== null && <> · {fmtDuree(m.minutesDepuisPrise)} après la prise</>}
        </p>
        {avant && ecart !== null && (
          <p className={`dernier-test-ecart ${ecart <= -0.3 ? 'mieux' : ecart >= 0.3 ? 'moins-bien' : ''}`}>
            {ecart <= -0.3 ? 'Mieux' : ecart >= 0.3 ? 'Moins bien' : 'Stable'} que la vidéo de {fmtHeure(avant.heure)}
            {' '}({LIBELLES_MOMENT_SOIGNANT[avant.moment].toLowerCase()} : {fr1(avant.score)}{ecart !== 0 && <>, {ecart > 0 ? '+' : '−'}{fr1(Math.abs(ecart))}</>})
          </p>
        )}
        <p className="discret petit">
          {DETAILS_AFFICHES.filter((k) => m.details[k] != null).map((k) => `${LIBELLES_DETAILS[k]} ${m.details[k]}`).join(' · ')}
        </p>
      </div>

      {mains.length > 0 && (
        <div className="dernier-test-mains">
          {mains.map((c) => (
            <div key={c} className="dernier-test-main" style={{ borderColor: zone(m.parMain![c]!).couleur }}>
              <span>Main {c}</span>
              <strong style={{ color: zone(m.parMain![c]!).couleur }}>{fr1(m.parMain![c]!)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
