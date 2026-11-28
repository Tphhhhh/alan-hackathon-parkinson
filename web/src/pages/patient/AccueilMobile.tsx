// Accueil patient, version téléphone (écran ≤ 700 px), sur le modèle des apps de santé mobiles :
// barre du haut compacte, carte « à faire maintenant » avec la grenouille, tuiles d'accès rapide,
// « Ma journée » en liste, barre de navigation flottante en bas.
// Mêmes données et même logique que la version ordinateur (EspacePatient.tsx).

import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Patient } from '../../types'
import type { Journee } from '../../lib/protocole'
import { LIBELLES_MOMENT, DELAI_PIC_DEBUT } from '../../lib/protocole'
import type { PrisePrevue } from '../../lib/prises'
import { periode, recapJour } from '../../lib/recap'
import type { LigneRecap } from '../../lib/recap'
import { useEtat } from '../../lib/store'
import { ajouterJours, ajouterMinutes, debutJour, fmtDate, fmtHeure, memeJour, MINUTE } from '../../lib/temps'
import type { Pose } from '../../components/Mascotte'
import {
  IconeAlerte, IconeCalendrier, IconeCamera, IconeCoche, IconeMaison, IconePersonne, IconePilule,
} from '../../components/Icones'
import { Calendrier } from './MaJournee'
import { TELEPHONE_LEGER } from '../../lib/ecran'
import { CompteurNenuphars, GrenouilleHabillee } from '../../components/Recompenses'
import { IMAGE_NENUPHAR } from '../../lib/boutique'

interface Props {
  patient: Patient
  now: Date
  j: Journee
  prises: PrisePrevue[]
  confirmation: { heure: Date } | null
  onConfirmer: (p: PrisePrevue) => void
  onAnnulerConfirmation: () => void
  onSignaler: () => void
  onTraitement: () => void
}

export function AccueilMobile(props: Props) {
  const { patient, now, j, onSignaler, onTraitement } = props
  const navigate = useNavigate()
  const [jour, setJour] = useState(() => debutJour(now))
  const [calendrier, setCalendrier] = useState(false)
  const [compte, setCompte] = useState(false)
  const initiales = `${patient.prenom[0] ?? ''}${patient.nom[0] ?? ''}`.toUpperCase()

  return (
    <div className="m-accueil">
      {/* Barre du haut : une seule ligne. */}
      <header className="m-haut">
        <span className="m-avatar" aria-hidden="true">{initiales}</span>
        <div className="m-bonjour">
          <strong>Bonjour {patient.prenom}</strong>
          <span>{now.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} · {fmtHeure(now)}</span>
        </div>
        <CompteurNenuphars lien />
      </header>

      {/* Ce qu'il faut faire maintenant, avec la grenouille. */}
      <CarteAction {...props} />

      {/* Accès rapides (version allégée : seulement « Je me sens bloqué(e) »). */}
      <div className="m-tuiles">
        <button className="m-tuile" onClick={() => navigate('/patient/test?moment=demande')}>
          <span className="m-tuile-icone rouge"><IconeCamera taille={26} /></span>
          Je me sens bloqué(e)
        </button>
        {!TELEPHONE_LEGER && (
          <button className="m-tuile" onClick={onSignaler}>
            <span className="m-tuile-icone orange"><IconeAlerte taille={26} /></span>
            Signaler une chute
          </button>
        )}
        <button className="m-tuile" onClick={() => navigate('/patient/boutique')}>
          <span className="m-tuile-icone vert"><img src={IMAGE_NENUPHAR} alt="" /></span>
          Boutique
        </button>
      </div>

      {TELEPHONE_LEGER && (<>
        <h2 className="m-titre-section">À suivre aujourd'hui</h2>
        <ListeJour patient={patient} now={now} jour={debutJour(now)} onConfirmer={props.onConfirmer} limite={3} />
      </>)}
      {!TELEPHONE_LEGER && (<>

      {/* Ma journée : pastilles de jours puis liste. */}
      <h2 className="m-titre-section">Ma journée</h2>
      <div className="m-jours">
        {[-1, 0, 1].map((d) => {
          const date = ajouterJours(debutJour(now), d)
          return (
            <button key={d} className={`m-jour ${memeJour(date, jour) ? 'actif' : ''}`} onClick={() => setJour(date)}>
              {d === -1 ? 'Hier' : d === 0 ? "Aujourd'hui" : 'Demain'}
            </button>
          )
        })}
        {Math.abs((debutJour(jour).getTime() - debutJour(now).getTime()) / (24 * 60 * MINUTE)) > 1 && (
          <button className="m-jour actif">{fmtDate(jour)}</button>
        )}
        <button className="m-jour" onClick={() => setCalendrier(true)} aria-label="Ouvrir le calendrier"><IconeCalendrier taille={20} /></button>
      </div>
      <ListeJour patient={patient} now={now} jour={jour} onConfirmer={props.onConfirmer} />

      {/* Barre de navigation flottante. */}
      <nav className="m-nav">
        <button className={compte ? '' : 'actif'} onClick={() => { setCompte(false); setJour(debutJour(now)); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
          <IconeMaison /> Aujourd'hui
        </button>
        <button onClick={() => setCalendrier(true)}><IconeCalendrier /> Calendrier</button>
        <button onClick={onTraitement}><IconePilule taille={24} /> Traitement</button>
        <button className={compte ? 'actif' : ''} onClick={() => { setCompte(true); window.scrollTo({ top: 0 }) }}><IconePersonne /> Compte</button>
      </nav>
      </>)}

      {compte && <MonCompte patient={patient} now={now} j={j} onFermer={() => setCompte(false)} />}

      {calendrier && (
        <div className="modale-fond" onClick={() => setCalendrier(false)}>
          <div className="modale p-modale-cal" onClick={(ev) => ev.stopPropagation()}>
            <Calendrier patient={patient} now={now} jour={jour} onChoisir={(d) => { setJour(d); setCalendrier(false) }} />
            <button className="p-btn grand" onClick={() => setCalendrier(false)}>Fermer</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Carte « à faire maintenant » : une seule information, un seul bouton.

function CarteAction({ patient, j, prises, confirmation, onConfirmer, onAnnulerConfirmation }: Props) {
  let pose: Pose = 'ok-profil'
  let titre: string
  let sousTitre: string
  let bouton: ReactNode = null

  const priseDue = prises.find((p) => p.statut === 'maintenant')
  const video = j.taches.find((t) => t.statut === 'maintenant')
  if (confirmation) {
    const pic = j.taches.find((t) => t.statut === 'a_venir' && t.debut &&
      Math.abs(t.debut.getTime() - ajouterMinutes(confirmation.heure, DELAI_PIC_DEBUT).getTime()) < MINUTE)
    pose = 'ok-face'
    titre = 'C’est noté !'
    sousTitre = `Médicament pris à ${fmtHeure(confirmation.heure)}.${pic ? ` Vidéo à ${fmtHeure(pic.debut!)}.` : ''}`
    bouton = <button className="m-bouton secondaire" onClick={onAnnulerConfirmation}>Annuler</button>
  } else if (priseDue) {
    pose = 'montre'
    titre = 'C’est l’heure de votre médicament'
    sousTitre = `Médicament ${priseDue.libelle}`
    bouton = <button className="m-bouton" onClick={() => onConfirmer(priseDue)}><IconeCoche taille={20} /> C'est fait</button>
  } else if (video) {
    pose = 'montre'
    titre = 'C’est l’heure de vous filmer'
    sousTitre = `${LIBELLES_MOMENT[video.moment]} · 30 secondes`
    bouton = <Link className="m-bouton" to={`/patient/test?moment=${video.moment}`}><IconeCamera taille={20} /> Me filmer</Link>
  } else if (!j.jourVideo) {
    pose = 'ok-face'
    titre = 'Pas de vidéo aujourd’hui'
    const prochaine = prises.find((p) => p.statut === 'a_venir')
    sousTitre = prochaine ? `Prochain médicament à ${fmtHeure(prochaine.prevue)}` : 'Bonne fin de journée !'
  } else {
    const restantes = j.taches.filter((t) => t.statut === 'a_venir' || t.statut === 'attente_prise')
    if (!restantes.length) {
      pose = 'coucou'
      titre = `Bravo ${patient.prenom}, tout est fait !`
      sousTitre = 'Vos vidéos du jour sont enregistrées.'
    } else {
      const s = restantes[0]
      titre = 'Prochaine vidéo'
      sousTitre = s.debut && s.statut === 'a_venir' ? `À ${fmtHeure(s.debut)} · ${LIBELLES_MOMENT[s.moment]}` : s.quand
    }
  }

  return (
    <div className="m-carte-action">
      <div className="m-carte-texte">
        <strong>{titre}</strong>
        <span>{sousTitre}</span>
        {bouton}
      </div>
      <GrenouilleHabillee pose={pose} hauteur={118} className="m-carte-grenouille" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Liste d'une journée, groupée par prise.

const TITRE_VIDEO: Record<string, string> = {
  reveil: 'Vidéo au réveil',
  pic_matin: 'Vidéo 1 h après',
  fin_dose: 'Vidéo avant la prise',
  pic_aprem: 'Vidéo 1 h après',
  demande: 'Vidéo « bloqué(e) »',
}
const ordinal = (n: number) => (n === 1 ? '1re' : `${n}e`)

function ListeJour({ patient, now, jour, onConfirmer, limite }: {
  patient: Patient; now: Date; jour: Date; onConfirmer: (p: PrisePrevue) => void
  /** Version allégée : seulement les N prochaines étapes (ni faites ni manquées), sans titres de prise. */
  limite?: number
}) {
  const e = useEtat()
  const lignes = recapJour(e, patient, jour, now)
  const aujourdhui = periode(jour, now) === 'aujourdhui'
  const horaires = [...patient.horaires].sort()
  if (limite !== undefined) {
    const prochaines = lignes.filter((l) => l.etat !== 'fait' && l.etat !== 'manque')
      .sort((a, b) => a.groupe - b.groupe || a.ordre - b.ordre || a.tri - b.tri).slice(0, limite)
    if (!prochaines.length) return <p className="m-vide">Tout est fait pour aujourd'hui.</p>
    return <div className="m-liste">{prochaines.map((l) => <Ligne key={l.id} l={l} aujourdhui={aujourdhui} onConfirmer={onConfirmer} />)}</div>
  }
  if (!lignes.length) return <p className="m-vide">Rien de prévu ce jour-là.</p>
  return (
    <div className="m-liste">
      {horaires.map((h, g) => {
        const ls = lignes.filter((l) => l.groupe === g).sort((a, b) => a.ordre - b.ordre || a.tri - b.tri)
        if (!ls.length) return null
        return (
          <section key={h}>
            <h3 className="m-groupe">{ordinal(g + 1)} prise · {h.replace(/^0/, '')}</h3>
            {ls.map((l) => <Ligne key={l.id} l={l} aujourdhui={aujourdhui} onConfirmer={onConfirmer} />)}
          </section>
        )
      })}
    </div>
  )
}

function Ligne({ l, aujourdhui, onConfirmer }: { l: LigneRecap; aujourdhui: boolean; onConfirmer: (p: PrisePrevue) => void }) {
  const navigate = useNavigate()
  const video = l.type === 'video'
  const titre = video ? TITRE_VIDEO[l.tache?.moment ?? 'demande'] : 'Médicament'
  const sousTitre = l.etat === 'fait' ? l.detail
    : l.etat === 'manque' ? (video ? 'Pas faite' : 'Pas noté')
      : video ? (l.tache?.moment === 'reveil' ? 'Avant le 1er médicament' : l.heure ? `À ${fmtHeure(l.heure)}` : '1 h après la prise')
        : `Prévu à ${fmtHeure(l.prise!.prevue)}`
  // Une vidéo du jour pas encore faite se lance en touchant la ligne.
  const filmable = aujourdhui && video && l.etat !== 'fait' && l.tache
  const statut = l.etat === 'fait' ? <span className="m-statut fait"><IconeCoche taille={16} /> Fait</span>
    : l.etat === 'manque' ? <span className="m-statut manque">Manqué</span>
      : l.etat === 'maintenant' ? <span className="m-statut maintenant">À faire</span>
        : <span className="m-statut">À venir</span>
  const action = aujourdhui && !video && l.prise?.confirmable
    ? <button className={`m-bouton petit ${l.etat === 'maintenant' ? '' : 'secondaire'}`} onClick={(ev) => { ev.stopPropagation(); onConfirmer(l.prise!) }}>C'est fait</button>
    : filmable && l.etat === 'maintenant' ? <span className="m-bouton petit"><IconeCamera taille={18} /> Me filmer</span>
      : statut
  return (
    <div className={`m-ligne ${l.etat} ${filmable ? 'cliquable' : ''}`} role={filmable ? 'button' : undefined} tabIndex={filmable ? 0 : undefined}
      onClick={filmable ? () => navigate(`/patient/test?moment=${l.tache!.moment}`) : undefined}>
      <span className={`m-ligne-icone ${video ? 'video' : 'prise'}`}>{video ? <IconeCamera taille={22} /> : <IconePilule taille={22} />}</span>
      <span className="m-ligne-texte"><strong>{titre}</strong><span>{sousTitre}</span></span>
      {action}
    </div>
  )
}

// ---------------------------------------------------------------------------
// « Mon compte » : profil de la patiente (infos inventées pour la démo), par-dessus l'accueil.

function MonCompte({ patient, now, j, onFermer }: {
  patient: Patient; now: Date; j: Journee; onFermer: () => void
}) {
  const p = patient.profil
  const age = now.getFullYear() - patient.anneeNaissance
  const initiales = `${patient.prenom[0] ?? ''}${patient.nom[0] ?? ''}`.toUpperCase()
  const ligne = (libelle: string, valeur: ReactNode) => (
    <div className="m-compte-ligne"><span>{libelle}</span><strong>{valeur}</strong></div>
  )
  return (
    <div className="m-compte">
      <button className="m-retour" onClick={onFermer}>‹ Retour</button>
      <div className="m-compte-tete">
        <span className="m-avatar grand" aria-hidden="true">{initiales}</span>
        <strong>{patient.prenom} {patient.nom}</strong>
        <span>{age} ans · Parkinson depuis {patient.anneeDiagnostic}</span>
        <span className="m-code">Code patient · {patient.code}</span>
      </div>

      <h3 className="m-compte-titre">Mon suivi</h3>
      <div className="m-compte-carte">
        {p && ligne('Neurologue', p.neurologue)}
        {patient.prochainRdv && ligne('Prochain rendez-vous', new Date(patient.prochainRdv).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + fmtHeure(patient.prochainRdv))}
        {ligne('Phase en cours', j.info.phase === 'intensive' ? `Semaine renforcée${j.info.jusquAu ? ` jusqu'au ${fmtDate(j.info.jusquAu)}` : ''}` : 'Suivi habituel')}
      </div>

      <h3 className="m-compte-titre">Mon traitement</h3>
      <div className="m-compte-carte">
        {patient.traitement.map((t) => ligne(t.nom, t.dose))}
        {ligne('Prises prévues', [...patient.horaires].sort().map((h) => h.replace(/^0/, '')).join(' · '))}
      </div>

      {p && (<>
        <h3 className="m-compte-titre">Mes coordonnées</h3>
        <div className="m-compte-carte">
          {ligne('Téléphone', p.telephone)}
          {ligne('E-mail', p.email)}
          {ligne('Adresse', p.adresse)}
        </div>

        <h3 className="m-compte-titre">Mon entourage</h3>
        <div className="m-compte-carte">
          {p.aidant && ligne(`Aidant · ${p.aidant.lien}`, `${p.aidant.nom} · ${p.aidant.telephone}`)}
          {ligne('Médecin traitant', p.medecinTraitant)}
          {ligne('Pharmacie', p.pharmacie)}
        </div>
      </>)}

      <div className="m-compte-carte m-confidentialite">
        Vos vidéos ne sont jamais enregistrées ni envoyées : seul le résultat est transmis à votre neurologue.
      </div>

    </div>
  )
}
