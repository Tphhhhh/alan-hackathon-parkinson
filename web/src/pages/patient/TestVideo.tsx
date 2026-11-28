import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import type { Moment } from '../../types'
import { LIBELLES_MOMENT } from '../../lib/protocole'
import { PATIENTE_DEMO, useEtat } from '../../lib/store'
import { MODELE_REEL } from '../../model'
import type { EnregistrementMain } from '../../model'
import { EtapesGeste, GesteAnime, Grenouille } from '../../components/Mascotte'
import { TraceMain } from '../../components/TraceMain'
import type { EtatMain } from '../../components/TraceMain'
import { IMAGE_NENUPHAR, NENUPHARS_PAR_MAIN, useBoutique } from '../../lib/boutique'
import { lancerAnalyse, lireAnalyse, oublierAnalyse, useAnalyse } from '../../lib/analyseFond'
import { GrenouilleHabillee } from '../../components/Recompenses'

/** Durée fixe d'une main si le suivi en direct ne marche pas (serveur du modèle arrêté). */
const DUREE_MAIN_MS = 10_000
/** Avec le suivi en direct : on s'arrête au 10e tapotement (item 3.4 du MDS-UPDRS), comme la démo live. */
const OBJECTIF_TAPOTEMENTS = 10
const DUREE_MAX_MS = 20_000 // un patient très lent n'attend pas indéfiniment
const DELAI_FIN_MS = 600 // on laisse finir la dernière fermeture des doigts avant d'arrêter
/** La main doit rester visible ce temps-là avant que le compte à rebours démarre tout seul. */
const MAIN_STABLE_MS = 800
/** Sans suivi de la main au bout de ce délai, un bouton de secours permet de démarrer. */
const DELAI_SECOURS_MS = 6000
/** Même taille de grenouille sur les écrans « analyse », « bravo » et « recommencer ». */
const HAUTEUR_GRENOUILLE_ETAT = 190
const MOMENTS: Moment[] = ['reveil', 'pic_matin', 'fin_dose', 'pic_aprem', 'demande']

type Etape =
  | { type: 'intro' }
  | { type: 'repas' }
  | { type: 'camera'; main: 'droite' | 'gauche' }  // attend que la main soit vue, puis démarre seul
  | { type: 'compte'; main: 'droite' | 'gauche'; n: number }
  | { type: 'rec'; main: 'droite' | 'gauche'; progression: number }
  | { type: 'analyse' }
  | { type: 'fini'; gain: number }  // gain : nénuphars gagnés pendant ce test
  | { type: 'qualite' }
  | { type: 'erreur'; message: string }

function typeVideo(): string {
  const candidats = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
  return candidats.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) ?? ''
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function TestVideo() {
  const e = useEtat()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const momentParam = params.get('moment') as Moment | null
  const moment: Moment = momentParam && MOMENTS.includes(momentParam) ? momentParam : 'demande'
  const patient = e.patients.find((p) => p.id === PATIENTE_DEMO) ?? e.patients.find((p) => p.id === e.patientConnecte) ?? null

  // L'analyse tourne en arrière-plan (lib/analyseFond.ts) : en revenant sur cet écran pendant qu'elle tourne, on la retrouve.
  const analyse = useAnalyse()
  const [etape, setEtape] = useState<Etape>(() => {
    const a = lireAnalyse()
    return a.statut === 'en_cours' ? { type: 'analyse' } : a.statut === 'fini' ? { type: 'fini', gain: a.gain } : { type: 'intro' }
  })
  // Fin de l'analyse pendant qu'on regarde cet écran : on affiche le résultat ici.
  useEffect(() => {
    if (etape.type !== 'analyse' && etape.type !== 'fini') return
    if (analyse.statut === 'fini') { setEtape({ type: 'fini', gain: analyse.gain }); oublierAnalyse() }
    else if (analyse.statut === 'qualite') { setEtape({ type: 'qualite' }); oublierAnalyse() }
    else if (analyse.statut === 'erreur') { setEtape({ type: 'erreur', message: "We couldn't analyse the video." }); oublierAnalyse() }
  }, [analyse, etape.type])
  // Le test démarre sans clic : on lit le repas dans une référence, toujours à jour (l'état React serait périmé ici).
  const repasRef = useRef(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const fluxRef = useRef<MediaStream | null>(null)
  const annuleRef = useRef(false)
  // Compteur de tapotements (repérés en direct par TraceMain) pendant l'enregistrement.
  const [suiviPret, setSuiviPret] = useState(false)
  const suiviPretRef = useRef(false)
  const enRecRef = useRef(false)
  const tapotementsRef = useRef<number[]>([])
  const [tapotements, setTapotements] = useState(0)
  const surPret = () => { suiviPretRef.current = true; setSuiviPret(true) }
  // Démarrage automatique : depuis quand la bonne main est visible (null : pas vue).
  const mainVueDepuisRef = useRef<number | null>(null)
  const surEtatMain = (etat: EtatMain) => { mainVueDepuisRef.current = etat === 'vue' ? performance.now() : null }
  const forcerRef = useRef(false)
  const [secours, setSecours] = useState(false)
  const enCoursRef = useRef(false)
  // Nénuphars gagnés pendant ce test : une pincée = un nénuphar, jusqu'à 10 par main.
  const gainRef = useRef(0)
  const { nenuphars } = useBoutique()
  /** Renvoie vrai si la pincée rapporte un nénuphar : TraceMain le fait alors s'envoler. */
  const surTapotement = (): boolean => {
    if (!enRecRef.current) return false
    tapotementsRef.current.push(performance.now())
    setTapotements(tapotementsRef.current.length)
    return tapotementsRef.current.length <= NENUPHARS_PAR_MAIN
  }

  const couperCamera = () => {
    fluxRef.current?.getTracks().forEach((t) => t.stop())
    fluxRef.current = null
  }

  useEffect(() => {
    annuleRef.current = false
    return () => {
      annuleRef.current = true
      couperCamera()
    }
  }, [])

  // Rattache le flux à l'élément vidéo dès qu'il est affiché.
  useEffect(() => {
    if (videoRef.current && fluxRef.current && videoRef.current.srcObject !== fluxRef.current) {
      videoRef.current.srcObject = fluxRef.current
      videoRef.current.play().catch(() => undefined)
    }
  })

  if (!patient) return <Navigate to="/patient" replace />

  const ouvrirCamera = async () => {
    try {
      const flux = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
      })
      fluxRef.current = flux
      void lancer()
    } catch {
      setEtape({ type: 'erreur', message: 'Camera access was denied, or no camera is available.' })
    }
  }

  const enregistrer = (main: 'droite' | 'gauche'): Promise<EnregistrementMain> =>
    new Promise((resoudre, rejeter) => {
      const flux = fluxRef.current
      if (!flux) return rejeter(new Error('camera closed'))
      const mimeType = typeVideo()
      const rec = new MediaRecorder(flux, mimeType ? { mimeType } : undefined)
      const morceaux: Blob[] = []
      const debut = performance.now()
      rec.ondataavailable = (ev) => ev.data.size && morceaux.push(ev.data)
      rec.onstop = () => resoudre({
        main, video: new Blob(morceaux, { type: rec.mimeType || mimeType }), mimeType: rec.mimeType || mimeType,
        dureeMs: Math.round(performance.now() - debut),
      })
      rec.onerror = () => rejeter(new Error('recording failed'))
      rec.start(500)
      tapotementsRef.current = []
      setTapotements(0)
      enRecRef.current = true
      const arreter = () => { clearInterval(id); enRecRef.current = false; rec.stop() }
      const id = setInterval(() => {
        const maintenantMs = performance.now()
        const ecoule = maintenantMs - debut
        if (annuleRef.current) { arreter(); return }
        const taps = tapotementsRef.current
        // Avec le suivi en direct : la barre avance à chaque tapotement et on s'arrête au 10e.
        // Sans suivi : durée fixe.
        const progression = suiviPretRef.current
          ? Math.min(1, taps.length / OBJECTIF_TAPOTEMENTS)
          : Math.min(1, ecoule / DUREE_MAIN_MS)
        const fini = suiviPretRef.current
          ? (taps.length >= OBJECTIF_TAPOTEMENTS && maintenantMs - taps[OBJECTIF_TAPOTEMENTS - 1] > DELAI_FIN_MS) || ecoule >= DUREE_MAX_MS
          : ecoule >= DUREE_MAIN_MS
        setEtape({ type: 'rec', main, progression })
        if (fini) arreter()
      }, 100)
    })

  /** Lance l'analyse en arrière-plan : elle continue même si la patiente quitte cet écran (boutique…). */
  const terminer = (enregistrements: EnregistrementMain[]) => {
    couperCamera()
    setEtape({ type: 'analyse' })
    lancerAnalyse({ patient, moment, repas: repasRef.current, enregistrements, gain: gainRef.current })
  }

  /** Attend que la main soit vue (stable), ou un clic sur le bouton de secours si le suivi ne marche pas. */
  const attendreMain = (main: 'droite' | 'gauche') => new Promise<void>((resoudre) => {
    setEtape({ type: 'camera', main })
    setSecours(false)
    forcerRef.current = false
    const debut = performance.now()
    const id = setInterval(() => {
      const depuis = mainVueDepuisRef.current
      const vue = suiviPretRef.current && depuis !== null && performance.now() - depuis >= MAIN_STABLE_MS
      if (annuleRef.current || vue || forcerRef.current) { clearInterval(id); resoudre(); return }
      if (!suiviPretRef.current && performance.now() - debut > DELAI_SECOURS_MS) setSecours(true)
    }, 100)
  })

  const lancer = async () => {
    if (enCoursRef.current) return
    enCoursRef.current = true
    gainRef.current = 0
    const enregistrements: EnregistrementMain[] = []
    try {
      for (const main of ['droite', 'gauche'] as const) {
        await attendreMain(main)
        for (let n = 3; n > 0; n--) {
          if (annuleRef.current) return
          setEtape({ type: 'compte', main, n })
          await pause(1000)
        }
        enregistrements.push(await enregistrer(main))
        // Sans suivi en direct (pincées non comptées), la main terminée rapporte quand même ses 10 nénuphars.
        gainRef.current += suiviPretRef.current ? Math.min(tapotementsRef.current.length, NENUPHARS_PAR_MAIN) : NENUPHARS_PAR_MAIN
      }
      terminer(enregistrements)
    } catch {
      couperCamera()
      setEtape({ type: 'erreur', message: "We couldn't record the video." })
    } finally {
      enCoursRef.current = false
    }
  }

  const surCamera = etape.type === 'camera' || etape.type === 'compte' || etape.type === 'rec'
  const nomMain = (m: 'droite' | 'gauche') => (m === 'droite' ? 'Right hand' : 'Left hand')
  const mainEnCours = etape.type === 'camera' || etape.type === 'compte' || etape.type === 'rec' ? etape.main : 'droite'

  return (
    <div className="p-page">
      <div className="p-col" style={{ maxWidth: surCamera ? 1260 : 720, paddingTop: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <Link to="/patient" className="p-btn">← Back</Link>
          <span className="p-puce">{LIBELLES_MOMENT[moment]}</span>
        </div>

        {etape.type === 'intro' && (
          // Une phrase, trois images, un bouton : le geste se comprend en regardant la grenouille.
          <div className="p-carte" style={{ display: 'grid', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <Grenouille pose="ok-profil" hauteur={120} />
              <div>
                <h1 className="p-h2">10 pinches, fast and wide</h1>
                <p style={{ color: 'var(--encre-douce)' }}>Right hand, then left hand.</p>
              </div>
            </div>
            <EtapesGeste />
            <button className="p-btn principal grand" onClick={() => setEtape({ type: 'repas' })}>Let's go</button>
          </div>
        )}

        {etape.type === 'repas' && (
          <div className="p-carte" style={{ display: 'grid', gap: 22 }}>
            <h2 className="p-h2">Did you eat in the last hour?</h2>
            <div className="p-choix">
              <button onClick={() => { repasRef.current = true; ouvrirCamera() }}>Yes</button>
              <button onClick={() => { repasRef.current = false; ouvrirCamera() }}>No</button>
            </div>
          </div>
        )}

        {surCamera && (
          <div style={{ display: 'grid', gap: 18 }}>
            {/* La démonstration est à côté de la caméra, du côté de la main à utiliser. */}
            <div className={`p-camera-zone ${mainEnCours}`}>
            <div className="p-camera">
              <video ref={videoRef} muted playsInline />
              <TraceMain videoRef={videoRef} main={mainEnCours} afficherEtat={etape.type !== 'rec'}
                nenuphar={etape.type === 'compte' || etape.type === 'rec'} onPret={surPret} onTapotement={surTapotement} onEtatMain={surEtatMain} />
              {etape.type === 'rec' && suiviPret && (
                <div className="compteur" aria-live="polite">
                  <img src={IMAGE_NENUPHAR} alt="" aria-hidden="true" />
                  <b>{Math.min(tapotements, OBJECTIF_TAPOTEMENTS)}</b> / {OBJECTIF_TAPOTEMENTS}
                </div>
              )}
              {etape.type === 'camera' && <div className="bandeau">{nomMain(etape.main)}: show it to the camera, the test starts on its own</div>}
              {etape.type === 'compte' && (
                <>
                  <div className="bandeau">{nomMain(etape.main)}: get ready</div>
                  <div className="compte">{etape.n}</div>
                </>
              )}
              {etape.type === 'rec' && (
                <>
                  <div className="bandeau">{nomMain(etape.main)}: thumb to index finger, fast and wide</div>
                  <div className="rec">Recording</div>
                  <div className="progression" style={{ width: `${etape.progression * 100}%` }} />
                </>
              )}
            </div>
            <GesteAnime main={mainEnCours} />
            </div>
            {/* Plus de bouton : le compte à rebours démarre dès que la main est vue.
                Bouton de secours seulement si le suivi de la main ne marche pas (serveur du modèle arrêté). */}
            {etape.type === 'camera' && secours && (
              <button className="p-btn grand" onClick={() => { forcerRef.current = true }}>Start anyway</button>
            )}
          </div>
        )}

        {etape.type === 'analyse' && (
          <div className="p-carte p-centre p-etat">
            <Grenouille pose="ok-profil" hauteur={HAUTEUR_GRENOUILLE_ETAT} />
            <h2 className="p-h2">Looking at your video…</h2>
            <p style={{ color: 'var(--encre-douce)' }}>Just a few seconds. You can visit the shop meanwhile: I keep working.</p>
            <button className="p-btn grand" onClick={() => navigate('/patient/boutique')}>Visit the shop</button>
          </div>
        )}

        {etape.type === 'fini' && (
          <div className="p-carte p-centre p-etat">
            <GrenouilleHabillee pose="coucou" hauteur={HAUTEUR_GRENOUILLE_ETAT} />
            <h2 className="p-h2">Well done, it's saved!</h2>
            {etape.gain > 0 && (
              <p className="gain-nenuphars">
                <img src={IMAGE_NENUPHAR} alt="" aria-hidden="true" /> +{etape.gain} lily pads
                <span>You have {nenuphars}</span>
              </p>
            )}
            <p style={{ color: 'var(--encre-douce)' }}>Your neurologist will see the result with your other videos.</p>
            <button className="p-btn principal grand" onClick={() => navigate('/patient')}>Finish</button>
            {etape.gain > 0 && <button className="p-btn grand" onClick={() => navigate('/patient/boutique')}>Open the shop</button>}
          </div>
        )}

        {etape.type === 'qualite' && (
          <div className="p-carte p-centre p-etat">
            <Grenouille pose="montre" hauteur={HAUTEUR_GRENOUILLE_ETAT} />
            <h2 className="p-h2">I couldn't see your hand clearly</h2>
            <p style={{ color: 'var(--encre-douce)' }}>Try with more light, your whole hand in the frame and the phone resting on something steady.</p>
            <button className="p-btn principal grand" onClick={ouvrirCamera}>Try again</button>
          </div>
        )}

        {etape.type === 'erreur' && (
          <div className="p-carte" style={{ display: 'grid', gap: 16 }}>
            <h2 className="p-h2">The camera isn't responding</h2>
            <p>{etape.message}</p>
            <p style={{ color: 'var(--encre-douce)', fontSize: 18 }}>Allow the camera (icon to the left of the website address), then try again.</p>
            <button className="p-btn principal grand" onClick={ouvrirCamera}>Try again</button>
            {!MODELE_REEL && <button className="p-btn grand" onClick={() => terminer([])}>Simulate the test (demo)</button>}
          </div>
        )}
      </div>
    </div>
  )
}
