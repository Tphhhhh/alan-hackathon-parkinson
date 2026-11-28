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
            <h2 className="p-h2">Patiente de démo introuvable</h2>
            <p style={{ color: 'var(--encre-douce)' }}>Cliquez sur « Réinitialiser la démo » dans la barre noire en haut.</p>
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
    return { pose: 'ok-face', texte: <>C'est noté : médicament pris à <strong>{fmtHeure(confirmation.heure)}</strong>.{pic && <> Je vous préviens à <strong>{fmtHeure(pic.debut!)}</strong> pour la vidéo.</>}</> }
  }
  const priseDue = prises.find((p) => p.statut === 'maintenant')
  if (priseDue) return { pose: 'montre', texte: <>C'est l'heure de votre <strong>médicament {priseDue.libelle}</strong>. Une fois pris, appuyez sur « C'est fait ».</> }
  const maintenant = j.taches.find((t) => t.statut === 'maintenant')
  if (maintenant) return { pose: 'montre', texte: <>C'est le moment de vous filmer : <strong>{LIBELLES_MOMENT[maintenant.moment].toLowerCase()}</strong>. Ça prend 30 secondes.</> }
  if (!j.jourVideo) {
    const prochaine = prises.find((p) => p.statut === 'a_venir')
    return { pose: 'ok-face', texte: prochaine
      ? <>Pas de vidéo aujourd'hui, {prenom}. Je vous rappelle votre médicament à <strong>{fmtHeure(prochaine.prevue)}</strong>.</>
      : <>Pas de vidéo aujourd'hui, {prenom}. Bonne fin de journée !</> }
  }
  const restantes = j.taches.filter((t) => t.statut === 'a_venir' || t.statut === 'attente_prise')
  if (restantes.length === 0) return { pose: 'coucou', texte: <>Bravo {prenom}, c'est fini pour aujourd'hui !</> }
  const suivante = restantes[0]
  return { pose: 'ok-profil', texte: <>Prochaine vidéo : <strong>{suivante.debut && suivante.statut === 'a_venir' ? `à ${fmtHeure(suivante.debut)}` : suivante.quand.toLowerCase()}</strong>. Je vous préviendrai.</> }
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
          <p className="p-bonjour">Bonjour {patient.prenom} <span><span className="p-sep">· </span>{fmtDateLongue(now)} · {fmtHeure(now)}</span></p>
          <div className="p-puces-ligne">
            {j.jourVideo && <span className="p-puce">{faites} / {j.taches.length} vidéos aujourd'hui</span>}
            {intensive && <span className="p-puce renforce" title={j.info.raison ?? ''}>Semaine renforcée{j.info.jusquAu ? ` · jusqu'au ${fmtDate(j.info.jusquAu)}` : ''}</span>}
          </div>
        </div>
        <div className="p-scene">
          <div className="p-bulle" role="status">
            {m.texte}
            {conf && <><br /><button className="p-lien" onClick={() => { annulerConfirmation(conf.id); setConfirmation(null) }}>Annuler, je me suis trompé(e)</button></>}
          </div>
          <GrenouilleHabillee pose={m.pose} hauteur={120} />
        </div>
      </div>

      <div className="p-accueil-corps">
        <MaJournee patient={patient} now={now} jour={jourAffiche} setJour={setJourAffiche} onConfirmer={confirmer} liens={<>
          <button className="p-lien" onClick={() => navigate('/patient/test?moment=demande')}>Je me sens bloqué(e)</button>
          <button className="p-lien" onClick={() => setVoirTraitement(true)}>Mon traitement</button>
          <button className="p-lien" onClick={() => setSignaler(true)}>Signaler une chute</button>
          <button className="p-lien" onClick={() => navigate('/patient/boutique')}>Boutique · {boutique(e).nenuphars} nénuphars</button>
        </>} />
      </div>
      </div>
      </>)}

      {voirTraitement && (
        <div className="modale-fond" onClick={() => setVoirTraitement(false)}>
          <div className="modale p-traitement" style={{ fontSize: 20, display: 'grid', gap: 12 }} onClick={(ev) => ev.stopPropagation()}>
            <h2 className="p-h2" style={{ fontSize: 28 }}>Mon traitement</h2>
            {patient.traitement.map((x) => <p key={x.nom}><strong>{x.nom}</strong> · {x.dose}</p>)}
            <p style={{ color: 'var(--encre-douce)' }}>Prises prévues : {[...patient.horaires].sort().join(' · ')}</p>
            {patient.prochainRdv && <p style={{ color: 'var(--encre-douce)' }}>Prochain rendez-vous : {fmtDateLongue(patient.prochainRdv)}</p>}
            <button className="p-btn grand" onClick={() => setVoirTraitement(false)}>Fermer</button>
          </div>
        </div>
      )}

      {signaler && <ModaleSignalement patient={patient} onFermer={() => setSignaler(false)} />}

      {rappel?.type === 'prise' && (
        <div className="p-toast" role="alert">
          <Grenouille pose="montre" hauteur={80} />
          <div><strong>C'est l'heure de votre médicament</strong><p style={{ fontSize: 20 }}>Médicament {rappel.prise.libelle}</p></div>
          <div className="p-actions">
            <button className="p-btn principal" style={{ flex: 1 }} onClick={() => { fermer(); confirmer(rappel.prise) }}>C'est fait</button>
            <button className="p-btn" onClick={fermer}>Plus tard</button>
          </div>
        </div>
      )}

      {rappel?.type === 'video' && (
        <div className="p-toast" role="alert">
          <Grenouille pose="montre" hauteur={80} />
          <div><strong>C'est l'heure de vous filmer</strong><p style={{ fontSize: 20 }}>{LIBELLES_MOMENT[rappel.tache.moment]} · 30 secondes</p></div>
          <div className="p-actions">
            <button className="p-btn principal" style={{ flex: 1 }} onClick={() => { fermer(); navigate(`/patient/test?moment=${rappel.tache.moment}`) }}>Me filmer</button>
            <button className="p-btn" onClick={fermer}>Plus tard</button>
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
        <h2 className="p-h2" style={{ fontSize: 28 }}>Que s'est-il passé ?</h2>
        <div className="p-choix" style={{ gridTemplateColumns: '1fr 1fr' }}>
          {(['chute', 'changement'] as const).map((x) => (
            <button key={x} onClick={() => setType(x)} style={{ fontSize: 22, padding: 20, borderColor: type === x ? 'var(--accent)' : undefined, background: type === x ? 'var(--accent-clair)' : undefined }}>
              {x === 'chute' ? 'Une chute' : 'Un changement'}
            </button>
          ))}
        </div>
        <textarea rows={3} value={texte} onChange={(ev) => setTexte(ev.target.value)} placeholder="Quelques mots si vous voulez (facultatif)"
          style={{ fontSize: 20, padding: 14, borderRadius: 16, border: '2px solid var(--trait)' }} />
        <p style={{ color: 'var(--encre-douce)', fontSize: 18 }}>Votre neurologue sera prévenu. En cas d'urgence, appelez le 15.</p>
        <div style={{ display: 'flex', gap: 12 }}>
          <button className="p-btn principal" style={{ flex: 1 }} onClick={envoyer}>Envoyer</button>
          <button className="p-btn" onClick={onFermer}>Annuler</button>
        </div>
      </div>
    </div>
  )
}
