// Vue médecin de la démo (pitch de 2 min, en anglais) : la journée d'aujourd'hui en une courbe.
// Comme le graphique « Séances du jour » de la démo live : une ligne par main (droite pleine, gauche en pointillés),
// zones Normal → Severe sur le côté (item 3.4 du MDS-UPDRS, 0 = normal en haut), points colorés selon la zone.
// En dessous : la ligne des prises (prévue, prise, retard « +40 min »), puis 3 chiffres.
// Les tests du matin sont fabriqués pour la démo (dont une prise de midi en retard) ; les tests faits en direct
// côté patient (source « modele », score de chaque main) s'y ajoutent, le dernier mis en avant.

import { PATIENTE_DEMO, useEtat, useMaintenant } from '../../lib/store'
import { aHoraire, debutJour, memeJour, MINUTE } from '../../lib/temps'

const H_DEBUT = 6.5
const H_FIN = 21.5
// Géométrie (unités du viewBox)
const L = 660
const G = 92 // place pour le nom des zones
const D = 18
const Y_HAUT = 26
const Y_BAS = 200
const Y_PRISES = 234
const Y_HEURES = 272
const H = 284
const RETARD_MIN = 20 // au-delà, la prise compte en retard

/** Zones de l'item 3.4 (note arrondie). Couleurs douces, du vert au rouge. */
const ZONES = [
  { nom: 'Normal', de: 0, a: 0.5, couleur: '#2e7d3a', fond: '#e9f4ec' },
  { nom: 'Slight', de: 0.5, a: 1.5, couleur: '#6aa336', fond: '#f1f7e6' },
  { nom: 'Mild', de: 1.5, a: 2.5, couleur: '#d29a1f', fond: '#fdf6e3' },
  { nom: 'Moderate', de: 2.5, a: 3.5, couleur: '#d0683f', fond: '#fcede6' },
  { nom: 'Severe', de: 3.5, a: 4, couleur: '#b3261e', fond: '#fbe4e2' },
]
const zone = (s: number) => ZONES.find((z) => s < z.a) ?? ZONES[ZONES.length - 1]
const MAINS = {
  droite: { nom: 'Right hand', trait: '#1d3b2a', pointilles: undefined },
  gauche: { nom: 'Left hand', trait: '#5b7bb5', pointilles: '7 6' },
} as const

// Tests d'aujourd'hui fabriqués pour la démo (0-4, 0 = normal) : main gauche un peu plus touchée ;
// ralenti au réveil, mieux après chaque prise, ça remonte avant la suivante (et midi est pris en retard).
const TESTS_DEMO: [string, number, number][] = [
  ['07:20', 1.9, 2.4], ['09:05', 0.6, 1.0], ['11:10', 1.1, 1.5], ['12:25', 2.3, 2.9], ['13:45', 0.7, 1.1],
  ['15:50', 1.8, 2.3], ['17:05', 0.6, 0.9], ['19:40', 1.2, 1.7], ['21:05', 0.7, 1.1],
]
// Heure réelle de chaque prise prévue (démo) : à l'heure, sauf midi.
const PRISES_DEMO: Record<string, string> = { '08:00': '08:05', '12:00': '12:40', '16:00': '16:05', '20:00': '20:05' }

interface Seance { t: Date; droite: number; gauche: number; direct: boolean; id: string }

export function VueMedecinDemo() {
  const e = useEtat()
  const now = useMaintenant()
  const patient = e.patients.find((p) => p.id === PATIENTE_DEMO)
  if (!patient) return <div className="vmd"><p>Demo patient not found: reset the demo (Shift + D).</p></div>

  const jour = debutJour(now)
  const x = (d: Date) => {
    const h = Math.min(H_FIN, Math.max(H_DEBUT, d.getHours() + d.getMinutes() / 60))
    return G + ((h - H_DEBUT) / (H_FIN - H_DEBUT)) * (L - G - D)
  }
  const y = (s: number) => Y_HAUT + (Math.max(0, Math.min(4, s)) / 4) * (Y_BAS - Y_HAUT)

  // Séances : celles faites en direct aujourd'hui, et celles de la démo plus tôt (pas à côté d'un test en direct).
  const directs: Seance[] = e.mesures
    .filter((m) => m.patientId === patient.id && m.source === 'modele' && memeJour(new Date(m.heure), now))
    .map((m) => ({ t: new Date(m.heure), droite: m.parMain?.droite ?? m.score, gauche: m.parMain?.gauche ?? m.score, direct: true, id: m.id }))
    .sort((a, b) => a.t.getTime() - b.t.getTime())
  const demo: Seance[] = TESTS_DEMO.map(([h, droite, gauche]) => ({ t: aHoraire(h, jour), droite, gauche, direct: false, id: h }))
    .filter((s) => s.t <= now && !directs.some((d) => Math.abs(d.t.getTime() - s.t.getTime()) < 40 * MINUTE))
  const seances = [...demo, ...directs].sort((a, b) => a.t.getTime() - b.t.getTime())
  const dernier = directs[directs.length - 1]

  // Prises du jour : heure prévue, et heure réelle si elle est passée (celle notée par la patiente, sinon celle de la démo).
  const prises = [...patient.horaires].sort().map((h) => {
    const prevue = aHoraire(h, jour)
    const notee = e.prises.find((p) => p.patientId === patient.id && p.confirmee && p.prevue === prevue.toISOString())
    const reelle = notee ? new Date(notee.heure) : PRISES_DEMO[h] ? aHoraire(PRISES_DEMO[h], jour) : prevue
    const prise = reelle <= now ? reelle : null
    const retard = prise ? Math.round((prise.getTime() - prevue.getTime()) / MINUTE) : 0
    return { h, prevue, prise, retard, enRetard: retard > RETARD_MIN }
  })
  const prisesFaites = prises.filter((p) => p.prise)
  const retards = prisesFaites.filter((p) => p.enRetard).length
  // Sur 7 jours : les 6 jours précédents sont à l'heure (démo), plus aujourd'hui.
  const prisesSemaine = 6 * patient.horaires.length + prisesFaites.length
  const notes = seances.flatMap((s) => [s.droite, s.gauche])
  const moyenne = notes.length ? notes.reduce((a, b) => a + b, 0) / notes.length : null

  return (
    <div className="vmd">
      <header className="vmd-haut">
        <h1>Jeanne Martin</h1>
        <p>67 · Parkinson's since {patient.anneeDiagnostic} · levodopa {patient.horaires.length}× a day</p>
      </header>

      <div className="vmd-carte">
        <div className="vmd-titre">
          <h2>Her day today</h2>
          <div className="vmd-mains">
            {(['droite', 'gauche'] as const).map((c) => (
              <span key={c} style={{ color: MAINS[c].trait }}>
                <svg width="30" height="8"><line x1="2" x2="28" y1="4" y2="4" stroke={MAINS[c].trait} strokeWidth="4" strokeDasharray={MAINS[c].pointilles} strokeLinecap="round" /></svg>
                {MAINS[c].nom}
              </span>
            ))}
          </div>
        </div>
        <svg viewBox={`0 0 ${L} ${H}`} className="vmd-graphique" role="img"
          aria-label="Finger-tapping score of each hand at each video test today, with medication doses">
          {/* Zones Normal → Severe */}
          {ZONES.map((z) => (
            <g key={z.nom}>
              <rect x={G} y={y(z.de)} width={L - G - D} height={y(z.a) - y(z.de)} fill={z.fond} />
              <text x={G - 12} y={(y(z.de) + y(z.a)) / 2 + 5} textAnchor="end" className="vmd-zone" fill={z.couleur}>{z.nom}</text>
            </g>
          ))}

          {/* Une ligne par main, points colorés selon la zone */}
          {(['droite', 'gauche'] as const).map((c) => (
            <g key={c}>
              {seances.length > 1 && (
                <polyline points={seances.map((s) => `${x(s.t).toFixed(1)},${y(s[c]).toFixed(1)}`).join(' ')} fill="none"
                  stroke={MAINS[c].trait} strokeWidth="3" strokeDasharray={MAINS[c].pointilles} strokeLinejoin="round" strokeLinecap="round" />
              )}
              {seances.map((s) => (
                <g key={s.id}>
                  {s === dernier && <circle cx={x(s.t)} cy={y(s[c])} r="10" className="vmd-pouls" stroke={MAINS[c].trait} />}
                  <circle cx={x(s.t)} cy={y(s[c])} r={s.direct ? 9.5 : 7.5} fill={zone(s[c]).couleur} stroke={MAINS[c].trait} strokeWidth={s.direct ? 3.5 : 2.5} />
                </g>
              ))}
            </g>
          ))}
          {dernier && (
            <text key={dernier.id} className="vmd-etiquette" x={Math.min(L - D - 40, Math.max(G + 40, x(dernier.t)))}
              y={y(Math.min(dernier.droite, dernier.gauche)) - 18} textAnchor="middle">
              Live test
            </text>
          )}

          {/* Prises : cercle pointillé = prévue, plein = prise ; en retard : orange avec le retard */}
          {prises.map((p) => (
            <g key={p.h}>
              <circle cx={x(p.prevue)} cy={Y_PRISES} r="9" fill="none" stroke="#1d3b2a" strokeWidth="2.2" strokeDasharray="3.2 3.2" />
              {p.prise && !p.enRetard && <circle cx={x(p.prise) + 4} cy={Y_PRISES} r="9" fill="#1d3b2a" />}
              {p.prise && p.enRetard && (
                <>
                  <circle cx={x(p.prise)} cy={Y_PRISES} r="9" fill="#d0683f" />
                  <text x={x(p.prise) + 16} y={Y_PRISES + 6} className="vmd-retard">+{p.retard} min</text>
                </>
              )}
            </g>
          ))}

          {[7, 10, 13, 16, 19].map((h) => (
            <text key={h} x={x(aHoraire(`${h}:00`, jour))} y={Y_HEURES} textAnchor="middle" className="vmd-heure">{h}:00</text>
          ))}
        </svg>

        <div className="vmd-legende">
          <span><i style={{ background: '#1d3b2a' }} /> Dose taken</span>
          <span><i className="prevue" /> Scheduled</span>
          <span><i style={{ background: '#d0683f' }} /> Late dose</span>
        </div>
      </div>

      <div className="vmd-chiffres">
        <div>
          <strong style={{ color: moyenne === null ? undefined : zone(moyenne).couleur }}>{moyenne === null ? '–' : zone(moyenne).nom}</strong>
          <span>Average today{moyenne === null ? '' : ` (${moyenne.toFixed(1)} / 4)`}</span>
        </div>
        <div><strong>{prisesSemaine - retards}/{prisesSemaine}</strong><span>Doses on time (7 days)</span></div>
        <div><strong>{retards}</strong><span>Late doses</span></div>
      </div>
    </div>
  )
}
