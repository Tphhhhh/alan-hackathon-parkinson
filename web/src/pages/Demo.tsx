// Page de démo (pitch de 2 min) : l'espace patient dans un grand téléphone, et l'espace médecin sur la même page.
// Un bouton bascule de l'un à l'autre. Les deux vues restent chargées (cadres) : basculer ne coupe ni le test en
// cours ni la page du médecin, et un test fini côté patient apparaît tout de suite côté médecin (données partagées).

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { PATIENTE_DEMO, useEtat } from '../lib/store'

// Écran d'un petit iPhone (375 × 700) + bordure de 14 px de chaque côté. Plus court qu'un 390 × 844 : sur un écran
// d'ordinateur de 720 px de haut, le téléphone est moins réduit et le texte reste lisible pour le jury.
const ECRAN = { largeur: 375, hauteur: 700 }
const BORD = 14
const CADRE = { largeur: ECRAN.largeur + 2 * BORD, hauteur: ECRAN.hauteur + 2 * BORD }

type Vue = 'patient' | 'medecin'

/** Zone de l'item 3.4 (même découpage que la vue médecin). */
const nomZone = (s: number) => (s < 0.5 ? 'Normal' : s < 1.5 ? 'Slight' : s < 2.5 ? 'Mild' : s < 3.5 ? 'Moderate' : 'Severe')

/** Échelle du téléphone : il prend toute la hauteur disponible, sans se déformer. */
function useEchelle(zone: RefObject<HTMLDivElement | null>) {
  const [echelle, setEchelle] = useState(1)
  useLayoutEffect(() => {
    const el = zone.current
    if (!el) return
    const maj = () => {
      const r = el.getBoundingClientRect()
      if (r.height === 0 || r.width === 0) return // vue cachée
      setEchelle(Math.min(1.4, (r.height - 24) / CADRE.hauteur, (r.width - 24) / CADRE.largeur))
    }
    maj()
    const obs = new ResizeObserver(maj)
    obs.observe(el)
    return () => obs.disconnect()
  }, [zone])
  return echelle
}

export function Demo() {
  const [vue, setVue] = useState<Vue>('patient')
  const zone = useRef<HTMLDivElement>(null)
  const echelle = useEchelle(zone)

  // Quand un test se termine côté patient : pastille « new score » sur le bouton Doctor et notification du médecin.
  const e = useEtat()
  const tests = e.mesures.filter((m) => m.patientId === PATIENTE_DEMO)
  const nbTests = tests.length
  const [vus, setVus] = useState(nbTests)
  const nouveau = vue === 'patient' && nbTests > vus
  useEffect(() => { if (vue === 'medecin') setVus(nbTests) }, [vue, nbTests])
  const dernier = tests.filter((m) => m.source === 'modele').sort((a, b) => a.heure.localeCompare(b.heure)).pop()

  return (
    <div className="demo">
      <header className="demo-haut">
        <span className="marque demo-marque">Rainet</span>
        <div className="demo-bascule" role="tablist" aria-label="Choose the view">
          <button role="tab" aria-selected={vue === 'patient'} className={vue === 'patient' ? 'actif' : ''} onClick={() => setVue('patient')}>
            Patient
          </button>
          <button role="tab" aria-selected={vue === 'medecin'} className={vue === 'medecin' ? 'actif' : ''} onClick={() => setVue('medecin')}>
            Doctor
            {nouveau && <span className="demo-nouveau">new score</span>}
          </button>
        </div>
        <span className="demo-marque-espace" />
      </header>

      <div className="demo-scene">
        {/* Le téléphone reste affiché sous la vue médecin : une analyse en cours ne s'interrompt pas. */}
        <div ref={zone} className="demo-patient">
          <div style={{ width: CADRE.largeur * echelle, height: CADRE.hauteur * echelle }}>
            <div className="demo-telephone" style={{ width: ECRAN.largeur, height: ECRAN.hauteur, borderWidth: BORD, transform: `scale(${echelle})` }}>
              <div className="demo-encoche" aria-hidden="true" />
              <iframe src="/patient" title="Patient app on a phone" allow="camera; microphone; fullscreen" />
            </div>
          </div>
        </div>
        <iframe className={`demo-medecin ${vue === 'medecin' ? 'visible' : ''}`} src="/doctor" title="Doctor view" />

        {nouveau && dernier && (
          <div className="demo-notif" role="alert" key={dernier.id}>
            <p className="demo-notif-qui">Dr Claire Moreau · Rainet</p>
            <strong>New test from Jeanne Martin</strong>
            <p>
              {(['droite', 'gauche'] as const).map((c) => {
                const s = dernier.parMain?.[c] ?? dernier.score
                return <span key={c}>{c === 'droite' ? 'Right' : 'Left'} hand: <b>{nomZone(s)}</b> ({s.toFixed(1)})</span>
              })}
            </p>
            <button onClick={() => setVue('medecin')}>Open the doctor view</button>
          </div>
        )}
      </div>
    </div>
  )
}
