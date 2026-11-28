// Aperçu de l'espace patient dans un cadre de téléphone, pour la démo sur ordinateur.
// L'iframe charge la vraie app (même adresse, mêmes données) : la caméra et le modèle marchent comme sur l'ordinateur.
// La barre noire de démo de cette page pilote l'heure simulée, partagée avec le téléphone.

import { useRef } from 'react'

export function ApercuMobile() {
  const cadre = useRef<HTMLIFrameElement>(null)
  return (
    <div className="apercu-mobile">
      <div className="apercu-texte">
        <p className="marque marque-grande">Rainette</p>
        <p className="titre-section">Version téléphone · espace patient</p>
        <p className="discret">
          Le même espace patient, adapté à un écran de téléphone. Les données sont partagées avec les autres onglets :
          ouvrez l'espace soignant à côté pour voir les vidéos arriver.
        </p>
        <div className="apercu-boutons">
          <button className="btn" onClick={() => { if (cadre.current) cadre.current.src = '/patient' }}>Revenir à l'accueil patient</button>
          <a className="btn" href="/soignant" target="_blank" rel="noreferrer">Ouvrir l'espace soignant ↗</a>
        </div>
      </div>
      <div className="telephone">
        <div className="telephone-encoche" aria-hidden="true" />
        <iframe ref={cadre} src="/patient" title="Espace patient sur téléphone" allow="camera; microphone; fullscreen" />
      </div>
    </div>
  )
}
