// « Ma journée » : médicaments et vidéos regroupés par prise (une colonne par prise), faits ou non.
// Flèches pour passer d'un jour à l'autre ; le bouton « Calendrier » ouvre le mois pour choisir un jour.
// Aujourd'hui, les boutons « C'est fait » et « Me filmer » apparaissent sur la ligne concernée quand c'est l'heure.

import { Fragment, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Patient } from '../../types'
import type { PrisePrevue } from '../../lib/prises'
import { bilanJour, periode, recapJour } from '../../lib/recap'
import type { BilanJour, LigneRecap } from '../../lib/recap'
import { useEtat } from '../../lib/store'
import { ajouterJours, debutJour, fmtDateLongue, fmtHeure, memeJour } from '../../lib/temps'
import { IconeCamera, IconeCoche, IconePilule } from '../../components/Icones'

/** `liens` : liens affichés en bas de la carte (je me sens bloqué(e), mon traitement…). */
export function MaJournee({ patient, now, jour, setJour, onConfirmer, liens }: {
  patient: Patient; now: Date; jour: Date; setJour: (j: Date) => void; onConfirmer: (p: PrisePrevue) => void; liens?: ReactNode
}) {
  const e = useEtat()
  const [calendrier, setCalendrier] = useState(false)
  const per = periode(jour, now)
  const lignes = recapJour(e, patient, jour, now)
  const horairesTries = [...patient.horaires].sort()
  const rangees = RANGEES.filter((r) => lignes.some((l) => l.ordre === r.ordre))
  const titre = per === 'aujourdhui' ? 'Today' : memeJour(jour, ajouterJours(now, -1)) ? 'Yesterday'
    : memeJour(jour, ajouterJours(now, 1)) ? 'Tomorrow' : null

  return (
    <div className="p-carte p-journee">
      <div className="p-journee-tete">
        <button className="p-fleche" onClick={() => setJour(ajouterJours(jour, -1))} aria-label="Previous day">‹</button>
        <div className="p-journee-titre">
          <strong>{titre ?? fmtDateLongue(jour)}</strong>
          {titre && <span>{fmtDateLongue(jour)}</span>}
        </div>
        <button className="p-fleche" onClick={() => setJour(ajouterJours(jour, 1))} aria-label="Next day">›</button>
      </div>

      {lignes.length === 0
        ? <p className="p-journee-vide">Nothing planned that day.</p>
        : (
          // Les rangées s'étirent pour occuper la hauteur disponible, sans jamais devenir plus petites que leur contenu.
          <div className="p-tableau" style={{
            gridTemplateColumns: `minmax(110px, 190px) repeat(${horairesTries.length}, minmax(0, 1fr))`,
            gridTemplateRows: `auto repeat(${rangees.length}, minmax(min-content, 1fr))`,
          }}>
            <span />
            {horairesTries.map((h, g) => (
              <div key={h} className="p-tab-entete">
                <strong>{h.replace(/^0/, '')}</strong>
                <span>{ordinal(g + 1)} dose</span>
              </div>
            ))}
            {rangees.map((r) => (
              <Fragment key={r.ordre}>
                <div className="p-tab-rangee">{r.ordre === 1 ? <IconePilule taille={32} /> : <IconeCamera taille={32} />} {r.titre}</div>
                {horairesTries.map((h, g) => (
                  <div key={h} className="p-tab-case">
                    {lignes.filter((l) => l.groupe === g && l.ordre === r.ordre).map((l) => (
                      <Case key={l.id} l={l} aujourdhui={per === 'aujourdhui'} onConfirmer={onConfirmer} />
                    ))}
                  </div>
                ))}
              </Fragment>
            ))}
          </div>
        )}

      <div className="p-journee-pied">
        <button className="p-btn" onClick={() => setCalendrier(true)}>Calendar</button>
        {per !== 'aujourdhui' && <button className="p-btn" onClick={() => setJour(debutJour(now))}>Back to today</button>}
        {liens && <div className="p-journee-liens">{liens}</div>}
      </div>

      {calendrier && (
        <div className="modale-fond" onClick={() => setCalendrier(false)}>
          <div className="modale p-modale-cal" onClick={(ev) => ev.stopPropagation()}>
            <Calendrier patient={patient} now={now} jour={jour} onChoisir={(j) => { setJour(j); setCalendrier(false) }} />
            <button className="p-btn grand" onClick={() => setCalendrier(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** « 1re », « 2e », « 3e »… */
const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`

/** Les rangées du tableau, dans l'ordre (voir LigneRecap.ordre). */
const RANGEES = [
  { ordre: 0, titre: 'Video before' },
  { ordre: 1, titre: 'Medication' },
  { ordre: 2, titre: 'Video after' },
  { ordre: 3, titre: 'Extra test' },
]

/** Une case du tableau : un médicament ou une vidéo, avec son état et le bouton s'il faut agir maintenant. */
function Case({ l, aujourdhui, onConfirmer }: { l: LigneRecap; aujourdhui: boolean; onConfirmer: (p: PrisePrevue) => void }) {
  const fait = l.etat === 'fait'
  let texte: string
  let action: ReactNode = null
  if (l.type === 'prise') {
    texte = fait ? l.detail : l.etat === 'manque' ? 'Not recorded' : 'To take'
    // « C'est fait » dès 1 h avant l'heure prévue, pour enregistrer l'heure exacte de la prise.
    if (aujourdhui && l.prise?.confirmable) {
      action = <button className={`p-btn ${l.etat === 'maintenant' ? 'principal' : ''}`} onClick={() => onConfirmer(l.prise!)}><IconeCoche taille={28} /> Done</button>
    }
  } else {
    const reveil = l.tache?.moment === 'reveil'
    texte = fait ? l.detail : l.etat === 'manque' ? 'Not done'
      : reveil ? 'On waking up' : l.heure ? `at ${fmtHeure(l.heure)}` : '1 hour after your dose'
    // Le patient peut filmer à tout moment de la journée (le délai réel depuis la prise est enregistré avec la vidéo).
    // Le bouton est mis en avant (vert) seulement à l'heure prévue.
    if (aujourdhui && !fait && l.tache) {
      action = <Link className={`p-btn ${l.etat === 'maintenant' ? 'principal' : ''}`} to={`/patient/test?moment=${l.tache.moment}`}><IconeCamera taille={28} /> Film me</Link>
    }
  }
  return (
    <div className={`p-case ${l.type === 'prise' ? 'medicament' : 'video'} ${l.etat}`}>
      <div className="p-case-haut">
        <span className="p-case-texte">{texte}</span>
        {fait && <span className="p-case-coche" aria-hidden="true">✓</span>}
      </div>
      {action}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Calendrier du mois, ouvert par le bouton « Calendrier ».

const JOURS_SEMAINE = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const LEGENDE: { bilan: BilanJour; texte: string }[] = [
  { bilan: 'complet', texte: 'All done' },
  { bilan: 'incomplet', texte: 'Something is missing' },
  { bilan: 'prevu', texte: 'Videos planned' },
]
const premierDuMois = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1)
const cleMois = (d: Date) => d.getFullYear() * 12 + d.getMonth()

export function Calendrier({ patient, now, jour, onChoisir }: {
  patient: Patient; now: Date; jour: Date; onChoisir: (j: Date) => void
}) {
  const e = useEtat()
  const [mois, setMois] = useState(() => premierDuMois(jour))
  // Si le jour affiché change de mois (flèches de « Ma journée »), le calendrier suit.
  const [moisDuJour, setMoisDuJour] = useState(cleMois(jour))
  if (cleMois(jour) !== moisDuJour) {
    setMoisDuJour(cleMois(jour))
    setMois(premierDuMois(jour))
  }

  const decalage = (mois.getDay() + 6) % 7 // lundi en premier
  const nbJours = new Date(mois.getFullYear(), mois.getMonth() + 1, 0).getDate()
  const cases: (Date | null)[] = [
    ...Array.from({ length: decalage }, () => null),
    ...Array.from({ length: nbJours }, (_, i) => new Date(mois.getFullYear(), mois.getMonth(), i + 1)),
  ]
  const nomMois = mois.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

  return (
    <div className="p-carte p-calendrier">
      <div className="p-journee-tete">
        <button className="p-fleche" onClick={() => setMois(new Date(mois.getFullYear(), mois.getMonth() - 1, 1))} aria-label="Previous month">‹</button>
        <div className="p-journee-titre"><strong style={{ textTransform: 'capitalize' }}>{nomMois}</strong></div>
        <button className="p-fleche" onClick={() => setMois(new Date(mois.getFullYear(), mois.getMonth() + 1, 1))} aria-label="Next month">›</button>
      </div>
      <div className="p-cal-grille">
        {JOURS_SEMAINE.map((j) => <span key={j} className="p-cal-entete">{j}</span>)}
        {cases.map((d, i) => d
          ? <button key={i} className={`p-cal-jour ${bilanJour(e, patient, d, now)} ${memeJour(d, now) ? 'aujourdhui' : ''} ${memeJour(d, jour) ? 'choisi' : ''}`}
              onClick={() => onChoisir(d)} aria-label={d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}>{d.getDate()}</button>
          : <span key={i} />)}
      </div>
      <div className="p-cal-legende">
        {LEGENDE.map((x) => <span key={x.bilan}><i className={`p-cal-pastille ${x.bilan}`} /> {x.texte}</span>)}
      </div>
    </div>
  )
}
