import {
  CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis, Legend,
} from 'recharts'
import type { Mesure, Prise } from '../../types'
import type { Session } from '../../lib/alertes'
import { LIBELLES_MOMENT_SOIGNANT } from '../../lib/protocole'
import { fmtDateCourte, fmtDuree, fmtHeureDecimale, heureDecimale } from '../../lib/temps'
import { COULEURS_MOMENT, fr1 } from './commun'

interface Point { h: number; score: number; mesure: Mesure }

function InfoBulle({ active, payload }: { active?: boolean; payload?: { payload: Point }[] }) {
  if (!active || !payload?.length) return null
  const { mesure: m } = payload[0].payload
  return (
    <div className="carte" style={{ padding: '8px 12px', fontSize: 13 }}>
      <strong>{LIBELLES_MOMENT_SOIGNANT[m.moment]}</strong> · {fmtHeureDecimale(heureDecimale(m.heure))}
      <div>Score : <strong>{fr1(m.score)}</strong> / 4</div>
      {m.minutesDepuisPrise !== null && <div className="discret">{fmtDuree(m.minutesDepuisPrise)} après la prise</div>}
      {m.repas && <div className="discret">Repas dans l'heure précédente</div>}
      {m.mouvementsInvolontaires && <div style={{ color: 'var(--rouge)' }}>Mouvements involontaires</div>}
    </div>
  )
}

/** Courbe d'une journée : score de chaque vidéo, prises en pointillés. */
export function GraphiqueJournee({ mesures, prises, hauteur = 280 }: { mesures: Mesure[]; prises: Prise[]; hauteur?: number }) {
  const protocole: Point[] = mesures.filter((m) => m.moment !== 'demande')
    .map((m) => ({ h: heureDecimale(m.heure), score: m.score, mesure: m })).sort((a, b) => a.h - b.h)
  const demandes: Point[] = mesures.filter((m) => m.moment === 'demande').map((m) => ({ h: heureDecimale(m.heure), score: m.score, mesure: m }))
  return (
    <ResponsiveContainer width="100%" height={hauteur}>
      <ComposedChart margin={{ top: 18, right: 16, bottom: 4, left: -12 }}>
        <CartesianGrid stroke="#efebe4" vertical={false} />
        <XAxis type="number" dataKey="h" domain={[6, 22]} ticks={[6, 8, 10, 12, 14, 16, 18, 20, 22]}
          tickFormatter={(h: number) => `${h}h`} fontSize={12} stroke="#8a948f" />
        <YAxis type="number" dataKey="score" domain={[0, 4]} ticks={[0, 1, 2, 3, 4]} fontSize={12} stroke="#8a948f" />
        <Tooltip content={<InfoBulle />} />
        {prises.map((p) => (
          <ReferenceLine key={p.id} x={heureDecimale(p.heure)} stroke="#2f6b2a" strokeDasharray="4 4"
            label={{ value: 'prise', position: 'top', fontSize: 11, fill: '#2f6b2a' }} />
        ))}
        <Line data={protocole} dataKey="score" stroke="#1d2a2f" strokeWidth={2} isAnimationActive={false}
          dot={(props: { cx?: number; cy?: number; payload?: Point; index?: number }) => (
            <circle key={props.index} cx={props.cx} cy={props.cy} r={6} stroke="#fff" strokeWidth={2}
              fill={props.payload ? COULEURS_MOMENT[props.payload.mesure.moment] : '#000'} />
          )} />
        <Scatter data={demandes} dataKey="score" fill={COULEURS_MOMENT.demande} shape="diamond" isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function LegendeJournee() {
  return (
    <div className="legende">
      {(['reveil', 'pic_matin', 'fin_dose', 'pic_aprem', 'demande'] as const).map((m) => (
        <span key={m} style={{ ['--c' as string]: COULEURS_MOMENT[m] }}>{LIBELLES_MOMENT_SOIGNANT[m]}</span>
      ))}
      <span style={{ ['--c' as string]: 'transparent' }}>┆ prise de médicament</span>
    </div>
  )
}

/** Tendance des sessions : score avant / après la 1re prise, jour après jour. */
export function GraphiqueTendance({ sessions, hauteur = 240 }: { sessions: Session[]; hauteur?: number }) {
  const data = sessions.filter((s) => s.avant !== null || s.apres !== null)
    .map((s) => ({ jour: fmtDateCourte(s.jour), avant: s.avant, apres: s.apres }))
  return (
    <ResponsiveContainer width="100%" height={hauteur}>
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: -12 }}>
        <CartesianGrid stroke="#efebe4" vertical={false} />
        <XAxis dataKey="jour" fontSize={11} stroke="#8a948f" interval="preserveStartEnd" minTickGap={24} />
        <YAxis domain={[0, 4]} ticks={[0, 1, 2, 3, 4]} fontSize={12} stroke="#8a948f" />
        <Tooltip formatter={(v) => (typeof v === 'number' ? fr1(v) : String(v))} />
        <Legend wrapperStyle={{ fontSize: 13 }} />
        <Line dataKey="avant" name="Réveil, avant la prise (OFF)" stroke={COULEURS_MOMENT.reveil} strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
        <Line dataKey="apres" name="1 h à 1 h 30 après (ON)" stroke={COULEURS_MOMENT.pic_matin} strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}
