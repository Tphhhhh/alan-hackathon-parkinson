// Tracé de la main en direct sur l'image de la caméra (points et traits des doigts), avec MediaPipe.
// Il aide le patient à bien placer sa main. Il ne sert pas à noter : la note est calculée après le test.
// MediaPipe est chargé depuis le serveur du modèle ; sans serveur, pas de tracé, mais le test fonctionne.

import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { MODELE_REEL } from '../model'

const API: string = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'

/** Les 21 points de MediaPipe reliés : poignet (0), pouce (1-4), index (5-8), majeur, annulaire, auriculaire. */
const LIAISONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
]
const BOUT_POUCE = 4
const BOUT_INDEX = 8

interface Point { x: number; y: number }
interface Categorie { categoryName: string; score: number }
interface SuiviDirect {
  detectForVideo(video: HTMLVideoElement, tempsMs: number): {
    landmarks?: Point[][]
    handedness?: Categorie[][]
    handednesses?: Categorie[][]
  }
}

type Main = 'droite' | 'gauche'
const LATERALITE_MIN = 0.9 // seuil de Rochester, comme le serveur et la démo live
const ETIQUETTE: Record<Main, string> = { droite: 'Right', gauche: 'Left' }

/**
 * Garde seulement la main testée, comme le serveur (model/capture.py, pick_hand) : MediaPipe 1.x étiquette la vraie
 * main du sujet sur l'image non inversée de la caméra. Si deux mains ont la bonne étiquette, on garde la plus grande.
 */
function mainTestee(res: ReturnType<SuiviDirect['detectForVideo']>, main: Main): { points: Point[] | null; autre: boolean } {
  const toutes = res.landmarks ?? []
  const cats = res.handedness ?? res.handednesses ?? []
  const bonnes = toutes.filter((_, i) => cats[i]?.[0]?.categoryName === ETIQUETTE[main] && (cats[i]?.[0]?.score ?? 0) > LATERALITE_MIN)
  const taille = (p: Point[]) => Math.hypot(p[0].x - p[BOUT_POUCE].x, p[0].y - p[BOUT_POUCE].y)
  const points = bonnes.length ? bonnes.reduce((a, b) => (taille(b) > taille(a) ? b : a)) : null
  return { points, autre: !points && toutes.length > 0 }
}

let chargement: Promise<SuiviDirect> | null = null
let horloge = 0 // MediaPipe exige des instants strictement croissants

function chargerSuiviDirect(): Promise<SuiviDirect> {
  chargement ??= (async () => {
    const vision = await import(/* @vite-ignore */ `${API}/static/vendor/tasks-vision/vision_bundle.mjs`)
    const fichiers = await vision.FilesetResolver.forVisionTasks(`${API}/static/vendor/tasks-vision/wasm`)
    const options = (delegate: 'GPU' | 'CPU') => ({
      baseOptions: { modelAssetPath: `${API}/models/hand_landmarker.task`, delegate },
      runningMode: 'VIDEO',
      numHands: 2, // pour pouvoir écarter l'autre main si elle entre dans l'image
    })
    try {
      return (await vision.HandLandmarker.createFromOptions(fichiers, options('GPU'))) as SuiviDirect
    } catch {
      return (await vision.HandLandmarker.createFromOptions(fichiers, options('CPU'))) as SuiviDirect
    }
  })().catch((e: unknown) => {
    chargement = null
    throw e
  })
  return chargement
}

/** Position d'un point de la main sur le calque (avant l'effet miroir), en tenant compte du recadrage de la vidéo. */
function versEcran(p: Point, calque: HTMLCanvasElement, video: HTMLVideoElement): [number, number] {
  const l = calque.clientWidth
  const h = calque.clientHeight
  const echelle = Math.max(l / video.videoWidth, h / video.videoHeight)
  const lv = video.videoWidth * echelle
  const hv = video.videoHeight * echelle
  return [(l - lv) / 2 + p.x * lv, (h - hv) / 2 + p.y * hv]
}

/** Dessine les mains sur le calque, en tenant compte du recadrage de la vidéo (object-fit: cover). */
function dessiner(calque: HTMLCanvasElement, video: HTMLVideoElement, mains: Point[][]) {
  const l = calque.clientWidth
  const h = calque.clientHeight
  const dpr = window.devicePixelRatio || 1
  if (calque.width !== Math.round(l * dpr) || calque.height !== Math.round(h * dpr)) {
    calque.width = Math.round(l * dpr)
    calque.height = Math.round(h * dpr)
  }
  const ctx = calque.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, l, h)

  const echelle = Math.max(l / video.videoWidth, h / video.videoHeight)
  const lv = video.videoWidth * echelle
  const hv = video.videoHeight * echelle
  const pos = (p: Point): [number, number] => [(l - lv) / 2 + p.x * lv, (h - hv) / 2 + p.y * hv]

  for (const points of mains) {
    ctx.strokeStyle = '#cfe96a'
    ctx.lineWidth = 5
    ctx.lineCap = 'round'
    for (const [a, b] of LIAISONS) {
      ctx.beginPath()
      ctx.moveTo(...pos(points[a]))
      ctx.lineTo(...pos(points[b]))
      ctx.stroke()
    }
    points.forEach((p, i) => {
      const bout = i === BOUT_POUCE || i === BOUT_INDEX
      ctx.beginPath()
      ctx.arc(...pos(p), bout ? 10 : 5, 0, 2 * Math.PI)
      ctx.fillStyle = bout ? '#7cbf3f' : '#ffffff'
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = '#2f6b2a'
      ctx.stroke()
    })
  }
}

// ---------------------------------------------------------------------------
// Nénuphar à pincer (repris de la démo live, app/static/app.js) : pendant le compte à rebours et l'enregistrement,
// il s'écrase quand le pouce et l'index se referment (images 0 à 3), fait « pouf » à chaque tapotement (4)
// et repousse (5, 6). Il suit le geste du patient sans imposer de rythme.

const IMAGES_NENUPHAR = Array.from({ length: 8 }, (_, i) => `/nenuphar/${i}.webp`)
const FERME_DEG = 12 // doigts fermés (Rochester exige un creux < 10° entre deux pics)

interface EtatNenuphar { ouvert: boolean; pic: number; pics: number[]; poufA: number }
const nouvelEtatNenuphar = (): EtatNenuphar => ({ ouvert: false, pic: 0, pics: [], poufA: 0 })

/** Angle pouce–poignet–index en degrés, comme le modèle de Rochester. */
function angle(points: Point[], l: number, h: number): number | null {
  const px = (i: number) => [points[i].x * l, points[i].y * h]
  const [p, pouce, index] = [px(0), px(BOUT_POUCE), px(BOUT_INDEX)]
  const a = [pouce[0] - p[0], pouce[1] - p[1]]
  const b = [index[0] - p[0], index[1] - p[1]]
  const n = Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1])
  if (!n) return null
  return (Math.acos(Math.min((a[0] * b[0] + a[1] * b[1]) / n, 1)) * 180) / Math.PI
}

/** Image du nénuphar à afficher, d'après l'angle des doigts ; repère aussi chaque tapotement (s.pics). */
function imageNenuphar(s: EtatNenuphar, a: number | null, t: number): number {
  const moyennePics = (repli: number) => {
    const recents = s.pics.slice(-3)
    return recents.length ? recents.reduce((x, y) => x + y, 0) / recents.length : repli
  }
  if (a !== null) {
    if (!s.ouvert && a > Math.max(15, 0.35 * moyennePics(30))) {
      s.ouvert = true
      s.pic = a
    } else if (s.ouvert) {
      s.pic = Math.max(s.pic, a)
      if (a < FERME_DEG) {
        s.ouvert = false
        s.pics.push(s.pic)
        s.poufA = t
      }
    }
  }
  if (s.poufA) {
    const depuis = t - s.poufA
    if (depuis < 80) return 4
    if (depuis < 120) return 5
    if (depuis < 160) return 6
  }
  if (a === null) return 0
  const ouvert = moyennePics(40)
  const k = Math.min(Math.max((ouvert - a) / Math.max(ouvert - FERME_DEG, 5), 0), 1) // 0 ouvert → 1 fermé
  return Math.round(k * 3)
}

export type EtatMain = 'vue' | 'aucune' | 'autre'

/** Petit nénuphar à moitié transparent qui s'envole depuis les doigts : la pincée a rapporté un nénuphar. */
function envolNenuphar(depuis: HTMLImageElement) {
  const parent = depuis.parentElement
  if (!parent) return
  const el = document.createElement('div')
  el.className = 'nenuphar-envol'
  el.style.left = depuis.style.left
  el.style.top = depuis.style.top
  el.innerHTML = `<img src="${IMAGES_NENUPHAR[0]}" alt="" /><span>+1</span>`
  el.setAttribute('aria-hidden', 'true')
  el.addEventListener('animationend', () => el.remove())
  parent.appendChild(el)
}

/**
 * `main` : la main testée ; seule celle-ci est tracée.
 * `nenuphar` : vrai pendant le compte à rebours et l'enregistrement (le nénuphar repart de zéro à chaque main).
 * `onPret` : le suivi en direct marche (sinon le test garde une durée fixe).
 * `onTapotement` : appelé à chaque tapotement repéré (chaque « pouf » du nénuphar) ; s'il renvoie vrai,
 *   un petit nénuphar s'envole (la pincée a rapporté un nénuphar).
 */
export function TraceMain({ videoRef, main, afficherEtat, nenuphar, onPret, onTapotement, onEtatMain }: {
  videoRef: RefObject<HTMLVideoElement | null>
  main: Main
  afficherEtat: boolean
  nenuphar: boolean
  onPret: () => void
  onTapotement: () => boolean | void
  /** Appelé quand la main testée apparaît ou disparaît (« vue », « aucune », « autre » main). */
  onEtatMain?: (etat: EtatMain) => void
}) {
  const rappels = useRef({ onPret, onTapotement, onEtatMain })
  useEffect(() => {
    rappels.current = { onPret, onTapotement, onEtatMain }
  })
  const calqueRef = useRef<HTMLCanvasElement>(null)
  const nenupharRef = useRef<HTMLImageElement>(null)
  const [etatMain, setEtatMain] = useState<EtatMain | null>(null)
  const etatNenuphar = useRef(nouvelEtatNenuphar())
  const nenupharActif = useRef(false)
  const mainRef = useRef<Main>(main)
  const vueRef = useRef<EtatMain | null>(null)

  useEffect(() => {
    etatNenuphar.current = nouvelEtatNenuphar()
    nenupharActif.current = nenuphar
    mainRef.current = main
    vueRef.current = null // nouvelle main : on repart de zéro (l'état sera ré-annoncé à l'image suivante)
  }, [nenuphar, main])

  useEffect(() => {
    // Préchargement : pas de clignotement au premier « pouf ».
    for (const src of IMAGES_NENUPHAR) new Image().src = src
  }, [])

  useEffect(() => {
    if (!MODELE_REEL) return
    let arrete = false

    chargerSuiviDirect().then((suivi) => {
      if (!arrete) rappels.current.onPret()
      const tour = () => {
        if (arrete) return
        const video = videoRef.current
        const calque = calqueRef.current
        if (video && calque && video.readyState >= 2 && video.videoWidth) {
          horloge = Math.max(horloge + 1, performance.now())
          const { points, autre } = mainTestee(suivi.detectForVideo(video, horloge), mainRef.current)
          dessiner(calque, video, points ? [points] : [])
          const img = nenupharRef.current
          if (img && nenupharActif.current) {
            const a = points ? angle(points, video.videoWidth, video.videoHeight) : null
            const avant = etatNenuphar.current.pics.length
            const src = IMAGES_NENUPHAR[imageNenuphar(etatNenuphar.current, a, performance.now())]
            if (etatNenuphar.current.pics.length > avant && rappels.current.onTapotement()) envolNenuphar(img)
            if (!img.src.endsWith(src)) img.src = src
            // Le nénuphar se place entre le bout du pouce et le bout de l'index : on le voit s'écraser entre les doigts.
            if (points) {
              const [xp, yp] = versEcran(points[BOUT_POUCE], calque, video)
              const [xi, yi] = versEcran(points[BOUT_INDEX], calque, video)
              img.style.left = `${calque.clientWidth - (xp + xi) / 2}px` // la vidéo est affichée en miroir
              img.style.top = `${(yp + yi) / 2}px`
            }
          }
          const v: EtatMain = points ? 'vue' : autre ? 'autre' : 'aucune'
          if (v !== vueRef.current) {
            vueRef.current = v
            setEtatMain(v)
            rappels.current.onEtatMain?.(v)
          }
        }
        // Une détection par image de la caméra (pas plus) ; à défaut, à chaque rafraîchissement de l'écran.
        if (video && 'requestVideoFrameCallback' in video) video.requestVideoFrameCallback(tour)
        else requestAnimationFrame(tour)
      }
      tour()
    }).catch(() => undefined)

    return () => {
      arrete = true
    }
  }, [videoRef])

  return (
    <>
      <canvas ref={calqueRef} className="trace-main" aria-hidden="true" />
      {MODELE_REEL && nenuphar && <img key={main} ref={nenupharRef} className="nenuphar" src={IMAGES_NENUPHAR[0]} alt="" aria-hidden="true" />}
      {afficherEtat && etatMain !== null && (
        <div className={`etat-main ${etatMain === 'vue' ? 'ok' : ''}`}>
          {etatMain === 'vue' ? 'Hand detected ✓'
            : etatMain === 'autre' ? `Wrong hand: show your ${ETIQUETTE[main].toLowerCase()} hand`
              : `Show your ${ETIQUETTE[main].toLowerCase()} hand to the camera`}
        </div>
      )}
    </>
  )
}
