import { Link } from 'react-router-dom'
import type { Patient } from '../../types'
import type { InfoPhase } from '../../lib/protocole'
import { fmtDate } from '../../lib/temps'

export function EnteteSoignant() {
  return (
    <div className="entete-soignant">
      <div className="page">
        <Link to="/soignant" className="logo" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img src="/mascotte/ok-face.webp" alt="" style={{ height: 34 }} /> <span className="marque">Rainette</span>
        </Link>
        <span className="discret">Espace soignant</span>
        <span style={{ flex: 1 }} />
        <span className="discret petit">Dr Claire Moreau · Neurologue</span>
      </div>
    </div>
  )
}

export function age(p: Patient, now: Date): number {
  return now.getFullYear() - p.anneeNaissance
}

export function PastillePhase({ info }: { info: InfoPhase }) {
  return info.phase === 'intensive'
    ? <span className="pastille pastille-intensive" title={info.raison ?? ''}>Phase intensive{info.jusquAu ? ` → ${fmtDate(info.jusquAu)}` : ''}</span>
    : <span className="pastille pastille-entretien">Entretien</span>
}

export const COULEURS_MOMENT: Record<string, string> = {
  reveil: '#556358',
  pic_matin: '#2f6b2a',
  fin_dose: '#a8520f',
  pic_aprem: '#7cbf3f',
  demande: '#b3261e',
}

export const fr1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString('fr-FR', { minimumFractionDigits: 1 })

/**
 * Mini-courbe d'un patient : note au réveil (avant la 1re prise, gris) et 1 h après (vert), session par session.
 * Comme les grands graphiques : plus le point est haut, plus le patient est lent (0 = normal, 4 = sévère).
 */
export function MiniCourbe({ points, largeur = 180, hauteur = 56 }: {
  points: { avant: number | null; apres: number | null }[]
  largeur?: number
  hauteur?: number
}) {
  if (points.length < 2) return <span className="discret petit">Pas assez de vidéos</span>
  const x = (i: number) => 4 + (i / (points.length - 1)) * (largeur - 8)
  // Échelle resserrée autour des notes du patient (au moins 1,5 point d'amplitude) pour voir la tendance.
  const valeurs = points.flatMap((p) => [p.avant, p.apres]).filter((v): v is number => v !== null)
  const milieu = (Math.min(...valeurs) + Math.max(...valeurs)) / 2
  const demi = Math.max(0.75, (Math.max(...valeurs) - Math.min(...valeurs)) / 2 + 0.2)
  const bas = Math.max(0, milieu - demi)
  const haut = Math.min(4, bas + 2 * demi)
  const y = (v: number) => 4 + (1 - (Math.min(haut, Math.max(bas, v)) - bas) / (haut - bas)) * (hauteur - 8)
  const trace = (cle: 'avant' | 'apres') => points
    .map((p, i) => (p[cle] === null ? null : `${x(i).toFixed(1)},${y(p[cle]!).toFixed(1)}`))
    .filter(Boolean).join(' ')
  const dernier = points[points.length - 1]
  return (
    <svg width={largeur} height={hauteur} viewBox={`0 0 ${largeur} ${hauteur}`} role="img"
      aria-label="Évolution des notes au réveil et après la prise">
      <polyline points={trace('avant')} fill="none" stroke="#8b938c" strokeWidth="2" strokeLinejoin="round" />
      <polyline points={trace('apres')} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
      {dernier.avant !== null && <circle cx={x(points.length - 1)} cy={y(dernier.avant)} r="3" fill="#8b938c" />}
      {dernier.apres !== null && <circle cx={x(points.length - 1)} cy={y(dernier.apres)} r="3" fill="var(--accent)" />}
    </svg>
  )
}
