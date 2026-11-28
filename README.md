# Rainet, démo en ligne (GitHub Pages)

- App patient (test en direct avec la caméra) : `index.html`
- App soignant : `soignant/index.html`

Le score est calculé dans le navigateur : MediaPipe Hands (JS) + mesures de Rochester et modèle LightGBM de `model/`,
portés en JavaScript dans `rainet-ml.js` (modèle exporté dans `model.json`). Rien n'est envoyé à un serveur.
