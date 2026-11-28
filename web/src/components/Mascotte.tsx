// La grenouille, mascotte de l'app. Les images détourées sont dans public/mascotte/.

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
