import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Moment, Patient, Signalement } from '../../types'
import { DELAI_PIC_DEBUT, journee, LIBELLES_MOMENT } from '../../lib/protocole'
import type { Journee, TacheVideo } from '../../lib/protocole'
import {
  ajouterPrise, ajouterSignalement, connecterPatient, supprimerPrise, uid, useEtat, useMaintenant,
} from '../../lib/store'
import { ajouterMinutes, fmtDate, fmtDateLongue, fmtHeure, MINUTE } from '../../lib/temps'
import { Grenouille } from '../../components/Mascotte'
import type { Pose } from '../../components/Mascotte'
import { IconeCamera, IconeCloche, IconeCoche, IconePilule, IconeSablier, IconeSoleil } from '../../components/Icones'
import { notificationsSupportees, useRappels } from './useRappels'

export function EspacePatient() {
  const e = useEtat()
  const patient = e.patients.find((p) => p.id === e.patientConnecte) ?? null
  return <div className="p-page">{patient ? <Accueil patient={patient} /> : <Connexion />}</div>
}

// ---------------------------------------------------------------------------

function Connexion() {
  const e = useEtat()
  const [code, setCode] = useState('')
  const [erreur, setErreur] = useState(false)
  const valider = () => {
    const p = e.patients.find((x) => x.code === code.trim().toUpperCase())
    if (p) connecterPatient(p.id)
    else setErreur(true)
  }
  return (
    <>
      <div className="p-hero">
        <div className="p-scene">
          <div className="p-bulle">Bonjour ! Entrez le <strong>code</strong> que votre neurologue vous a donné.</div>
          <Grenouille pose="coucou" hauteur={210} />
        </div>
      </div>
      <div className="p-col">
        <div className="p-pile">
          <div className="p-carte" style={{ display: 'grid', gap: 16 }}>
            <input className="p-code" value={code} maxLength={6} placeholder="······" autoFocus aria-label="Code patient"
              onChange={(ev) => { setCode(ev.target.value); setErreur(false) }}
              onKeyDown={(ev) => ev.key === 'Enter' && valider()} />
            {erreur && <p style={{ color: 'var(--rouge)', fontWeight: 700 }}>Ce code ne correspond à aucun patient.</p>}
            <button className="p-btn principal grand" onClick={valider} disabled={code.trim().length < 6}>Continuer</button>
          </div>
          <p className="p-section">Démo : patients disponibles</p>
          {e.patients.map((p) => (
            <button key={p.id} className="p-btn" style={{ justifyContent: 'space-between' }} onClick={() => connecterPatient(p.id)}>
              <span>{p.prenom} {p.nom}</span><code style={{ fontSize: 18 }}>{p.code}</code>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------

const ICONE_MOMENT: Record<Moment, (p: { taille?: number }) => ReactNode> = {
  reveil: IconeSoleil, pic_matin: IconePilule, fin_dose: IconeSablier, pic_aprem: IconePilule, demande: IconeCamera,
}

/** Ce que dit la grenouille, selon la situation. Une seule information à la fois. */
function message(j: Journee, prenom: string, confirmation: { heure: Date } | null): { pose: Pose; texte: ReactNode } {
  if (confirmation) {
    const pic = j.taches.find((t) => t.statut === 'a_venir' && t.debut &&
      Math.abs(t.debut.getTime() - ajouterMinutes(confirmation.heure, DELAI_PIC_DEBUT).getTime()) < MINUTE)
    return { pose: 'ok-face', texte: <>C'est noté : prise de <strong>{fmtHeure(confirmation.heure)}</strong>.{pic && <> Je vous préviens à <strong>{fmtHeure(pic.debut!)}</strong> pour la vidéo.</>}</> }
  }
  const maintenant = j.taches.find((t) => t.statut === 'maintenant')
  if (maintenant) return { pose: 'montre', texte: <>C'est le moment de vous filmer : <strong>{LIBELLES_MOMENT[maintenant.moment].toLowerCase()}</strong>. Ça prend 30 secondes.</> }
  if (!j.jourVideo) return { pose: 'ok-face', texte: <>Pas de vidéo aujourd'hui, {prenom}. Appuyez simplement sur le bouton à chaque prise.</> }
  const restantes = j.taches.filter((t) => t.statut === 'a_venir' || t.statut === 'attente_prise')
  if (restantes.length === 0) return { pose: 'coucou', texte: <>Bravo {prenom}, c'est fini pour aujourd'hui !</> }
  const suivante = restantes[0]
  return { pose: 'ok-profil', texte: <>Prochaine vidéo : <strong>{suivante.debut && suivante.statut === 'a_venir' ? `à ${fmtHeure(suivante.debut)}` : suivante.quand.toLowerCase()}</strong>. Je vous préviendrai.</> }
}

function Accueil({ patient }: { patient: Patient }) {
  const e = useEtat()
  const now = useMaintenant()
  const navigate = useNavigate()
  const { rappel, fermer } = useRappels(patient)
  const [confirmation, setConfirmation] = useState<{ id: string; heure: Date } | null>(null)
  const [signaler, setSignaler] = useState(false)
  const [voirTraitement, setVoirTraitement] = useState(false)
  const [permission, setPermission] = useState(notificationsSupportees() ? Notification.permission : 'denied')
  const j = journee(e, patient, now)
  const intensive = j.info.phase === 'intensive'
  const faites = j.taches.filter((t) => t.statut === 'fait').length
  // La confirmation de prise s'efface d'elle-même au bout de 10 minutes.
  const conf = confirmation && now.getTime() - confirmation.heure.getTime() < 10 * MINUTE ? confirmation : null
  const m = message(j, patient.prenom, conf)

  const prendre = () => {
    const p = ajouterPrise(patient.id, now)
    setConfirmation({ id: p.id, heure: now })
  }

  return (
    <>
      <div className="p-hero">
        <div className="p-puces">
          {j.jourVideo && <span className="p-puce">{faites} / {j.taches.length} vidéos aujourd'hui</span>}
          {intensive && <span className="p-puce renforce" title={j.info.raison ?? ''}>Semaine renforcée{j.info.jusquAu ? ` · jusqu'au ${fmtDate(j.info.jusquAu)}` : ''}</span>}
        </div>
        <div className="p-scene">
          <div className="p-bulle" role="status">
            {m.texte}
            {conf && <><br /><button className="p-lien" onClick={() => { supprimerPrise(conf.id); setConfirmation(null) }}>Annuler, je me suis trompé(e)</button></>}
          </div>
          <Grenouille pose={m.pose} hauteur={220} />
        </div>
      </div>

      <div className="p-col">
        <h1 className="p-titre">Bonjour {patient.prenom}</h1>
        <p className="p-date">{fmtDateLongue(now)} · {fmtHeure(now)}</p>

        <div className="p-pile">
          <div>
            <button className="p-bouton-prise" onClick={prendre}>
              <IconePilule taille={34} /> J'ai pris mon médicament
            </button>
            <p className="p-sous-bouton">
              {j.prochainePrise ? <>Prochaine prise prévue à <strong>{fmtHeure(j.prochainePrise)}</strong></> : "Plus de prise prévue aujourd'hui"}
            </p>
          </div>

          {j.jourVideo && <p className="p-section">Mes vidéos aujourd'hui</p>}
          {j.taches.map((t) => <CarteTache key={t.id} t={t} />)}

          <button className="p-bloque" onClick={() => navigate('/patient/test?moment=demande')}>
            <strong>Je me sens bloqué(e)</strong>
            <span>Filmez-vous maintenant : ça aide votre neurologue à comprendre.</span>
          </button>

          {notificationsSupportees() && permission !== 'granted' && (
            <div className="p-carte" style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
              <IconeCloche taille={30} />
              <p style={{ flex: 1, minWidth: 220 }}>Pour être prévenu(e) quand c'est l'heure de vous filmer.</p>
              <button className="p-btn principal" onClick={async () => setPermission(await Notification.requestPermission())}>Activer les rappels</button>
            </div>
          )}

          {voirTraitement && (
            <div className="p-carte p-traitement">
              {patient.traitement.map((x) => <p key={x.nom}><strong>{x.nom}</strong> · {x.dose}</p>)}
              <p style={{ color: 'var(--encre-douce)' }}>Prises prévues : {[...patient.horaires].sort().join(' · ')}</p>
              {patient.prochainRdv && <p style={{ color: 'var(--encre-douce)' }}>Prochain rendez-vous : {fmtDateLongue(patient.prochainRdv)}</p>}
            </div>
          )}
        </div>

        <div className="p-liens">
          <button className="p-lien" onClick={() => setVoirTraitement(!voirTraitement)}>{voirTraitement ? 'Masquer mon traitement' : 'Mon traitement'}</button>
          <button className="p-lien" onClick={() => setSignaler(true)}>Signaler une chute</button>
          <button className="p-lien" onClick={() => connecterPatient(null)}>Changer de patient</button>
        </div>
      </div>

      {signaler && <ModaleSignalement patient={patient} onFermer={() => setSignaler(false)} />}

      {rappel && (
        <div className="p-toast" role="alert">
          <Grenouille pose="montre" hauteur={80} />
          <div><strong>C'est l'heure de vous filmer</strong><p style={{ fontSize: 18 }}>{LIBELLES_MOMENT[rappel.moment]} · 30 secondes</p></div>
          <div className="p-actions">
            <button className="p-btn principal" style={{ flex: 1 }} onClick={() => { fermer(); navigate(`/patient/test?moment=${rappel.moment}`) }}>Me filmer</button>
            <button className="p-btn" onClick={fermer}>Plus tard</button>
          </div>
        </div>
      )}
    </>
  )
}

function CarteTache({ t }: { t: TacheVideo }) {
  const Icone = ICONE_MOMENT[t.moment]
  const etiquette =
    t.statut === 'fait' ? <span className="p-etiquette fait">Fait</span>
      : t.statut === 'maintenant' ? <span className="p-etiquette maintenant">À faire maintenant</span>
        : t.statut === 'a_venir' && t.debut ? <span className="p-etiquette">À partir de {fmtHeure(t.debut)}</span>
          : t.statut === 'attente_prise' ? <span className="p-etiquette">Après votre prise</span>
            : <span className="p-etiquette">Pas fait, ce n'est pas grave</span>
  return (
    <div className={`p-carte ${t.statut === 'maintenant' ? 'a-faire' : ''}`}>
      <div className={`p-tache ${t.statut}`}>
        <div className="p-tache-texte">
          <h3 className="p-tache-titre"><Icone taille={30} /> {LIBELLES_MOMENT[t.moment]}</h3>
          <p className="p-tache-desc">{t.quand}</p>
          <div className="p-etiquettes">{etiquette}</div>
        </div>
        {t.statut === 'maintenant'
          ? <Link className="p-btn principal" style={{ padding: '18px 24px', fontSize: 22, borderRadius: 22 }} to={`/patient/test?moment=${t.moment}`}><IconeCamera taille={30} /> Me filmer</Link>
          : <span className={`p-rond ${t.statut === 'fait' ? 'fait' : ''}`}>{t.statut === 'fait' ? <IconeCoche taille={38} /> : <IconeCamera taille={34} />}</span>}
      </div>
    </div>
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
