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
