// Boutique : les nénuphars gagnés aux tests achètent des tenues pour la grenouille. Volontairement très simple :
// une grille de tenues, un bouton par tenue (acheter, porter, ou ce qu'il manque).

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { acheterTenue, IMAGE_NENUPHAR, imageTenue, NENUPHARS_PAR_MAIN, porterTenue, TENUES, useBoutique } from '../../lib/boutique'
import { CompteurNenuphars, GrenouilleHabillee } from '../../components/Recompenses'

export function Boutique() {
  const b = useBoutique()
  const navigate = useNavigate()
  const [achat, setAchat] = useState<string | null>(null) // tenue tout juste achetée : la vitrine fait la fête

  return (
    <div className="p-page b-page">
      <header className="b-haut">
        <button className="m-retour" onClick={() => navigate('/patient')}>‹ Back</button>
        <CompteurNenuphars />
      </header>

      <div className="b-vitrine">
        <GrenouilleHabillee key={b.porte} pose="ok-face" hauteur={112} className={achat === b.porte ? 'b-fete' : ''} />
        <div>
          <h1>The shop</h1>
          <p>{NENUPHARS_PAR_MAIN} pinches = {NENUPHARS_PAR_MAIN} lily pads. Dress up your frog!</p>
        </div>
      </div>

      <div className="b-grille">
        {TENUES.map((t) => {
          const achetee = b.achetes.includes(t.id)
          const portee = b.porte === t.id
          const manque = t.prix - b.nenuphars
          return (
            <div key={t.id} className={`b-tenue ${portee ? 'portee' : ''} ${!achetee && manque > 0 ? 'verrou' : ''}`}>
              <img src={imageTenue(t.id)} alt="" aria-hidden="true" />
              <strong>{t.nom}</strong>
              {portee ? <span className="b-etat">Wearing ✓</span>
                : achetee ? <button className="b-bouton secondaire" onClick={() => porterTenue(t.id)}>Wear</button>
                  : manque > 0 ? <span className="b-etat"><img src={IMAGE_NENUPHAR} alt="" /> {t.prix} · {manque} to go</span>
                    : (
                      <button className="b-bouton" onClick={() => { if (acheterTenue(t.id)) setAchat(t.id) }}>
                        <img src={IMAGE_NENUPHAR} alt="" /> {t.prix} · Buy
                      </button>
                    )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
