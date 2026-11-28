import { Link, useParams } from 'react-router-dom'
import { alertes, sessions } from '../../lib/alertes'
import { constats, joursIntensifs, journeeType, mesuresDuJour, tableauDoses } from '../../lib/analyse'
import { LIBELLES_MOMENT_SOIGNANT, phaseDuJour } from '../../lib/protocole'
import { useEtat, useMaintenant } from '../../lib/store'
import { MODELE_REEL } from '../../model'
import { fmtDate, fmtDateLongue, fmtHeureDecimale } from '../../lib/temps'
import { age, EnteteSoignant, fr1 } from './commun'
import { GraphiqueTendance } from './Graphiques'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, XAxis, YAxis, LabelList } from 'recharts'

export function Rapport() {
  const { id } = useParams()
  const e = useEtat()
  const now = useMaintenant()
  const patient = e.patients.find((p) => p.id === id)
  if (!patient) return <><EnteteSoignant /><div className="page">Patient introuvable.</div></>

  const jours = joursIntensifs(e, patient, now).slice(0, 7)
  const type = journeeType(e, patient, now)
  const lesConstats = constats(e, patient, now)
  const lesAlertes = alertes(e, patient, now)
  const doses = tableauDoses(e, patient, now)
  const lesSessions = sessions(e, patient.id, now).slice(-20)
  const nbVideos = jours.reduce((n, j) => n + mesuresDuJour(e, patient.id, j).length, 0)
  const info = phaseDuJour(e, patient, now)

  return (
    <>
      <EnteteSoignant />
      <div className="barre-impression">
        <Link className="btn" to={`/soignant/patient/${patient.id}`}>← Fiche patient</Link>
        <button className="btn btn-principal" onClick={() => window.print()}>Imprimer / enregistrer en PDF</button>
      </div>
      <div className="rapport">
        <div className="ligne" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'nowrap' }}>
          <div style={{ flex: 1 }}>
            <h1>{patient.prenom} {patient.nom} · {age(patient, now)} ans</h1>
            <p className="discret">Parkinson diagnostiqué en {patient.anneeDiagnostic} · {patient.traitement.map((m) => `${m.nom} ${m.dose}`).join(' ; ')}</p>
          </div>
          <div style={{ textAlign: 'right' }} className="discret">
            <div>Rapport du {fmtDateLongue(now)}</div>
            {jours.length > 0 && <div>Phase intensive : {fmtDate(jours[jours.length - 1])} → {fmtDate(jours[0])} ({nbVideos} vidéos)</div>}
            {patient.prochainRdv && <div>Consultation : {fmtDateLongue(patient.prochainRdv)}</div>}
          </div>
        </div>

        <h2>Ce qu'il faut retenir</h2>
        {lesConstats.length ? (
          <ul>{lesConstats.map((c) => <li key={c.titre}><strong>{c.titre}.</strong> {c.texte}</li>)}</ul>
        ) : <p className="discret">Pas encore de phase intensive complète.</p>}

        {lesAlertes.length > 0 && (
          <>
            <h2>Alertes</h2>
            <ul>{lesAlertes.map((a) => <li key={a.id}><strong>{a.titre}.</strong> {a.detail}</li>)}</ul>
          </>
        )}

        <div className="grille-2" style={{ gap: 18 }}>
          <div>
            <h2>Journée type (moyenne de la phase intensive)</h2>
            {type.length >= 2 ? (
              <ResponsiveContainer width="100%" height={190}>
                <LineChart data={type.map((t) => ({ ...t, libelle: `${LIBELLES_MOMENT_SOIGNANT[t.moment]} ${fmtHeureDecimale(t.heure)}` }))}
                  margin={{ top: 20, right: 20, bottom: 0, left: -20 }}>
                  <CartesianGrid stroke="#efebe4" vertical={false} />
                  <XAxis type="number" dataKey="heure" domain={[6, 20]} ticks={[6, 8, 10, 12, 14, 16, 18, 20]} tickFormatter={(h: number) => `${h}h`} fontSize={10} />
                  <YAxis domain={[0, 4]} ticks={[0, 1, 2, 3, 4]} fontSize={10} />
                  <Line dataKey="score" stroke="#1d2a2f" strokeWidth={2} dot={{ r: 4, fill: '#2f6b2a' }} isAnimationActive={false}>
                    <LabelList dataKey="score" position="top" fontSize={10} formatter={(v) => (typeof v === 'number' ? fr1(v) : '')} />
                  </Line>
                </LineChart>
              </ResponsiveContainer>
            ) : <p className="discret">Données insuffisantes.</p>}
            <p className="discret" style={{ fontSize: 10.5 }}>Score de 0 (normal) à 4 (sévère). Points : réveil, pic matin, fin de dose, pic après-midi.</p>
          </div>
          <div>
            <h2>Évolution avant / après la 1re prise</h2>
            {lesSessions.length >= 2 ? <GraphiqueTendance sessions={lesSessions} hauteur={190} /> : <p className="discret">Données insuffisantes.</p>}
          </div>
        </div>

        <h2>Prises des 7 derniers jours</h2>
        <table className="table">
          <thead><tr><th>Horaire prévu</th><th>Prises notées</th><th>Retard moyen</th></tr></thead>
          <tbody>
            {doses.map((d) => (
              <tr key={d.horaire}>
                <td>{d.horaire}</td><td>{d.prises} / {d.prevues}</td>
                <td>{d.retardMoyenMin === null ? '—' : `${d.retardMoyenMin > 0 ? '+' : ''}${d.retardMoyenMin} min`}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="discret" style={{ fontSize: 10.5, marginTop: 16, borderTop: '1px solid var(--trait)', paddingTop: 8 }}>
          Rapport généré par Rainette. Mesures issues d'un test vidéo de 30 s (tapotements pouce-index, item 3.4 du MDS-UPDRS) fait à domicile, comparées
          à l'historique du patient. Aide au suivi : ne remplace pas l'examen clinique. L'application ne modifie jamais le traitement.
          {info.phase === 'intensive' && ' Phase intensive en cours : le rapport se complète chaque jour.'}
          {!MODELE_REEL && ' Prototype : scores simulés, modèle d’analyse vidéo en cours d’intégration.'}
        </p>
      </div>
    </>
  )
}
