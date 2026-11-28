import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { Medicament, Patient } from '../../types'
import { alertes, declenchementBloque, sessions } from '../../lib/alertes'
import { constats, joursIntensifs, mesuresDuJour, mesuresPatient, tableauDoses } from '../../lib/analyse'
import { DUREE_PHASE_JOURS, horsHoraire, LIBELLES_MOMENT_SOIGNANT, phaseDuJour, prisesDuJour, texteEcart } from '../../lib/protocole'
import { ajouterPhase, majPatient, uid, useEtat, useMaintenant } from '../../lib/store'
import { LIBELLES_DETAILS } from '../../lib/courbe'
import { MODELE_REEL } from '../../model'
import { ajouterJours, cleJour, debutJour, fmtDate, fmtDateCourte, fmtDateLongue, fmtDuree, fmtHeure, memeJour } from '../../lib/temps'
import { age, EnteteSoignant, fr1, PastillePhase } from './commun'
import { GraphiqueJournee, LegendeJournee } from './Graphiques'
import { EvolutionPatient } from './Evolution'
import { DernierTest } from './DernierTest'

export function FichePatient() {
  const { id } = useParams()
  const e = useEtat()
  const patient = e.patients.find((p) => p.id === id)
  if (!patient) {
    return <><EnteteSoignant /><div className="page"><p>Patient introuvable.</p><Link to="/soignant">← Mes patients</Link></div></>
  }
  return <Fiche patient={patient} />
}

function Fiche({ patient }: { patient: Patient }) {
  const e = useEtat()
  const now = useMaintenant()
  const [modale, setModale] = useState<'traitement' | 'rdv' | null>(null)
  const info = phaseDuJour(e, patient, now)
  const lesAlertes = alertes(e, patient, now)
  const lesConstats = constats(e, patient, now)
  const lesSessions = sessions(e, patient.id, now)
  const toutes = mesuresPatient(e, patient.id).filter((m) => new Date(m.heure) <= now)

  // Jours disponibles pour la courbe : jours avec au moins une vidéo, 14 derniers jours.
  const jours = [...new Map(toutes.filter((m) => now.getTime() - new Date(m.heure).getTime() < 14 * 864e5)
    .map((m) => [cleJour(new Date(m.heure)), debutJour(new Date(m.heure))])).values()]
    .sort((a, b) => b.getTime() - a.getTime())
  const intensifs = joursIntensifs(e, patient, now)
  const [jourChoisi, setJourChoisi] = useState<string | null>(null)
  const jour = jours.find((j) => cleJour(j) === jourChoisi) ?? intensifs[0] ?? jours[0] ?? null
  const mesuresJour = jour ? mesuresDuJour(e, patient.id, jour) : []
  const doses = tableauDoses(e, patient, now)
  const signalements = e.signalements.filter((s) => s.patientId === patient.id).sort((a, b) => b.heure.localeCompare(a.heure))

  const lancerPhase = () => {
    const debut = debutJour(now)
    ajouterPhase({ id: uid(), patientId: patient.id, debut: debut.toISOString(),
      fin: ajouterJours(debut, DUREE_PHASE_JOURS).toISOString(), raison: 'Lancée par le soignant', type: 'manuelle' })
  }

  return (
    <>
      <EnteteSoignant />
      <div className="page pile">
        <Link to="/soignant" className="discret petit">← Mes patients</Link>

        <div className="ligne" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div className="pile" style={{ gap: 6 }}>
            <h1 style={{ fontSize: 30 }}>{patient.prenom} {patient.nom}</h1>
            <p className="discret">
              {age(patient, now)} ans · Parkinson diagnostiqué en {patient.anneeDiagnostic} · code patient <code>{patient.code}</code>
            </p>
            <div className="ligne" style={{ gap: 8 }}>
              <PastillePhase info={info} />
              {info.raison && <span className="discret petit">{info.raison}</span>}
              <span className="discret petit">· Prochain RDV : {patient.prochainRdv ? fmtDateLongue(patient.prochainRdv) : 'non fixé'}</span>
            </div>
          </div>
          <div className="ligne">
            <Link className="btn btn-principal" to={`/soignant/patient/${patient.id}/rapport`}>Rapport d'une page</Link>
            <button className="btn" onClick={lancerPhase} disabled={info.phase === 'intensive'}>Lancer une phase intensive</button>
            <button className="btn" onClick={() => setModale('traitement')}>Modifier le traitement</button>
            <button className="btn" onClick={() => setModale('rdv')}>Rendez-vous</button>
          </div>
        </div>

        <DernierTest patient={patient} />

        <div className="grille-2">
          <div className="carte">
            <p className="titre-section">Alertes</p>
            {lesAlertes.length === 0 && <p className="discret">Aucune alerte. Le patient est stable par rapport à son propre historique.</p>}
            <div className="pile" style={{ gap: 10 }}>
              {lesAlertes.map((a) => (
                <div key={a.id} className={`alerte ${a.niveau}`}>
                  <div className="barre" />
                  <div><strong>{a.titre}</strong><span className="petit">{a.detail}</span></div>
                </div>
              ))}
            </div>
            {lesAlertes.length > 0 && declenchementBloque(e, patient.id, now) && info.phase !== 'intensive' && (
              <p className="discret petit" style={{ marginTop: 10 }}>Une phase automatique a déjà eu lieu ce mois-ci : pas de nouveau déclenchement (règle anti-fausses alertes).</p>
            )}
          </div>
          <div className="carte">
            <p className="titre-section">Ce qu'il faut retenir</p>
            {lesConstats.length === 0 && <p className="discret">Pas encore assez de vidéos. Les constats apparaissent après une phase intensive.</p>}
            {lesConstats.map((c) => (
              <div key={c.titre} className={`constat ${c.important ? 'important' : ''}`}>
                <strong>{c.titre}</strong>
                <p className="petit">{c.texte}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="carte pile">
          <div className="ligne" style={{ justifyContent: 'space-between' }}>
            <p className="titre-section" style={{ margin: 0 }}>Courbe d'une journée {jour && <>· {fmtDateLongue(jour)}</>}</p>
            <div className="onglets-jours">
              {jours.map((j) => (
                <button key={cleJour(j)} className={jour && memeJour(j, jour) ? 'actif' : ''} onClick={() => setJourChoisi(cleJour(j))}>
                  {fmtDateCourte(j)}{intensifs.some((x) => memeJour(x, j)) ? ' ●' : ''}
                </button>
              ))}
            </div>
          </div>
          {jour ? (
            <>
              <GraphiqueJournee mesures={mesuresJour} prises={prisesDuJour(e, patient.id, jour).filter((p) => new Date(p.heure) <= now)} />
              <LegendeJournee />
              <p className="discret petit">Score de 0 (normal) à 4 (sévère) : plus le point est haut, plus le patient est lent. ● = jour de phase intensive.</p>
            </>
          ) : <p className="discret">Aucune vidéo sur les 14 derniers jours.</p>}
        </div>

        <div className="carte">
          <p className="titre-section">Évolution</p>
          {lesSessions.length >= 2
            ? <EvolutionPatient sessions={lesSessions} now={now} />
            : <p className="discret">Il faut au moins 2 sessions.</p>}
          <p className="discret petit">
            La note au réveil (avant la 1re prise) suit l'avancée de la maladie ; l'écart avec la note 1 h après mesure la réponse à la dose.
            Verdict « dégradation » seulement si la pente est positive et significative (intervalle de confiance à 95 % au-dessus de 0)
            et supérieure à {'0,05'} point par mois. Les vidéos filmées hors horaire sont exclues.
          </p>
        </div>

        <div className="grille-2">
          <div className="carte">
            <p className="titre-section">Prises sur les 7 derniers jours</p>
            <table className="table">
              <thead><tr><th>Horaire prévu</th><th>Prises notées</th><th>Retard moyen</th></tr></thead>
              <tbody>
                {doses.map((d) => (
                  <tr key={d.horaire}>
                    <td><strong>{d.horaire}</strong></td>
                    <td>{d.prises} / {d.prevues}</td>
                    <td>{d.retardMoyenMin === null ? '—' : `${d.retardMoyenMin > 0 ? '+' : ''}${d.retardMoyenMin} min`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="discret petit" style={{ marginTop: 8 }}>Traitement : {patient.traitement.map((m) => `${m.nom} (${m.dose})`).join(' ; ')}</p>
          </div>
          <div className="carte">
            <p className="titre-section">Signalements du patient</p>
            {signalements.length === 0 && <p className="discret">Aucun.</p>}
            {signalements.map((s) => (
              <div key={s.id} className="constat">
                <strong>{s.type === 'chute' ? 'Chute' : s.type === 'changement' ? 'Changement' : 'Autre'}</strong>
                <span className="discret petit"> · {fmtDate(s.heure)} à {fmtHeure(s.heure)}</span>
                <p className="petit">{s.texte || 'Pas de précision.'}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="carte" style={{ padding: 8 }}>
          <p className="titre-section" style={{ padding: '10px 12px 0' }}>Dernières vidéos {!MODELE_REEL && <span className="pastille pastille-neutre" style={{ marginLeft: 6, textTransform: 'none', letterSpacing: 0 }}>score simulé</span>}</p>
          <table className="table">
            <thead><tr><th>Date</th><th>Moment</th><th>Depuis la prise</th><th>Repas</th><th>Score</th><th>Mesures</th></tr></thead>
            <tbody>
              {[...toutes].reverse().slice(0, 12).map((m) => (
                <tr key={m.id}>
                  <td className="petit">{fmtDateCourte(m.heure)} · {fmtHeure(m.heure)}</td>
                  <td className="petit">
                    {LIBELLES_MOMENT_SOIGNANT[m.moment]}
                    {/* Vidéo filmée loin de son heure prévue : affichée, mais exclue des moyennes et des alertes. */}
                    {horsHoraire(m) && (
                      <span className="pastille pastille-intensive" style={{ marginLeft: 6 }} title="Exclue des moyennes et des alertes">
                        hors horaire · {texteEcart(m.ecartPrevuMin!)}
                      </span>
                    )}
                  </td>
                  <td className="petit">{m.minutesDepuisPrise === null ? '—' : fmtDuree(m.minutesDepuisPrise)}</td>
                  <td className="petit">{m.repas ? 'oui' : 'non'}</td>
                  <td><strong>{fr1(m.score)}</strong>{m.mouvementsInvolontaires && <span className="pastille pastille-alerte" style={{ marginLeft: 6 }}>involontaires</span>}</td>
                  <td className="discret petit">{Object.entries(m.details).slice(0, 3).map(([k, v]) => `${LIBELLES_DETAILS[k] ?? k} ${v}`).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modale === 'traitement' && <ModaleTraitement patient={patient} onFermer={() => setModale(null)} />}
      {modale === 'rdv' && <ModaleRdv patient={patient} onFermer={() => setModale(null)} />}
    </>
  )
}

function ModaleTraitement({ patient, onFermer }: { patient: Patient; onFermer: () => void }) {
  const now = useMaintenant()
  const [traitement, setTraitement] = useState<Medicament[]>(patient.traitement)
  const [horaires, setHoraires] = useState(patient.horaires)
  const enregistrer = () => {
    majPatient(patient.id, {
      traitement: traitement.filter((m) => m.nom.trim()), horaires: [...horaires].sort(),
      changementsTraitement: [...patient.changementsTraitement, now.toISOString()],
    })
    onFermer()
  }
  return (
    <div className="modale-fond" onClick={onFermer}>
      <div className="modale pile" onClick={(ev) => ev.stopPropagation()}>
        <h2>Modifier le traitement</h2>
        {traitement.map((m, i) => (
          <div key={i} className="grille-2" style={{ gridTemplateColumns: '1.3fr 1fr auto' }}>
            <div className="champ"><input value={m.nom} onChange={(ev) => setTraitement(traitement.map((x, j) => j === i ? { ...x, nom: ev.target.value } : x))} /></div>
            <div className="champ"><input value={m.dose} onChange={(ev) => setTraitement(traitement.map((x, j) => j === i ? { ...x, dose: ev.target.value } : x))} /></div>
            <button className="btn" onClick={() => setTraitement(traitement.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <div><button className="btn" onClick={() => setTraitement([...traitement, { nom: '', dose: '' }])}>+ Médicament</button></div>
        <div className="champ">
          <label>Horaires des prises</label>
          <div className="horaires-edit">
            {horaires.map((h, i) => (
              <span key={i} className="ligne" style={{ gap: 4 }}>
                <input type="time" value={h} onChange={(ev) => setHoraires(horaires.map((x, j) => j === i ? ev.target.value : x))}
                  style={{ border: '1px solid var(--trait)', borderRadius: 10, padding: '8px 10px' }} />
                <button className="btn" style={{ padding: '6px 9px' }} onClick={() => setHoraires(horaires.filter((_, j) => j !== i))}>✕</button>
              </span>
            ))}
            <button className="btn" onClick={() => setHoraires([...horaires, '18:00'])}>+ Prise</button>
          </div>
        </div>
        <p className="discret petit">Une phase intensive de contrôle sera programmée automatiquement dans 2 semaines, une fois le nouveau traitement stabilisé.</p>
        <div className="ligne">
          <button className="btn btn-principal" onClick={enregistrer} disabled={horaires.length < 2}>Enregistrer</button>
          <button className="btn" onClick={onFermer}>Annuler</button>
        </div>
      </div>
    </div>
  )
}

function ModaleRdv({ patient, onFermer }: { patient: Patient; onFermer: () => void }) {
  const [date, setDate] = useState(patient.prochainRdv ? cleJour(new Date(patient.prochainRdv)) : '')
  return (
    <div className="modale-fond" onClick={onFermer}>
      <div className="modale pile" onClick={(ev) => ev.stopPropagation()}>
        <h2>Prochain rendez-vous</h2>
        <div className="champ"><input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} /></div>
        <p className="discret petit">La phase intensive commence automatiquement 7 jours avant.</p>
        <div className="ligne">
          <button className="btn btn-principal" onClick={() => { majPatient(patient.id, { prochainRdv: date ? new Date(`${date}T10:00`).toISOString() : null }); onFermer() }}>Enregistrer</button>
          <button className="btn" onClick={onFermer}>Annuler</button>
        </div>
      </div>
    </div>
  )
}
