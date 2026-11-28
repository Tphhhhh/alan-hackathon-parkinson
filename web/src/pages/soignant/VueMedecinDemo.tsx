// Vue médecin de la démo (pitch de 2 min, en anglais), sur le modèle des maquettes « Sa journée d'hier » :
// une seule journée, un point par test vidéo (vert = fluide/ON, orange = ralenti/OFF sous le seuil),
// une ligne de prises en dessous (prise, prévue, retard « +40 min »), puis 3 chiffres.
// La journée est aujourd'hui : les tests du matin sont fabriqués pour la démo (dont une prise de midi en retard),
// les tests faits en direct côté patient (source « modele ») s'y ajoutent, le dernier mis en avant.

import { PATIENTE_DEMO, useEtat, useMaintenant } from '../../lib/store'
import { aHoraire, debutJour, memeJour, MINUTE } from '../../lib/temps'

const H_DEBUT = 6.5
const H_FIN = 21.5
/** Note sur 10 (10 = geste normal) : en dessous, le geste est ralenti (OFF). */
const SEUIL = 6
const V_MIN = 2
// Géométrie (unités du viewBox)
const L = 640
const G = 24 // marge gauche et droite
const Y_HAUT = 30
const Y_BAS = 196
const Y_PRISES = 232
const Y_HEURES = 272
const H = 284
const RETARD_MIN = 20 // au-delà, la prise compte en retard

/** Même conversion que le serveur (model/score.py) : 0-4 neurologue → note sur 10. */
const sur10 = (score: number) => Math.round(10 * (1 - score / 4) * 10) / 10

// Tests d'aujourd'hui fabriqués pour la démo : ralenti au réveil, puis fluide après chaque prise ;
// la prise de midi est prise à 12:40, d'où le creux juste avant.
const TESTS_DEMO: [string, number][] = [
  ['07:20', 5.3], ['09:05', 8.4], ['11:10', 7.3], ['12:25', 4.6], ['13:45', 8.2], ['15:50', 5.6], ['17:05', 8.5], ['19:40', 6.9], ['21:05', 8.2],
]
// Heure réelle de chaque prise prévue (démo) : à l'heure, sauf midi.
const PRISES_DEMO: Record<string, string> = { '08:00': '08:05', '12:00': '12:40', '16:00': '16:05', '20:00': '20:05' }

interface Point { t: Date; note: number; direct: boolean; id: string }

export function VueMedecinDemo() {
  const e = useEtat()
  const now = useMaintenant()
  const patient = e.patients.find((p) => p.id === PATIENTE_DEMO)
  if (!patient) return <div className="vmd"><p>Demo patient not found: reset the demo (Shift + D).</p></div>

  const jour = debutJour(now)
  const x = (d: Date) => {
    const h = Math.min(H_FIN, Math.max(H_DEBUT, d.getHours() + d.getMinutes() / 60))
    return G + ((h - H_DEBUT) / (H_FIN - H_DEBUT)) * (L - 2 * G)
  }
  const y = (v: number) => Y_HAUT + ((10 - Math.max(V_MIN, Math.min(10, v))) / (10 - V_MIN)) * (Y_BAS - Y_HAUT)

  // Tests : ceux faits en direct aujourd'hui, et ceux de la démo plus tôt dans la journée (pas à côté d'un test en direct).
  const directs: Point[] = e.mesures
    .filter((m) => m.patientId === patient.id && m.source === 'modele' && memeJour(new Date(m.heure), now))
    .map((m) => ({ t: new Date(m.heure), note: sur10(m.score), direct: true, id: m.id }))
    .sort((a, b) => a.t.getTime() - b.t.getTime())
  const demo: Point[] = TESTS_DEMO.map(([h, note]) => ({ t: aHoraire(h, jour), note, direct: false, id: h }))
    .filter((p) => p.t <= now && !directs.some((d) => Math.abs(d.t.getTime() - p.t.getTime()) < 40 * MINUTE))
  const points = [...demo, ...directs].sort((a, b) => a.t.getTime() - b.t.getTime())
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
  const moyenne = points.length ? points.reduce((s, p) => s + p.note, 0) / points.length : null
  const couleur = (note: number) => (note >= SEUIL ? '#3f8a2a' : '#e2725b')

  return (
    <div className="vmd">
      <header className="vmd-haut">
        <h1>Jeanne Martin</h1>
        <p>67 · Parkinson's since {patient.anneeDiagnostic} · levodopa {patient.horaires.length}× a day</p>
      </header>

      <div className="vmd-carte">
        <h2>Her day today</h2>
        <svg viewBox={`0 0 ${L} ${H}`} className="vmd-graphique" role="img"
          aria-label="Score of each video test today, with medication doses taken and scheduled">
          {/* Zone ralentie (OFF), sous le seuil */}
          <rect x={G} y={y(SEUIL)} width={L - 2 * G} height={Y_BAS - y(SEUIL)} fill="#fdf0ec" />
          <line x1={G} x2={L - G} y1={y(SEUIL)} y2={y(SEUIL)} stroke="#f0b4a4" strokeWidth="2" strokeDasharray="6 6" />

          {points.length > 1 && (
            <polyline points={points.map((p) => `${x(p.t).toFixed(1)},${y(p.note).toFixed(1)}`).join(' ')}
              fill="none" stroke="#b8dc9c" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
          )}
          {points.map((p) => (
            <g key={p.id}>
              {p === dernier && <circle cx={x(p.t)} cy={y(p.note)} r="10" className="vmd-pouls" stroke={couleur(p.note)} />}
              <circle cx={x(p.t)} cy={y(p.note)} r={p.direct ? 10 : 8.5} fill={couleur(p.note)} stroke="#fff" strokeWidth="3" />
            </g>
          ))}
          {dernier && (
            <text key={dernier.id} className="vmd-etiquette" x={Math.min(L - G - 60, Math.max(G + 60, x(dernier.t)))} y={y(dernier.note) - 20}
              textAnchor="middle" fill={couleur(dernier.note)}>
              Live test · {dernier.note.toFixed(1)}
            </text>
          )}

          {/* Prises : cercle pointillé = prévue, plein = prise ; en retard : orange avec le retard */}
          {prises.map((p) => (
            <g key={p.h}>
              <circle cx={x(p.prevue)} cy={Y_PRISES} r="9" fill="none" stroke="#1d3b2a" strokeWidth="2.2" strokeDasharray="3.2 3.2" />
              {p.prise && !p.enRetard && <circle cx={x(p.prise) + 4} cy={Y_PRISES} r="9" fill="#1d3b2a" />}
              {p.prise && p.enRetard && (
                <>
                  <circle cx={x(p.prise)} cy={Y_PRISES} r="9" fill="#e2725b" />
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
          <span><i style={{ background: '#3f8a2a' }} /> Smooth (ON)</span>
          <span><i style={{ background: '#e2725b' }} /> Slowed (OFF)</span>
          <span><i style={{ background: '#1d3b2a' }} /> Dose taken</span>
          <span><i className="prevue" /> Scheduled</span>
        </div>
      </div>

      <div className="vmd-chiffres">
        <div><strong>{moyenne === null ? '–' : moyenne.toFixed(1)}</strong><span>Average score</span></div>
        <div><strong>{prisesSemaine - retards}/{prisesSemaine}</strong><span>Doses on time (7 days)</span></div>
        <div><strong>{retards}</strong><span>Late doses</span></div>
      </div>
    </div>
  )
}
