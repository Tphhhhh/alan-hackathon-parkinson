// Évolution d'un patient sur une période choisie, présentée comme une figure scientifique :
// chaque session est un point (note au réveil = avant la 1re prise ; note 1 h à 1 h 30 après),
// moyenne glissante, droite de tendance (régression linéaire) avec sa pente et son intervalle de confiance à 95 %,
// zone de référence du patient (ses 4 premières semaines de suivi). Verdict : stable, dégradation ou amélioration.
// Les vidéos « hors horaire » sont déjà exclues des sessions (voir alertes.ts).

import { useState } from 'react'
import {
  CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { Session } from '../../lib/alertes'
import { ecartType, moyenne, moyenneGlissante, regression } from '../../lib/stats'
import type { Regression } from '../../lib/stats'
import { ajouterJours, fmtDateCourte, JOUR } from '../../lib/temps'
import { fr1 } from './commun'

const PERIODES = [
  { cle: '7j', libelle: '7 jours', jours: 7 },
  { cle: '1m', libelle: '1 mois', jours: 30 },
  { cle: '3m', libelle: '3 mois', jours: 91 },
  { cle: '6m', libelle: '6 mois', jours: 182 },
] as const
type CleP = (typeof PERIODES)[number]['cle']

const GRIS = '#6f7a72'
const VERT = '#2f6b2a'
/** Pente minimale (point par mois) pour parler d'évolution, en plus de la significativité. */
const SEUIL_PENTE = 0.05

type Verdict = 'stable' | 'degradation' | 'amelioration' | 'insuffisant'

/** Sur cette échelle, une note qui monte = un patient plus lent : pente positive significative = dégradation. */
function verdict(r: Regression | null): Verdict {
  if (!r || r.n < 4) return 'insuffisant'
  const parMois = r.pente * 30
  if (r.ic95[0] > 0 && parMois > SEUIL_PENTE) return 'degradation'
  if (r.ic95[1] < 0 && parMois < -SEUIL_PENTE) return 'amelioration'
  return 'stable'
}
const LIBELLE_VERDICT: Record<Verdict, string> = {
  stable: 'Stable', degradation: 'Dégradation', amelioration: 'Amélioration', insuffisant: 'Données insuffisantes',
}
const signe = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${fr1(Math.abs(x))}`

export function EvolutionPatient({ sessions, now, hauteur = 320, periodeInitiale = '3m' }: {
  sessions: Session[]
  now: Date
  hauteur?: number
  periodeInitiale?: CleP
}) {
  const [cle, setCle] = useState<CleP>(periodeInitiale)
  const periode = PERIODES.find((p) => p.cle === cle)!
  const debut = ajouterJours(now, -periode.jours)
  const t0 = debut.getTime()
  const jour = (d: Date) => (d.getTime() - t0) / JOUR // x en jours depuis le début de la période

  const dans = sessions.filter((s) => s.jour >= debut && s.jour <= now)
  const avant = dans.filter((s) => s.avant !== null).map((s) => ({ x: jour(s.jour), y: s.avant!, t: s.jour.getTime() }))
  const apres = dans.filter((s) => s.apres !== null).map((s) => ({ x: jour(s.jour), y: s.apres!, t: s.jour.getTime() }))

  // Zone de référence : 4 premières semaines de suivi du patient (au réveil), moyenne ± 1 écart-type.
  const premier = sessions[0]?.jour
  const ref = premier ? sessions.filter((s) => s.avant !== null && s.jour < ajouterJours(premier, 28)).map((s) => s.avant!) : []
  const refMoy = moyenne(ref)
  const refEt = ecartType(ref)

  const regAvant = regression(avant)
  const regApres = regression(apres)
  const glisse = (pts: { y: number; t: number }[]) => moyenneGlissante(pts.map((p) => p.y), periode.jours <= 7 ? 3 : 5)
    .map((y, i) => ({ t: pts[i].t, y }))
  const droite = (r: Regression | null, pts: { x: number }[]) => (r && pts.length
    ? [pts[0].x, pts[pts.length - 1].x].map((x) => ({ t: t0 + x * JOUR, y: r.ordonnee + r.pente * x }))
    : [])

  const v = verdict(regAvant)
  const reponse = moyenne(dans.filter((s) => s.ecart !== null).map((s) => s.ecart!))

  return (
    <div className="evo">
      <div className="evo-tete">
        <div className="evo-periodes" role="tablist" aria-label="Période">
          {PERIODES.map((p) => (
            <button key={p.cle} role="tab" aria-selected={p.cle === cle} className={p.cle === cle ? 'actif' : ''} onClick={() => setCle(p.cle)}>
              {p.libelle}
            </button>
          ))}
        </div>
        <span className={`evo-verdict ${v}`}>{LIBELLE_VERDICT[v]}</span>
      </div>

      <div className="evo-corps">
        <div className="evo-graphe">
          <ResponsiveContainer width="100%" height={hauteur}>
            <ComposedChart margin={{ top: 10, right: 16, bottom: 26, left: 6 }}>
              <CartesianGrid stroke="#ece6de" />
              <XAxis type="number" dataKey="t" domain={[t0, now.getTime()]} scale="time"
                tickFormatter={(t: number) => fmtDateCourte(new Date(t))} tick={{ fontSize: 12, fill: '#556358' }}
                label={{ value: 'Date', position: 'insideBottom', offset: -16, fontSize: 12, fill: '#556358' }} />
              <YAxis type="number" dataKey="y" domain={[0, 4]} ticks={[0, 1, 2, 3, 4]} tick={{ fontSize: 12, fill: '#556358' }}
                label={{ value: 'Sévérité · MDS-UPDRS 3.4 (0-4)', angle: -90, position: 'insideLeft', offset: 14, fontSize: 12, fill: '#556358', style: { textAnchor: 'middle' } }} />
              {refMoy !== null && refEt !== null && (
                <ReferenceArea y1={Math.max(0, refMoy - refEt)} y2={Math.min(4, refMoy + refEt)} fill="#8b938c" fillOpacity={0.1} stroke="none" />
              )}
              <Tooltip content={<Bulle />} />
              <Scatter name="Réveil (avant la prise)" data={avant} fill={GRIS} fillOpacity={0.55} shape="circle" isAnimationActive={false} />
              <Scatter name="1 h après la prise" data={apres} fill={VERT} fillOpacity={0.55} shape="circle" isAnimationActive={false} />
              <Line data={glisse(avant)} dataKey="y" stroke={GRIS} strokeWidth={2.5} dot={false} isAnimationActive={false} name="Moyenne glissante (réveil)" />
              <Line data={glisse(apres)} dataKey="y" stroke={VERT} strokeWidth={2.5} dot={false} isAnimationActive={false} name="Moyenne glissante (après)" />
              <Line data={droite(regAvant, avant)} dataKey="y" stroke={GRIS} strokeWidth={1.5} strokeDasharray="6 4" dot={false} isAnimationActive={false} name="Tendance (réveil)" />
              <Line data={droite(regApres, apres)} dataKey="y" stroke={VERT} strokeWidth={1.5} strokeDasharray="6 4" dot={false} isAnimationActive={false} name="Tendance (après)" />
            </ComposedChart>
          </ResponsiveContainer>
          <div className="evo-legende">
            <span><i style={{ background: GRIS }} /> Réveil, avant la 1re prise (OFF)</span>
            <span><i style={{ background: VERT }} /> 1 h à 1 h 30 après (ON)</span>
            <span><i className="trait" /> moyenne glissante</span>
            <span><i className="pointille" /> tendance linéaire</span>
            <span><i className="zone" /> zone de référence (4 premières semaines)</span>
          </div>
        </div>

        <dl className="evo-stats">
          <Stat titre="Pente au réveil" r={regAvant} />
          <Stat titre="Pente après la prise" r={regApres} />
          <div>
            <dt>Réponse à la dose (moyenne)</dt>
            <dd>{reponse !== null ? `−${fr1(reponse)} point` : '—'}</dd>
            <small>écart réveil − après la prise</small>
          </div>
          <div>
            <dt>Sessions sur la période</dt>
            <dd>{dans.length}</dd>
            <small>{refMoy !== null ? `référence au réveil : ${fr1(refMoy)} ± ${fr1(refEt ?? 0)}` : ''}</small>
          </div>
        </dl>
      </div>
    </div>
  )
}

function Stat({ titre, r }: { titre: string; r: Regression | null }) {
  if (!r) return <div><dt>{titre}</dt><dd>—</dd><small>pas assez de points</small></div>
  return (
    <div>
      <dt>{titre}</dt>
      <dd>{signe(r.pente * 30)} <span>pt / mois</span></dd>
      <small>IC 95 % [{signe(r.ic95[0] * 30)} ; {signe(r.ic95[1] * 30)}] · n = {r.n}</small>
    </div>
  )
}

function Bulle({ active, payload }: { active?: boolean; payload?: { name?: string; payload: { t: number; y: number } }[] }) {
  if (!active || !payload?.length) return null
  const p = payload[0]
  return (
    <div className="carte" style={{ padding: '8px 12px', fontSize: 13 }}>
      <strong>{fmtDateCourte(new Date(p.payload.t))}</strong>
      <div>{p.name} : <strong>{fr1(p.payload.y)}</strong> / 4</div>
    </div>
  )
}
