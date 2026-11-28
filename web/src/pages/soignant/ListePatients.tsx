import { Link, useNavigate } from 'react-router-dom'
import { alertes, sessions } from '../../lib/alertes'
import { phaseDuJour } from '../../lib/protocole'
import { useEtat, useMaintenant } from '../../lib/store'
import { fmtDate, fmtDateCourte, fmtHeure } from '../../lib/temps'
import { age, EnteteSoignant, fr1, PastillePhase } from './commun'

export function ListePatients() {
  const e = useEtat()
  const now = useMaintenant()
  const navigate = useNavigate()

  const lignes = e.patients.map((p) => {
    const a = alertes(e, p, now)
    const derniere = e.mesures.filter((m) => m.patientId === p.id && new Date(m.heure) <= now)
      .sort((x, y) => y.heure.localeCompare(x.heure))[0]
    const s = sessions(e, p.id, now).filter((x) => x.ecart !== null)
    return { p, a, derniere, ecart: s.length ? s[s.length - 1].ecart : null, info: phaseDuJour(e, p, now) }
  }).sort((x, y) => y.a.length - x.a.length)

  const nbAlertes = lignes.reduce((n, l) => n + l.a.length, 0)
  const nbIntensifs = lignes.filter((l) => l.info.phase === 'intensive').length

  return (
    <>
      <EnteteSoignant />
      <div className="page pile">
        <div className="ligne" style={{ justifyContent: 'space-between' }}>
          <div>
            <h1 style={{ fontSize: 28 }}>Mes patients</h1>
            <p className="discret">Vous ne regardez pas ces données tous les jours : seules les alertes demandent une action.</p>
          </div>
          <Link to="/soignant/nouveau" className="btn btn-principal">+ Nouveau patient</Link>
        </div>

        <div className="kpis">
          <div className="kpi"><div className="valeur">{e.patients.length}</div><div className="libelle">patients suivis</div></div>
          <div className="kpi"><div className="valeur" style={{ color: nbAlertes ? 'var(--rouge)' : undefined }}>{nbAlertes}</div><div className="libelle">alertes en cours</div></div>
          <div className="kpi"><div className="valeur">{nbIntensifs}</div><div className="libelle">en phase intensive</div></div>
          <div className="kpi"><div className="valeur">{e.mesures.filter((m) => (now.getTime() - new Date(m.heure).getTime()) < 7 * 864e5 && new Date(m.heure) <= now).length}</div><div className="libelle">vidéos sur 7 jours</div></div>
        </div>

        <div className="carte" style={{ padding: 8 }}>
          <table className="table">
            <thead>
              <tr>
                <th>Patient</th><th>Phase</th><th>Alertes</th><th>Dernière vidéo</th><th>Réponse à la dose</th><th>Prochain RDV</th>
              </tr>
            </thead>
            <tbody>
              {lignes.map(({ p, a, derniere, ecart, info }) => (
                <tr key={p.id} className="cliquable" onClick={() => navigate(`/soignant/patient/${p.id}`)}>
                  <td>
                    <strong>{p.prenom} {p.nom}</strong>
                    <div className="discret petit">{age(p, now)} ans · diagnostic {p.anneeDiagnostic}</div>
                  </td>
                  <td><PastillePhase info={info} /></td>
                  <td>
                    {a.length
                      ? <span className="pastille pastille-alerte" title={a.map((x) => x.titre).join('\n')}>{a.length} · {a[0].titre}</span>
                      : <span className="pastille pastille-ok">RAS</span>}
                  </td>
                  <td className="petit">{derniere ? <>{fmtDateCourte(derniere.heure)} · {fmtHeure(derniere.heure)}</> : '—'}</td>
                  <td className="petit">{ecart !== null ? <>−{fr1(ecart)} point</> : '—'}</td>
                  <td className="petit">{p.prochainRdv ? fmtDate(p.prochainRdv) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="discret petit">« Réponse à la dose » : amélioration du score entre le réveil et 1 h à 1 h 30 après la 1re prise, à la dernière session. Score de 0 (normal) à 4 (sévère).</p>
      </div>
    </>
  )
}
