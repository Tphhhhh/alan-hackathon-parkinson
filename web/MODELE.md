# Brancher le modèle dans l'app web

L'app appelle une seule fonction pour noter un test vidéo. Pour l'instant, c'est un **score simulé** (`src/model/simule.ts`), qui ne regarde pas la vidéo. Pour brancher le vrai modèle, il suffit de fournir une fonction avec la même signature.

## Ce que l'app vous donne

Le test dure environ 30 s : 10 s de tapotements pouce-index **main droite**, puis 10 s **main gauche**. L'app filme avec la webcam (ou la caméra avant du téléphone) et vous passe :

```ts
analyser(enregistrements, contexte): Promise<ResultatModele>
```

- `enregistrements` : un tableau de 2 éléments `{ main: 'droite' | 'gauche', video: Blob, mimeType, dureeMs }`. La vidéo est en général du `video/webm` (Chrome, Firefox) ou du `video/mp4` (Safari). La caméra est demandée en 1280×720 ; la résolution réelle dépend de l'appareil.
- `contexte` : `{ moment, minutesDepuisPrise, repas }`. Le vrai modèle n'en a pas besoin pour noter : ces informations sont enregistrées à part.

Pour lire une vidéo image par image (par exemple avec MediaPipe Hands) :

```ts
const el = document.createElement('video')
el.src = URL.createObjectURL(enregistrement.video)
el.muted = true
await el.play()
// puis requestVideoFrameCallback / detectForVideo(el, performance.now()) à chaque image
```

La vidéo n'est **jamais envoyée ni stockée** : elle est jetée après l'analyse. Seul le résultat est gardé.

## Ce que vous devez renvoyer

```ts
{
  score: 1.8,               // 0 (normal) à 4 (sévère), échelle de l'item 3.4 du MDS-UPDRS, décimales acceptées
  confiance: 0.9,           // 0 à 1 ; en dessous de 0,5, l'app demande au patient de recommencer
  mouvementsInvolontaires: false, // dyskinésies repérées ; false si le modèle ne sait pas les détecter
  details: {                // mesures brutes, affichées telles quelles au soignant
    vitesseMedianeDegParS: 410,
    amplitudeMedianeDeg: 48.5,
    decrementAmplitudePct: 18,
  },
  parMain: { droite: 1.6, gauche: 2.0 } // facultatif
}
```

Les clés de `details` sont libres. Pour avoir un joli libellé dans l'interface soignant, ajoutez-les dans `LIBELLES_DETAILS` (`src/lib/courbe.ts`).

## Où brancher

Dans `src/model/index.ts` :

```ts
import { monAnalyse } from './mon-modele'   // votre fichier
export const analyser: AnalyseurVideo = monAnalyse
export const MODELE_REEL = true
```

`MODELE_REEL = true` enlève la mention « score simulé » dans l'interface et le rapport.

## Pistes (voir CONTEXTE.md, étude Rochester)

- Suivi de la main : MediaPipe Hands (`@mediapipe/tasks-vision`, fonctionne dans le navigateur).
- Signal : angle pouce–poignet–index, indépendant de la distance à la caméra.
- Mesures les plus corrélées à la note des neurologues : écart interquartile de la vitesse, vitesse médiane, amplitude médiane, amplitude max, irrégularité de la fréquence.
- Code et données publics : https://github.com/ROC-HCI/finger-tapping-severity (LightGBM sur 22 mesures). Un modèle simple (régression ou petit arbre) exporté en JS suffit pour la démo.
- `confiance` : la part d'images où MediaPipe trouve la main avec une confiance ≥ 0,9 est un bon point de départ.

## Modèle de Rochester : prêt à brancher

Le vrai modèle est dans ce repo (`model/`, voir `../README.md`) et tourne derrière un petit serveur Python.
L'adaptateur `src/model/rochester.ts` respecte le contrat ci-dessus.

1. Lancer le serveur, à la racine du repo :
   ```bash
   python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt   # une seule fois
   .venv/bin/python app/server.py                                          # http://localhost:8000
   ```
2. Dans `src/model/index.ts` :
   ```ts
   import { analyserRochester } from './rochester'
   export const analyser: AnalyseurVideo = analyserRochester
   export const MODELE_REEL = true
   ```
3. Si le serveur n'est pas sur `http://localhost:8000`, définir `VITE_API_URL` (fichier `web/.env.local`).

Ce que fait l'adaptateur :

- **La vidéo reste dans le navigateur.** Il la rejoue (×2), suit la main avec MediaPipe (chargé depuis le serveur,
  même version que côté Python) et n'envoie que les repères, une requête `POST /api/score` par main.
- `score` : moyenne des deux mains, sur l'échelle 0-4 de l'item 3.4 du MDS-UPDRS, recalée sur les notes des
  neurologues des vidéos de l'étude (`equivalent` côté serveur). Pour une note sur 10 (10 = normal) :
  `10 − 2,5 × score`.
- `parMain` : la note de chaque main. `confiance` : part d'images où la main est vue (0 si une main est
  inexploitable, l'app fait alors recommencer). `details` : vitesse, amplitude, baisse d'amplitude, fréquence,
  interruptions (clés déjà prévues dans `LIBELLES_DETAILS`). `mouvementsInvolontaires` : toujours `false`.
- Consigne à donner au patient : **le plus vite et le plus grand possible, sans s'arrêter**. Dans l'étude, les
  personnes sans symptôme tapotent environ 4 fois par seconde ; un geste lent avec des pauses fait baisser la note
  même sans Parkinson.

Le nénuphar à pincer de la démo live (`app/static/img/nenuphar/0.webp` à `7.webp`) : images 0 à 3, il
s'écrase quand les doigts se ferment ; 4, « pouf » à chaque tapotement ; 5 à 7, il repousse. Voir
`updateLily()` dans `app/static/app.js` pour la logique (pilotée par l'angle pouce–index, sans imposer de rythme).
