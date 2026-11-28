// La grenouille, mascotte de l'app. Les images détourées sont dans public/mascotte/.

import { useEffect, useState } from 'react'

export type Pose =
  | 'coucou' // bras levés, salut
  | 'ok-face' // de face, geste OK
  | 'ok-profil' // de profil, montre le geste du test
  | 'montre' // pointe du doigt : « c'est à vous »
  | 'bravo' // petite, bras en l'air
  | 'zen' // petite, méditation
  | 'presse-papier' // petite, tient un dossier

export function Grenouille({ pose, hauteur, className }: { pose: Pose; hauteur: number; className?: string }) {
  return <img src={`/mascotte/${pose}.webp`} alt="" aria-hidden="true" className={className} style={{ height: hauteur, width: 'auto' }} />
}

// ---------------------------------------------------------------------------
// Démonstration du geste pendant le test filmé : une animation par main.
// Les images sont dans public/geste/droite/ et public/geste/gauche/ (la gauche est le reflet de la droite).
// Elles vont de « main ouverte » (frame-01) à « pouce contre index » (frame-04) ;
// on les joue dans un sens puis dans l'autre pour que la main se ferme et se rouvre sans à-coup.

type Main = 'droite' | 'gauche'

const ORDRE_IMAGES = [1, 2, 3, 4, 3, 2]
const IMAGES_GESTE: Record<Main, string[]> = {
  droite: ORDRE_IMAGES.map((n) => `/geste/droite/frame-0${n}.webp`),
  gauche: ORDRE_IMAGES.map((n) => `/geste/gauche/frame-0${n}.webp`),
}
// 6 images par tapotement × 4 tapotements par seconde : le rythme d'une personne sans symptôme
// (étude de Rochester). Plus lent, le patient risquerait d'imiter la grenouille et d'avoir une moins bonne note.
const IMAGES_PAR_SECONDE = 24

/** Le geste de la main demandée, en boucle, affiché pendant tout le test filmé. */
export function GesteAnime({ main }: { main: Main }) {
  const images = IMAGES_GESTE[main]
  const [i, setI] = useState(0)

  useEffect(() => {
    setI(0)
    const id = setInterval(() => setI((n) => (n + 1) % images.length), 1000 / IMAGES_PAR_SECONDE)
    return () => clearInterval(id)
  }, [images])

  return (
    <div className="p-geste-anime" aria-hidden="true">
      {/* Toutes les images sont chargées d'avance ; seule l'image courante est visible. */}
      {images.map((src, n) => (
        <img key={n} src={src} alt="" style={{ opacity: n === i ? 1 : 0 }} />
      ))}
      <span>{main === 'droite' ? 'Main droite' : 'Main gauche'}</span>
    </div>
  )
}

/** Les 3 étapes du geste (main ouverte, pouce contre index, main rouverte). */
export function EtapesGeste() {
  const etapes = [
    { img: 'main-1', texte: 'Main grande ouverte' },
    { img: 'main-2', texte: 'Pouce contre index' },
    { img: 'main-3', texte: 'On rouvre, et on recommence' },
  ]
  return (
    <div className="p-geste">
      {etapes.map((e, i) => (
        <div key={e.img} className="p-geste-etape">
          <span className="p-geste-num">{i + 1}</span>
          <img src={`/mascotte/${e.img}.webp`} alt="" aria-hidden="true" />
          <span>{e.texte}</span>
        </div>
      ))}
    </div>
  )
}
