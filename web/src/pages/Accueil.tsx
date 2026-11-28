import { Link } from 'react-router-dom'

export function Accueil() {
  return (
    <div className="accueil">
      <img src="/mascotte/coucou.webp" alt="" style={{ height: 170, display: 'block', marginBottom: 12 }} />
      <p className="marque marque-grande">Rainette</p>
      <p className="titre-section">Suivi Parkinson · Hackathon Alan</p>
      <h1>Le suivi ON / OFF entre deux consultations, avec une vidéo de 30 secondes.</h1>
      <p className="discret" style={{ marginTop: 14, fontSize: 17 }}>
        Le patient note ses prises et se filme aux moments clés. Le soignant voit à quelle heure l'effet de chaque
        prise s'épuise, et reçoit une alerte si ça se dégrade.
      </p>
      <div className="choix">
        <Link to="/patient">
          <div className="carte">
            <span className="pastille pastille-entretien">Patient ou aidant</span>
            <h2>Espace patient</h2>
            <p className="discret">Rappels de médicament et de vidéo, test vidéo guidé, « Je me sens bloqué(e) ».</p>
          </div>
        </Link>
        <Link to="/soignant">
          <div className="carte">
            <span className="pastille pastille-intensive">Neurologue ou médecin traitant</span>
            <h2>Espace soignant</h2>
            <p className="discret">Patients suivis, courbe ON/OFF, alertes automatiques et rapport d'une page.</p>
          </div>
        </Link>
      </div>
      <p className="discret petit" style={{ marginTop: 28 }}>
        Démo : les données restent dans ce navigateur. Ouvrez l'espace patient et l'espace soignant dans deux onglets,
        ils se mettent à jour l'un l'autre. La barre noire en haut fait avancer l'heure pour simuler une journée.
      </p>
    </div>
  )
}
