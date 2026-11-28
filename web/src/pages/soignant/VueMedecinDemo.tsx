// Vue médecin de la démo (pitch de 2 min, en anglais) : une seule courbe, lisible en deux secondes.
// Chaque point = un test vidéo de 30 s, chaque pilule = une prise de médicament, sur les 3 derniers jours et aujourd'hui.
// L'historique est fabriqué pour la démo (« elle fait ce test depuis des semaines ») ; les tests faits en direct
// côté patient (source « modele ») s'ajoutent sur la courbe d'aujourd'hui, le dernier mis en avant.

import type { Mesure } from '../../types'
import { PATIENTE_DEMO, useEtat, useMaintenant } from '../../lib/store'
import { ajouterJours, ajouterMinutes, aHoraire, debutJour, memeJour, MINUTE } from '../../lib/temps'

const NB_JOURS = 4 // 3 jours passés + aujourd'hui
const H_DEBUT = 6
const H_FIN = 22
// Géométrie du graphique (unités du viewBox)
const L = 1120
const H = 390
const M = { gauche: 64, droite: 24, haut: 44, bas: 46 }
const LARGEUR_JOUR = (L - M.gauche - M.droite) / NB_JOURS
const HAUTEUR = H - M.haut - M.bas
const Y_MAX = 4

interface Point { t: Date; score: number; direct: boolean; id: string }

/** Pseudo-aléatoire stable dans [-1, 1] : la courbe de démo est la même à chaque chargement. */
function bruit(cle: string): number {
  let h = 2166136261
  for (const c of cle) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) }
  return ((h >>> 0) % 2001) / 1000 - 1
}

/** Tests d'une journée typique en fin de dose : OFF au réveil, ON 1 h après chaque prise, ça remonte avant la suivante. */
function testsSimules(jour: Date, prises: Date[]): Point[] {
  if (!prises.length) return []
  const k = jour.toDateString()
  const pts: Point[] = [{ t: ajouterMinutes(prises[0], -45), score: 2.4 + 0.2 * bruit(`${k}r`), direct: false, id: `${k}r` }]
  prises.forEach((p, i) => {
    if (i > 0) pts.push({ t: ajouterMinutes(p, -15), score: (i === 2 ? 2.15 : 1.85) + 0.2 * bruit(`${k}a${i}`), direct: false, id: `${k}a${i}` })
    pts.push({ t: ajouterMinutes(p, 60), score: 0.75 + 0.15 * bruit(`${k}p${i}`), direct: false, id: `${k}p${i}` })
  })
  return pts
}

const heure = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const un = (v: number) => (Math.round(v * 10) / 10).toFixed(1)

export function VueMedecinDemo() {
  const e = useEtat()
  const now = useMaintenant()
  const patient = e.patients.find((p) => p.id === PATIENTE_DEMO)
  if (!patient) return <div className="vmd"><p>Demo patient not found: reset the demo (Shift + D).</p></div>

  const aujourdhui = debutJour(now)
  const jours = Array.from({ length: NB_JOURS }, (_, i) => ajouterJours(aujourdhui, i - NB_JOURS + 1))
  const enDirect: Mesure[] = e.mesures.filter((m) => m.patientId === patient.id && m.source === 'modele')

  const x = (d: Date) => {
    const j = jours.findIndex((jour) => memeJour(jour, d))
    const h = Math.min(H_FIN, Math.max(H_DEBUT, d.getHours() + d.getMinutes() / 60))
    return M.gauche + j * LARGEUR_JOUR + ((h - H_DEBUT) / (H_FIN - H_DEBUT)) * LARGEUR_JOUR
  }
  const y = (s: number) => M.haut + (1 - Math.min(Y_MAX, Math.max(0, s)) / Y_MAX) * HAUTEUR

  const parJour = jours.map((jour) => {
    // Prises : celles enregistrées ce jour-là, sinon les horaires prévus. Jamais dans le futur.
    const notees = e.prises.filter((p) => p.patientId === patient.id && memeJour(new Date(p.heure), jour)).map((p) => new Date(p.heure))
    const prises = (notees.length ? notees : patient.horaires.map((h) => aHoraire(h, jour)))
      .filter((d) => d <= now).sort((a, b) => a.getTime() - b.getTime())
    const directs: Point[] = enDirect.filter((m) => memeJour(new Date(m.heure), jour))
      .map((m) => ({ t: new Date(m.heure), score: m.score, direct: true, id: m.id }))
    const simules = testsSimules(jour, patient.horaires.map((h) => aHoraire(h, jour)))
      .filter((p) => p.t <= now && !directs.some((d) => Math.abs(d.t.getTime() - p.t.getTime()) < 40 * MINUTE))
    const points = [...simules, ...directs].sort((a, b) => a.t.getTime() - b.t.getTime())
    return { jour, prises, points }
  })

  const tousDirects = parJour.flatMap((j) => j.points.filter((p) => p.direct))
  const dernier = tousDirects[tousDirects.length - 1]
  const dernierePriseAvant = dernier && parJour.flatMap((j) => j.prises).filter((p) => p <= dernier.t).pop()
  const nbTests = e.mesures.filter((m) => m.patientId === patient.id).length
  const depuis = new Date(patient.creeLe).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

  // Encadré du dernier test : en haut du graphique (au-dessus de la courbe), relié au point par un trait.
  // Si le point est tout en haut, l'encadré passe en dessous.
  const BW = 200
  const BH = 86
  const bulle = dernier && (() => {
    const bx = Math.min(L - M.droite - BW, Math.max(M.gauche, x(dernier.t) - BW / 2))
    const enHaut = y(dernier.score) - 14 > M.haut + 4 + BH
    const by = enHaut ? M.haut + 4 : y(dernier.score) + 16
    const ilYA = (now.getTime() - dernier.t.getTime()) / MINUTE
    return { bx, by, enHaut, titre: ilYA >= 0 && ilYA < 30 ? 'Just now' : `Today ${heure(dernier.t)}` }
  })()

  return (
    <div className="vmd">
      <header className="vmd-haut">
        <h1>Jeanne Martin <span>67 · Parkinson's since {patient.anneeDiagnostic}</span></h1>
        <p className="vmd-traitement">Levodopa {patient.horaires.length}× a day · {[...patient.horaires].sort().join(' · ')}</p>
      </header>

      <div className="carte vmd-carte">
        <div className="vmd-titre">
          <h2>How Jeanne moves through the day</h2>
          <p>Tracking since {depuis} · {nbTests} video tests</p>
        </div>

        <svg viewBox={`0 0 ${L} ${H}`} className="vmd-graphique" role="img" aria-label="Symptom severity of each video test, with medication intakes, over the last 4 days">
          {/* Zones ON / OFF */}
          <rect x={M.gauche} y={y(1)} width={L - M.gauche - M.droite} height={y(0) - y(1)} fill="#e5f3ea" />
          <rect x={M.gauche} y={y(Y_MAX)} width={L - M.gauche - M.droite} height={y(2) - y(Y_MAX)} fill="#fbe9e7" />
          <text x={M.gauche + 10} y={y(0) - 10} className="vmd-zone on">ON · medication working</text>
          <text x={M.gauche + 10} y={y(Y_MAX) + 20} className="vmd-zone off">OFF · symptoms back</text>

          {/* Axe des scores */}
          {[0, 1, 2, 3, 4].map((s) => (
            <g key={s}>
              <line x1={M.gauche} x2={L - M.droite} y1={y(s)} y2={y(s)} stroke="rgba(30,45,34,.08)" />
              <text x={M.gauche - 12} y={y(s) + 5} textAnchor="end" className="vmd-axe">{s}</text>
            </g>
          ))}
          <text transform={`translate(18 ${M.haut + HAUTEUR / 2}) rotate(-90)`} textAnchor="middle" className="vmd-axe">Severity (0 = normal)</text>

          {parJour.map(({ jour, prises, points }, j) => (
            <g key={jour.toDateString()}>
              {/* Séparation et nom du jour */}
              {j > 0 && <line x1={M.gauche + j * LARGEUR_JOUR} x2={M.gauche + j * LARGEUR_JOUR} y1={M.haut - 30} y2={y(0)} stroke="rgba(30,45,34,.25)" />}
              <text x={M.gauche + (j + 0.5) * LARGEUR_JOUR} y={H - 14} textAnchor="middle" className={`vmd-jour ${j === NB_JOURS - 1 ? 'auj' : ''}`}>
                {j === NB_JOURS - 1 ? 'Today' : jour.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}
              </text>

              {/* Prises : pilule en haut et trait pointillé */}
              {prises.map((p) => (
                <g key={p.getTime()}>
                  <line x1={x(p)} x2={x(p)} y1={M.haut - 8} y2={y(0)} stroke="var(--accent)" strokeDasharray="3 5" strokeWidth="1.5" opacity=".55" />
                  <g transform={`translate(${x(p)} ${M.haut - 22}) rotate(-35)`}>
                    <rect x="-11" y="-5.5" width="22" height="11" rx="5.5" fill="#fff" stroke="var(--accent)" strokeWidth="1.6" />
                    <path d="M0 -5.5 H5.5 A5.5 5.5 0 0 1 5.5 5.5 H0 Z" fill="var(--accent)" />
                  </g>
                </g>
              ))}

              {/* Tests de la journée */}
              {points.length > 1 && (
                <polyline points={points.map((p) => `${x(p.t).toFixed(1)},${y(p.score).toFixed(1)}`).join(' ')}
                  fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              )}
              {points.map((p) => p.direct ? (
                <g key={p.id}>
                  {p === dernier && <circle cx={x(p.t)} cy={y(p.score)} r="9" className="vmd-pouls" />}
                  <circle cx={x(p.t)} cy={y(p.score)} r="8" fill="var(--rouge)" stroke="#fff" strokeWidth="2.5" />
                </g>
              ) : (
                <circle key={p.id} cx={x(p.t)} cy={y(p.score)} r="4.5" fill="#fff" stroke="var(--accent)" strokeWidth="2" />
              ))}
            </g>
          ))}

          {/* Dernier test en direct */}
          {dernier && bulle && (
            <g key={dernier.id} className="vmd-bulle">
              <line x1={x(dernier.t)} x2={x(dernier.t)} y1={bulle.enHaut ? bulle.by + BH : bulle.by} y2={bulle.enHaut ? y(dernier.score) - 10 : y(dernier.score) + 10}
                stroke="var(--rouge)" strokeWidth="1.5" />
              <rect x={bulle.bx} y={bulle.by} width={BW} height={BH} rx="12" fill="#fff" stroke="var(--rouge)" strokeWidth="1.5" />
              <text x={bulle.bx + 14} y={bulle.by + 22} className="vmd-bulle-titre">{bulle.titre}</text>
              <text x={bulle.bx + 14} y={bulle.by + 54} className="vmd-bulle-score">{un(dernier.score)}<tspan className="vmd-bulle-sur" dx="4">/ 4</tspan></text>
              {dernierePriseAvant && (
                <text x={bulle.bx + 14} y={bulle.by + 75} className="vmd-bulle-detail">
                  {Math.round((dernier.t.getTime() - dernierePriseAvant.getTime()) / MINUTE)} min after medication
                </text>
              )}
            </g>
          )}
        </svg>

        <div className="vmd-legende">
          <span><svg width="26" height="14" viewBox="-13 -7 26 14"><g transform="rotate(-35)"><rect x="-11" y="-5.5" width="22" height="11" rx="5.5" fill="#fff" stroke="var(--accent)" strokeWidth="1.6" /><path d="M0 -5.5 H5.5 A5.5 5.5 0 0 1 5.5 5.5 H0 Z" fill="var(--accent)" /></g></svg> Medication</span>
          <span><svg width="14" height="14"><circle cx="7" cy="7" r="4.5" fill="#fff" stroke="var(--accent)" strokeWidth="2" /></svg> 30-second video test</span>
          <span><svg width="18" height="18"><circle cx="9" cy="9" r="7" fill="var(--rouge)" stroke="#fff" strokeWidth="2" /></svg> Live test</span>
        </div>

        <p className="vmd-message">
          <strong>Each dose works, but symptoms come back before the next one.</strong> End-of-dose wearing-off:
          worth adjusting dose timing at the next visit.
        </p>
      </div>
    </div>
  )
}
