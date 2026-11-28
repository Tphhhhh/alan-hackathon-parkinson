// Modèle RÉEL : celui de l'université de Rochester (npj Digital Medicine, 2023), servi par app/server.py.
//
// La vidéo ne quitte pas le navigateur : MediaPipe Hand Landmarker y suit la main image par image, et seuls les
// repères (21 points par image) partent vers le serveur Python local, qui refait le calcul de Rochester
// (angle pouce–poignet–index, 53 mesures, LightGBM). Une requête par main.
//
// Prérequis : le serveur tourne (`.venv/bin/python app/server.py` à la racine du repo, http://localhost:8000).
// Il sert aussi MediaPipe JS et le modèle de main : rien à installer côté web.
// Pour brancher : voir web/MODELE.md, section « Modèle de Rochester ».

import type { AnalyseurVideo, ContexteTest, EnregistrementMain, ResultatModele } from './contrat'

const API: string = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'
const MAIN_API = { droite: 'right', gauche: 'left' } as const

interface MainDetectee { label: string; score: number; points: [number, number][] }
interface Image { t: number; hands: MainDetectee[] }

/** Réponse de POST /api/score (champs utilisés ici ; voir app/server.py pour la liste complète). */
interface ResultatServeur {
  ok: boolean
  error?: string
  detection_rate: number
  severity?: number      // indice brut du modèle de Rochester, 0-4
  equivalent?: number    // indice recalé sur l'échelle des neurologues, 0-4 (même ordre, plus lisible)
  score10?: number       // même chose sur 10, 10 = normal (affichage de la démo live)
  zone_label?: string    // Normal, Minime, Léger, Modéré, Sévère
  factors?: string[]     // ce qui pèse sur la note, en clair
  readable?: Record<string, number>
}

// Sous-ensemble de l'API de @mediapipe/tasks-vision utilisé ici (le module est chargé depuis le serveur).
interface Point { x: number; y: number }
interface Categorie { categoryName: string; score: number }
interface SuiviMains {
  detectForVideo(video: HTMLVideoElement, tempsMs: number): {
    landmarks?: Point[][]
    handedness?: Categorie[][]
    handednesses?: Categorie[][]
  }
}

let suivi: Promise<SuiviMains> | null = null
let horloge = 0 // detectForVideo exige des horodatages strictement croissants, d'une vidéo à l'autre aussi

function chargerSuivi(): Promise<SuiviMains> {
  suivi ??= (async () => {
    const vision = await import(/* @vite-ignore */ `${API}/static/vendor/tasks-vision/vision_bundle.mjs`)
    const fichiers = await vision.FilesetResolver.forVisionTasks(`${API}/static/vendor/tasks-vision/wasm`)
    const options = (delegate: 'GPU' | 'CPU') => ({
      baseOptions: { modelAssetPath: `${API}/models/hand_landmarker.task`, delegate },
      runningMode: 'VIDEO',
      numHands: 2, // comme Rochester : si les deux mains sont visibles, le serveur garde la bonne
    })
    try {
      return (await vision.HandLandmarker.createFromOptions(fichiers, options('GPU'))) as SuiviMains
    } catch {
      return (await vision.HandLandmarker.createFromOptions(fichiers, options('CPU'))) as SuiviMains
    }
  })().catch((e: unknown) => {
    suivi = null // on retentera au prochain test
    throw new Error(`Suivi de la main indisponible : le serveur ${API} tourne-t-il ? (${String(e)})`)
  })
  return suivi
}

const arrondi = (v: number) => Math.round(v * 1e5) / 1e5

/** Rejoue la vidéo enregistrée (×2) et suit la main sur chaque image. Les instants sont ceux de la vidéo. */
async function reperesDeLaVideo(mains: SuiviMains, video: Blob, dureeMs: number) {
  const el = document.createElement('video')
  el.muted = true
  el.playsInline = true
  el.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none'
  document.body.appendChild(el) // certains navigateurs ne décodent pas une vidéo hors du document
  const url = URL.createObjectURL(video)
  el.src = url
  try {
    await new Promise<void>((ok, ko) => {
      el.onloadedmetadata = () => ok()
      el.onerror = () => ko(new Error('vidéo illisible'))
    })
    const images: Image[] = []
    let dernier = -1
    await new Promise<void>((fini, ko) => {
      const surImage = (_maintenant: number, meta: VideoFrameCallbackMetadata) => {
        const t = meta.mediaTime * 1000
        if (t > dernier) {
          dernier = t
          horloge = Math.max(horloge + 1, performance.now())
          const res = mains.detectForVideo(el, horloge)
          const cats = res.handedness ?? res.handednesses ?? []
          images.push({
            t,
            hands: (res.landmarks ?? []).map((lms, i) => ({
              // Vidéo de la caméra non inversée : l'étiquette est la vraie main du sujet (MediaPipe 1.x).
              label: cats[i]?.[0]?.categoryName ?? '?',
              score: cats[i]?.[0]?.score ?? 0,
              points: lms.map((p) => [arrondi(p.x), arrondi(p.y)] as [number, number]),
            })),
          })
        }
        if (!el.ended) el.requestVideoFrameCallback(surImage)
      }
      el.onended = () => fini()
      el.requestVideoFrameCallback(surImage)
      // Le serveur rééchantillonne à 30 images/s : une image sautée est interpolée.
      // Vidéo courte (le test s'arrête au 10e tapotement, souvent en 3-5 s) : vitesse normale, sinon un ordinateur
      // lent ne suit la main que sur 6-13 images/s et on tombe sous le minimum de 30 images (« main mal vue »).
      el.playbackRate = dureeMs < 8000 ? 1 : 2
      el.play().catch(ko)
    })
    return { images, largeur: el.videoWidth, hauteur: el.videoHeight }
  } finally {
    URL.revokeObjectURL(url)
    el.remove()
  }
}

async function noterMain(e: EnregistrementMain, contexte: ContexteTest, seance: string): Promise<ResultatServeur> {
  const mains = await chargerSuivi()
  const { images, largeur, hauteur } = await reperesDeLaVideo(mains, e.video, e.dureeMs)
  if (images.length < 30) return { ok: false, error: 'vidéo trop courte', detection_rate: 0 }
  const rep = await fetch(`${API}/api/score`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      session_id: seance,
      hand: MAIN_API[e.main],
      width: largeur,
      height: hauteur,
      frames: images,
      context: { moment: contexte.moment, minutes_since_dose: contexte.minutesDepuisPrise, meal_last_hour: contexte.repas },
    }),
  })
  if (!rep.ok) throw new Error(`Le serveur de note a répondu ${rep.status} : ${await rep.text()}`)
  return (await rep.json()) as ResultatServeur
}

const moyenne = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const un = (v: number) => Math.round(v * 10) / 10

export const analyserRochester: AnalyseurVideo = async (enregistrements, contexte): Promise<ResultatModele> => {
  const seance = `web-${Date.now()}`
  const resultats: { main: EnregistrementMain['main']; r: ResultatServeur }[] = []
  for (const e of enregistrements) resultats.push({ main: e.main, r: await noterMain(e, contexte, seance) }) // l'une après l'autre

  const bons = resultats.filter(({ r }) => r.ok && r.equivalent != null)
  const lisible = (cle: string) => moyenne(bons.map(({ r }) => r.readable?.[cle] ?? 0))
  const parMain: Partial<Record<EnregistrementMain['main'], number>> = {}
  for (const { main, r } of bons) parMain[main] = un(r.equivalent!)

  for (const { main, r } of resultats) if (!r.ok) console.warn(`Main ${main} inexploitable : ${r.error}`)
  return {
    // Échelle 0-4 de l'item 3.4 du MDS-UPDRS : indice recalé sur les notes des neurologues, moyenne des deux mains.
    score: un(moyenne(bons.map(({ r }) => r.equivalent!))),
    // Part d'images où la main est vue ; 0 si une main est inexploitable, l'app fait alors recommencer.
    confiance: bons.length === resultats.length && bons.length > 0
      ? Math.round(Math.min(...resultats.map(({ r }) => r.detection_rate)) * 100) / 100
      : 0,
    mouvementsInvolontaires: false, // le modèle ne détecte pas les dyskinésies
    details: {
      vitesseMedianeDegParS: Math.round(lisible('speed_median_denoised')),
      amplitudeMedianeDeg: un(lisible('amplitude_median_denoised')),
      decrementAmplitudePct: Math.round(moyenne(bons.map(({ r }) => {
        const amp = r.readable?.amplitude_median_denoised ?? 0
        return amp > 0 ? (100 * (r.readable?.amplitude_decrement_last_to_first_half_denoised ?? 0)) / amp : 0
      }))),
      frequenceHz: un(lisible('frequency_median_denoised')),
      interruptions: Math.round(lisible('numInterruptions_denoised')),
    },
    parMain,
  }
}
