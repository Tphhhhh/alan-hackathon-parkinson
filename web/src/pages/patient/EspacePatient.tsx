import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Patient, Signalement } from '../../types'
import { DELAI_PIC_DEBUT, journee, LIBELLES_MOMENT } from '../../lib/protocole'
import type { Journee } from '../../lib/protocole'
import { prisesPrevuesDuJour } from '../../lib/prises'
import type { PrisePrevue } from '../../lib/prises'
import {
  ajouterSignalement, annulerConfirmation, confirmerPrise, connecterPatient, PATIENTE_DEMO, uid, useEtat, useMaintenant,
} from '../../lib/store'
import { ajouterMinutes, debutJour, fmtDate, fmtDateLongue, fmtHeure, MINUTE } from '../../lib/temps'
import { Grenouille } from '../../components/Mascotte'
import type { Pose } from '../../components/Mascotte'
import { notificationsSupportees, useRappels } from './useRappels'
import { MaJournee } from './MaJournee'
import { AccueilMobile } from './AccueilMobile'
import { TELEPHONE_LEGER, usePetitEcran } from '../../lib/ecran'
import { boutique } from '../../lib/boutique'
import { GrenouilleHabillee } from '../../components/Recompenses'

export function EspacePatient() {
  const e = useEtat()
  const jeanne = e.patients.find((p) => p.id === PATIENTE_DEMO) ?? null
  // Jeanne Martin d'office : pas d'écran de choix du patient.
  useEffect(() => { if (jeanne && e.patientConnecte !== jeanne.id) connecterPatient(jeanne.id) }, [jeanne, e.patientConnecte])
  const patient = jeanne ?? e.patients.find((p) => p.id === e.patientConnecte) ?? null
  return (
    <div className="p-page">
      {patient ? <Accueil patient={patient} /> : (
        // Anciennes données sans Jeanne Martin : il suffit de réinitialiser la démo.
        <div className="p-col" style={{ paddingTop: 60 }}>
          <div className="p-carte p-centre p-etat">
            <Grenouille pose="ok-face" hauteur={150} />
            <h2 className="p-h2">Demo patient not found</h2>
            <p style={{ color: 'var(--encre-douce)' }}>Click “Reset demo” in the black bar at the top.</p>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------

/** Ce que dit la grenouille, selon la situation. Une seule information à la fois. */
function message(j: Journee, prises: PrisePrevue[], prenom: string, confirmation: { heure: Date } | null): { pose: Pose; texte: ReactNode } {
  if (confirmation) {
    const pic = j.taches.find((t) => t.statut === 'a_venir' && t.debut &&
      Math.abs(t.debut.getTime() - ajouterMinutes(confirmation.heure, DELAI_PIC_DEBUT).getTime()) < MINUTE)
    return { pose: 'ok-face', texte: <>Got it: medication taken at <strong>{fmtHeure(confirmation.heure)}</strong>.{pic && <> I’ll remind you at <strong>{fmtHeure(pic.debut!)}</strong> for the video.</>}</> }
  }
  const priseDue = prises.find((p) => p.statut === 'maintenant')
  if (priseDue) return { pose: 'montre', texte: <>Time for your <strong>{priseDue.libelle} medication</strong>. Once you’ve taken it, tap “Done”.</> }
  const maintenant = j.taches.find((t) => t.statut === 'maintenant')
  if (maintenant) return { pose: 'montre', texte: <>Time to film yourself: <strong>{LIBELLES_MOMENT[maintenant.moment].toLowerCase()}</strong>. It takes 30 seconds.</> }
  if (!j.jourVideo) {
    const prochaine = prises.find((p) => p.statut === 'a_venir')
    return { pose: 'ok-face', texte: prochaine
      ? <>No video today, {prenom}. I’ll remind you to take your medication at <strong>{fmtHeure(prochaine.prevue)}</strong>.</>
      : <>No video today, {prenom}. Enjoy the rest of your day!</> }
  }
  const restantes = j.taches.filter((t) => t.statut === 'a_venir' || t.statut === 'attente_prise')
  if (restantes.length === 0) return { pose: 'coucou', texte: <>Well done {prenom}, you’re all done for today!</> }
  const suivante = restantes[0]
  return { pose: 'ok-profil', texte: <>Next video: <strong>{suivante.debut && suivante.statut === 'a_venir' ? `at ${fmtHeure(suivante.debut)}` : suivante.quand.toLowerCase()}</strong>. I’ll let you know.</> }
}

function Accueil({ patient }: { patient: Patient }) {
  const e = useEtat()
  const now = useMaintenant()
  const navigate = useNavigate()
  const rappels = useRappels(patient)
  const [confirmation, setConfirmation] = useState<{ id: string; heure: Date } | null>(null)
  const [signaler, setSignaler] = useState(false)
  const [voirTraitement, setVoirTraitement] = useState(false)
  const petitEcran = usePetitEcran()
  // Téléphone, version allégée : pas de rappel en surimpression, la carte de l'accueil dit déjà quoi faire.
  const rappel = petitEcran && TELEPHONE_LEGER ? null : rappels.rappel
  const fermer = rappels.fermer
  // Notifications : l'autorisation est demandée au premier clic sur la page (le navigateur exige un clic du patient).
  useEffect(() => {
    if (!notificationsSupportees() || Notification.permission !== 'default') return
    const demander = () => { void Notification.requestPermission() }
    document.addEventListener('click', demander, { once: true })
    return () => document.removeEventListener('click', demander)
  }, [])
  useEffect(() => {
    document.body.classList.add('sans-defilement')
    return () => document.body.classList.remove('sans-defilement')
  }, [])
  const j = journee(e, patient, now)
  const intensive = j.info.phase === 'intensive'
  const faites = j.taches.filter((t) => t.statut === 'fait').length
  // La confirmation de prise s'efface d'elle-même au bout de 10 minutes.
  const conf = confirmation && now.getTime() - confirmation.heure.getTime() < 10 * MINUTE ? confirmation : null
  const prises = prisesPrevuesDuJour(e, patient, now)
  const [jourAffiche, setJourAffiche] = useState(() => debutJour(now))
  const m = message(j, prises, patient.prenom, conf)

  const confirmer = (p: PrisePrevue) => {
    const id = confirmerPrise(patient.id, p.prevue, now)
    setConfirmation({ id, heure: now })
  }

  return (
    <>
      {petitEcran ? (
        <AccueilMobile patient={patient} now={now} j={j} prises={prises} confirmation={conf}
          onConfirmer={confirmer}
          onAnnulerConfirmation={() => { if (conf) annulerConfirmation(conf.id); setConfirmation(null) }}
          onSignaler={() => setSignaler(true)} onTraitement={() => setVoirTraitement(true)}
        />
      ) : (<>
      {/* Toute la page tient dans l'écran, sans défilement : bandeau en haut, « Ma journée » sur toute la largeur. */}
      <div className="p-accueil">
      {/* Bandeau : marque, bonjour et pastilles à gauche ; bulle et grenouille à droite. */}
      <div className="p-hero p-hero-ligne">
        <div className="p-puces">
          <span className="marque p-marque">Rainette</span>
          <p className="p-bonjour">Hello {patient.prenom} <span><span className="p-sep">· </span>{fmtDateLongue(now)} · {fmtHeure(now)}</span></p>
          <div className="p-puces-ligne">
            {j.jourVideo && <span className="p-puce">{faites} / {j.taches.length} videos today</span>}
            {intensive && <span className="p-puce renforce" title={j.info.raison ?? ''}>Intensive week{j.info.jusquAu ? ` · until ${fmtDate(j.info.jusquAu)}` : ''}</span>}
          </div>
        </div>
        <div className="p-scene">
          <div className="p-bulle" role="status">
            {m.texte}
            {conf && <><br /><button className="p-lien" onClick={() => { annulerConfirmation(conf.id); setConfirmation(null) }}>Undo, I made a mistake</button></>}
          </div>
          <GrenouilleHabillee pose={m.pose} hauteur={120} />
        </div>
      </div>

      <div className="p-accueil-corps">
        <MaJournee patient={patient} now={now} jour={jourAffiche} setJour={setJourAffiche} onConfirmer={confirmer} liens={<>
          <button className="p-lien" onClick={() => navigate('/patient/test?moment=demande')}>Take my test</button>
          <button className="p-lien" onClick={() => setVoirTraitement(true)}>My treatment</button>
          <button className="p-lien" onClick={() => setSignaler(true)}>Report a fall</button>
          <button className="p-lien" onClick={() => navigate('/patient/boutique')}>Shop · {boutique(e).nenuphars} lily pads</button>
        </>} />
      </div>
      </div>
      </>)}

      {voirTraitement && (
        <div className="modale-fond" onClick={() => setVoirTraitement(false)}>
          <div className="modale p-traitement" style={{ fontSize: 20, display: 'grid', gap: 12 }} onClick={(ev) => ev.stopPropagation()}>
            <h2 className="p-h2" style={{ fontSize: 28 }}>My treatment</h2>
            {patient.traitement.map((x) => <p key={x.nom}><strong>{x.nom}</strong> · {x.dose}</p>)}
            <p style={{ color: 'var(--encre-douce)' }}>Scheduled doses: {[...patient.horaires].sort().join(' · ')}</p>
            {patient.prochainRdv && <p style={{ color: 'var(--encre-douce)' }}>Next appointment: {fmtDateLongue(patient.prochainRdv)}</p>}
            <button className="p-btn grand" onClick={() => setVoirTraitement(false)}>Close</button>
          </div>
        </div>
      )}

      {signaler && <ModaleSignalement patient={patient} onFermer={() => setSignaler(false)} />}

      {rappel?.type === 'prise' && (
        <div className="p-toast" role="alert">
          <Grenouille pose="montre" hauteur={80} />
          <div><strong>Time for your medication</strong><p style={{ fontSize: 20 }}>Your {rappel.prise.libelle} medication</p></div>
          <div className="p-actions">
            <button className="p-btn principal" style={{ flex: 1 }} onClick={() => { fermer(); confirmer(rappel.prise) }}>Done</button>
            <button className="p-btn" onClick={fermer}>Later</button>
          </div>
        </div>
      )}

      {rappel?.type === 'video' && (
        <div className="p-toast" role="alert">
          <Grenouille pose="montre" hauteur={80} />
          <div><strong>Time for your video</strong><p style={{ fontSize: 20 }}>{LIBELLES_MOMENT[rappel.tache.moment]} · 30 seconds</p></div>
          <div className="p-actions">
            <button className="p-btn principal" style={{ flex: 1 }} onClick={() => { fermer(); navigate(`/patient/test?moment=${rappel.tache.moment}`) }}>Film me</button>
            <button className="p-btn" onClick={fermer}>Later</button>
          </div>
        </div>
      )}
    </>
  )
}

function ModaleSignalement({ patient, onFermer }: { patient: Patient; onFermer: () => void }) {
  const now = useMaintenant()
  const [type, setType] = useState<Signalement['type']>('chute')
  const [texte, setTexte] = useState('')
  const envoyer = () => {
    ajouterSignalement({ id: uid(), patientId: patient.id, heure: now.toISOString(), type, texte: texte.trim() })
    onFermer()
  }
  return (
    <div className="modale-fond" onClick={onFermer}>
      <div className="modale" style={{ fontSize: 20, display: 'grid', gap: 18 }} onClick={(ev) => ev.stopPropagation()}>
        <h2 className="p-h2" style={{ fontSize: 28 }}>What happened?</h2>
        <div className="p-choix" style={{ gridTemplateColumns: '1fr 1fr' }}>
          {(['chute', 'changement'] as const).map((x) => (
            <button key={x} onClick={() => setType(x)} style={{ fontSize: 22, padding: 20, borderColor: type === x ? 'var(--accent)' : undefined, background: type === x ? 'var(--accent-clair)' : undefined }}>
              {x === 'chute' ? 'A fall' : 'A change'}
            </button>
          ))}
        </div>
        <textarea rows={3} value={texte} onChange={(ev) => setTexte(ev.target.value)} placeholder="A few words if you like (optional)"
          style={{ fontSize: 20, padding: 14, borderRadius: 16, border: '2px solid var(--trait)' }} />
        <p style={{ color: 'var(--encre-douce)', fontSize: 18 }}>Your neurologist will be told. In an emergency, call 15 or 112.</p>
        <div style={{ display: 'flex', gap: 12 }}>
          <button className="p-btn principal" style={{ flex: 1 }} onClick={envoyer}>Send</button>
          <button className="p-btn" onClick={onFermer}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
