import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Medicament, Patient } from '../../types'
import { ajouterPatient, connecterPatient, uid, useEtat, useMaintenant } from '../../lib/store'
import { EnteteSoignant } from './commun'

const JOURS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']

function genererCode(existants: string[]): string {
  const lettres = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  for (;;) {
    const c = Array.from({ length: 6 }, () => lettres[Math.floor(Math.random() * lettres.length)]).join('')
    if (!existants.includes(c)) return c
  }
}

export function NouveauPatient() {
  const e = useEtat()
  const now = useMaintenant()
  const [prenom, setPrenom] = useState('')
  const [nom, setNom] = useState('')
  const [naissance, setNaissance] = useState('1958')
  const [diagnostic, setDiagnostic] = useState('2020')
  const [traitement, setTraitement] = useState<Medicament[]>([{ nom: 'Modopar (lévodopa/bensérazide)', dose: '125 mg × 4 par jour' }])
  const [horaires, setHoraires] = useState(['08:00', '12:00', '16:00', '20:00'])
  const [rdv, setRdv] = useState('')
  const [jours, setJours] = useState([1, 4])
  const [cree, setCree] = useState<Patient | null>(null)

  const valide = prenom.trim() && nom.trim() && horaires.length >= 2

  const enregistrer = () => {
    const p: Patient = {
      id: uid(), code: genererCode(e.patients.map((x) => x.code)), prenom: prenom.trim(), nom: nom.trim(),
      anneeNaissance: Number(naissance), anneeDiagnostic: Number(diagnostic),
      traitement: traitement.filter((m) => m.nom.trim()), horaires: [...horaires].sort(),
      prochainRdv: rdv ? new Date(`${rdv}T10:00`).toISOString() : null, joursEntretien: [...jours].sort(),
      changementsTraitement: [], creeLe: now.toISOString(),
    }
    ajouterPatient(p)
    setCree(p)
  }

  if (cree) {
    return (
      <>
        <EnteteSoignant />
        <div className="page" style={{ maxWidth: 640 }}>
          <div className="carte pile" style={{ textAlign: 'center', alignItems: 'center', padding: 36 }}>
            <p className="titre-section">Patient créé</p>
            <h1>{cree.prenom} {cree.nom}</h1>
            <p className="discret">Code à donner au patient pour relier son application :</p>
            <div className="code-patient">{cree.code}</div>
            <p className="discret petit">Les rappels sont programmés d'après ses horaires de prise.</p>
            <div className="ligne" style={{ justifyContent: 'center' }}>
              <Link className="btn btn-principal" to={`/soignant/patient/${cree.id}`}>Voir la fiche</Link>
              <a className="btn" href="/patient" target="_blank" onClick={() => connecterPatient(cree.id)}>Ouvrir son espace patient ↗</a>
            </div>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <EnteteSoignant />
      <div className="page pile" style={{ maxWidth: 760 }}>
        <div>
          <Link to="/soignant" className="discret petit">← Mes patients</Link>
          <h1 style={{ fontSize: 28, marginTop: 6 }}>Nouveau patient</h1>
          <p className="discret">À remplir en consultation. Le patient repart avec un code pour activer son application.</p>
        </div>

        <div className="carte pile">
          <p className="titre-section">Identité</p>
          <div className="grille-2">
            <div className="champ"><label>Prénom</label><input value={prenom} onChange={(ev) => setPrenom(ev.target.value)} /></div>
            <div className="champ"><label>Nom</label><input value={nom} onChange={(ev) => setNom(ev.target.value)} /></div>
            <div className="champ"><label>Année de naissance</label><input type="number" value={naissance} onChange={(ev) => setNaissance(ev.target.value)} /></div>
            <div className="champ"><label>Année du diagnostic</label><input type="number" value={diagnostic} onChange={(ev) => setDiagnostic(ev.target.value)} /></div>
          </div>
        </div>

        <div className="carte pile">
          <p className="titre-section">Traitement</p>
          {traitement.map((m, i) => (
            <div key={i} className="grille-2" style={{ gridTemplateColumns: '1.4fr 1fr auto' }}>
              <div className="champ"><input placeholder="Médicament" value={m.nom}
                onChange={(ev) => setTraitement(traitement.map((x, j) => j === i ? { ...x, nom: ev.target.value } : x))} /></div>
              <div className="champ"><input placeholder="Dose et fréquence" value={m.dose}
                onChange={(ev) => setTraitement(traitement.map((x, j) => j === i ? { ...x, dose: ev.target.value } : x))} /></div>
              <button className="btn" onClick={() => setTraitement(traitement.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <div><button className="btn" onClick={() => setTraitement([...traitement, { nom: '', dose: '' }])}>+ Ajouter un médicament</button></div>

          <div className="champ">
            <label>Horaires des prises de lévodopa</label>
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
            <p className="discret petit">Les vidéos sont calées sur ces horaires : réveil, après la 1re prise, avant et après la prise de l'après-midi.</p>
          </div>
        </div>

        <div className="carte pile">
          <p className="titre-section">Suivi</p>
          <div className="grille-2">
            <div className="champ">
              <label>Prochain rendez-vous</label>
              <input type="date" value={rdv} onChange={(ev) => setRdv(ev.target.value)} />
              <span className="discret petit">Une phase intensive est lancée automatiquement 7 jours avant.</span>
            </div>
            <div className="champ">
              <label>Jours de vidéo en phase d'entretien</label>
              <div className="ligne" style={{ gap: 6 }}>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <button key={d} className={`btn ${jours.includes(d) ? 'btn-principal' : ''}`} style={{ padding: '6px 10px' }}
                    onClick={() => setJours(jours.includes(d) ? jours.filter((x) => x !== d) : [...jours, d])}>{JOURS[d]}</button>
                ))}
              </div>
              <span className="discret petit">2 à 3 jours par semaine, 2 vidéos par jour.</span>
            </div>
          </div>
        </div>

        <div className="ligne">
          <button className="btn btn-principal" disabled={!valide} onClick={enregistrer}>Créer le patient et générer son code</button>
          <Link to="/soignant" className="btn">Annuler</Link>
        </div>
      </div>
    </>
  )
}
