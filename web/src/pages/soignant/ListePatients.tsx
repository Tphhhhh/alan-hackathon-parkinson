// Accueil du soignant, volontairement simple : une molette pour choisir le patient, puis l'essentiel sur lui.
// La molette s'ouvre sur le patient le plus urgent (alertes graves d'abord).

import { useRef, useState } from 'react'
import type { WheelEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Alerte } from '../../lib/alertes'
import { alertes, sessions } from '../../lib/alertes'
import { phaseDuJour } from '../../lib/protocole'
import { useEtat, useMaintenant } from '../../lib/store'
import { ajouterJours, fmtDate, fmtDateCourte, fmtHeure, JOUR } from '../../lib/temps'
import { age, EnteteSoignant, fr1, PastillePhase } from './commun'
import { EvolutionPatient } from './Evolution'

/** Urgence d'un patient : une alerte « haute » (chute, mouvements involontaires) pèse plus lourd. */
const urgence = (a: Alerte[]) => a.reduce((n, x) => n + (x.niveau === 'haute' ? 10 : 3), 0)

export function ListePatients() {
  const e = useEtat()
  const now = useMaintenant()
  const navigate = useNavigate()

  const lignes = e.patients.map((p) => {
    const a = [...alertes(e, p, now)].sort((x, y) => (x.niveau === y.niveau ? 0 : x.niveau === 'haute' ? -1 : 1))
    const derniere = e.mesures.filter((m) => m.patientId === p.id && new Date(m.heure) <= now)
      .sort((x, y) => y.heure.localeCompare(x.heure))[0]
    const s = sessions(e, p.id, now)
    const completes = s.filter((x) => x.ecart !== null && x.jour >= ajouterJours(now, -30))
    const rdvDans = p.prochainRdv ? Math.ceil((new Date(p.prochainRdv).getTime() - now.getTime()) / JOUR) : null
    return { p, a, derniere, s, ecart: completes.length ? completes[completes.length - 1].ecart : null, info: phaseDuJour(e, p, now), rdvDans }
  }).sort((x, y) => urgence(y.a) - urgence(x.a) || (x.rdvDans ?? 999) - (y.rdvDans ?? 999))

  const [choisi, setChoisi] = useState(0)
  const i = Math.min(choisi, Math.max(0, lignes.length - 1))
  const aller = (n: number) => setChoisi(Math.max(0, Math.min(lignes.length - 1, n)))

  // Molette de la souris : un cran = un patient (on ignore les petits mouvements et les rafales).
  const dernierCran = useRef(0)
  const surMolette = (ev: WheelEvent) => {
    const d = Math.abs(ev.deltaY) > Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX
    if (Math.abs(d) < 20 || performance.now() - dernierCran.current < 350) return
    dernierCran.current = performance.now()
    aller(i + (d > 0 ? 1 : -1))
  }

  const l = lignes[i]

  return (
    <>
      <EnteteSoignant />
      <div className="page pile">
        <div className="ligne" style={{ justifyContent: 'space-between' }}>
          <div>
            <h1 style={{ fontSize: 28 }}>Mes patients</h1>
            <p className="discret">{now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          </div>
          <Link to="/soignant/nouveau" className="btn btn-principal">+ Nouveau patient</Link>
        </div>

        {/* Molette de sélection du patient. */}
        <div className="molette" onWheel={surMolette} tabIndex={0} aria-label="Choisir un patient"
          onKeyDown={(ev) => {
            if (ev.key === 'ArrowRight') aller(i + 1)
            if (ev.key === 'ArrowLeft') aller(i - 1)
            if (ev.key === 'Enter' && l) navigate(`/soignant/patient/${l.p.id}`)
          }}>
          <button className="molette-fleche" onClick={() => aller(i - 1)} disabled={i === 0} aria-label="Patient précédent">‹</button>
          <div className="molette-fenetre">
            <div className="molette-piste" style={{ transform: `translateX(calc(-${i} * var(--pas-molette)))` }}>
              {lignes.map(({ p, a }, n) => {
                const statut = a.some((x) => x.niveau === 'haute') ? 'haute' : a.length ? 'moyenne' : 'ok'
                return (
                  <button key={p.id} className={`molette-patient ${n === i ? 'choisi' : ''} ${Math.abs(n - i) > 1 ? 'loin' : ''}`}
                    onClick={() => (n === i ? navigate(`/soignant/patient/${p.id}`) : aller(n))} aria-current={n === i}>
                    <span className={`molette-avatar ${statut}`}>
                      {`${p.prenom[0] ?? ''}${p.nom[0] ?? ''}`.toUpperCase()}
                      {a.length > 0 && <span className="molette-badge">{a.length}</span>}
                    </span>
                    <span className="molette-nom">{p.prenom} {p.nom}</span>
                  </button>
                )
              })}
            </div>
          </div>
          <button className="molette-fleche" onClick={() => aller(i + 1)} disabled={i === lignes.length - 1} aria-label="Patient suivant">›</button>
        </div>
        <p className="discret petit" style={{ textAlign: 'center', marginTop: -6 }}>
          {i + 1} / {lignes.length} · tournez la molette ou cliquez sur un patient
        </p>

        {/* L'essentiel sur le patient choisi. */}
        {l && (
          <div className="carte tb-patient">
            <div className="tb-patient-tete">
              <div>
                <h2>{l.p.prenom} {l.p.nom}</h2>
                <span className="discret">{age(l.p, now)} ans · Parkinson diagnostiqué en {l.p.anneeDiagnostic}</span>
              </div>
              <PastillePhase info={l.info} />
            </div>

            {l.a.length
              ? (
                <ul className="tb-alertes">
                  {l.a.map((x) => (
                    <li key={x.id} className={x.niveau}><strong>{x.titre}</strong><span>{x.detail}</span></li>
                  ))}
                </ul>
              )
              : <p className="tb-ras">Aucune alerte : rien à faire pour ce patient.</p>}

            <EvolutionPatient sessions={l.s} now={now} hauteur={260} />

            <div className="tb-patient-bas">
              <div className="tb-chiffres">
                <div><span>Réponse à la dose</span><strong>{l.ecart !== null ? `−${fr1(l.ecart)} point` : '—'}</strong></div>
                <div><span>Dernière vidéo</span><strong>{l.derniere ? `${fmtDateCourte(l.derniere.heure)} · ${fmtHeure(l.derniere.heure)}` : '—'}</strong></div>
                <div><span>Prochain rendez-vous</span><strong>{l.p.prochainRdv ? `${fmtDate(l.p.prochainRdv)}${l.rdvDans !== null && l.rdvDans >= 0 ? ` · dans ${l.rdvDans} j` : ''}` : '—'}</strong></div>
              </div>
            </div>

            <button className="btn btn-principal tb-ouvrir-fiche" onClick={() => navigate(`/soignant/patient/${l.p.id}`)}>Ouvrir la fiche →</button>
          </div>
        )}
      </div>
    </>
  )
}
