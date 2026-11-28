# Modèle de sévérité du finger tapping

Note de 0 à 4 (item 3.4 du MDS-UPDRS) calculée à partir d'une vidéo de 10 tapotements pouce-index.
On reprend tel quel le travail de l'université de Rochester ([Islam et al., npj Digital Medicine, 2023](https://doi.org/10.1038/s41746-023-00905-9)) :
leur code de mesures, leurs données notées par 3 neurologues et leur recette d'entraînement.

```
vidéo ──► capture.py ──────────► rochester/feature_extraction.py ──► modèle LightGBM ──► note 0-4
          MediaPipe Tasks         get_final_features(), inchangé      artifacts/            + mesures lisibles
          angle pouce–poignet–index   53 mesures (vitesse, amplitude,   severity_model.joblib
          image par image             rythme, arrêts, décrément…)
```

## Utilisation

```bash
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python model/score.py --selftest                       # vérifie la chaîne sans vidéo
.venv/bin/python model/score.py ma_video.mp4 --hand left         # note une vidéo
.venv/bin/python model/score.py ma_video.mp4 --hand left --json resultat.json --annotate controle.mp4
```

Le modèle entraîné est versionné (`artifacts/severity_model.joblib`) : pas besoin de relancer `train.py`.
Le modèle MediaPipe (`artifacts/hand_landmarker.task`) se télécharge tout seul au premier lancement.
Les lignes `INFO: [environment.cc…]` sur la sortie d'erreur viennent de MediaPipe et sont normales.

Depuis du code (par exemple un backend) :

```python
from score import score_video, score_series
score_video("video.mp4", hand="left")       # dict : ok, severity, severity_label, readable, warnings…
score_series({"D_raw": angles, "W_raw": poignets, "num_frames": n, "duration": s})  # repères déjà extraits
```

### Contrôles qualité de `score_series`

La note n'est calculée que si le geste est exploitable ; sinon le dict renvoyé vaut `ok: False` avec un champ
`error` explicite :

- main visible sur au moins **50 %** des images (`MIN_DETECTION_RATE`) ;
- au moins **5 tapotements** détectés (`MIN_TAPS`) — en dessous, les statistiques de Rochester n'ont plus de sens.

Deux avertissements peuvent accompagner une note calculée (`warnings`) : moins de 10 tapotements détectés, et
« geste inhabituel » quand au moins 3 mesures sortent de la plage [1 %, 99 %] du jeu d'entraînement
(`OUT_OF_RANGE_WARN`, détails dans `out_of_range`). `explain()` cite de son côté les facteurs qui tirent la
note vers le bas (rythme < 65 % de la référence saine, vitesse < 55 %, amplitude < 70 %, baisse d'amplitude
> `DECREMENT_WARN_DEG` entre les deux moitiés, au moins `STOPS_WARN` pauses), triés du plus marqué au moins marqué.

## Comment filmer

- Une vidéo par main, 10 tapotements **aussi amples et rapides que possible** (consigne du MDS-UPDRS).
- Main entière dans le cadre, à 40-60 cm, ouverture du pouce et de l'index bien visible (paume vers la caméra
  ou de trois quarts, pas de profil).
- Bonne lumière, pas de contre-jour : le flou fait chuter la confiance de MediaPipe.
- 30 images/s minimum. La vidéo ne doit pas être en miroir ; sinon, ajouter `--mirrored`.

## Fichiers

| Fichier | Rôle |
|---|---|
| `train.py` | Régénère le modèle : sélection BoostRFE des 22 mesures, StandardScaler + LightGBM avec les hyperparamètres de Rochester. Vérifie d'abord les performances en validation croisée. |
| `artifacts/` | `severity_model.joblib` : modèle entraîné + métadonnées (mesures retenues, performances CV, repères par note). `severity_model.json` : les mêmes métriques et métadonnées en JSON lisible, écrits par `train.py` à chaque réentraînement. |
| `capture.py` | Remplace la capture de Rochester (ancienne API `mp.solutions`, absente de MediaPipe 1.x) par MediaPipe Tasks, en gardant leurs conventions : seuil de latéralité 0,9, vraie main du sujet, angle en pixels entiers. Leur inversion gauche/droite n'est plus nécessaire : MediaPipe 1.x étiquette directement la main du sujet sur une image non inversée. Contient aussi le rééchantillonnage à 30 images/s des repères envoyés en direct par le navigateur. |
| `score.py` | Mesures + note + contrôles qualité (main visible, nombre de tapotements, mesures hors de la plage d'entraînement). |
| `rochester/` | Code et données amont ([ROC-HCI/finger-tapping-severity](https://github.com/ROC-HCI/finger-tapping-severity), commit `5889255`, licence MIT). Une seule modification : trois imports manquants dans `feature_extraction.py`. |
| `vendor/libGLESv2.so.2` | Bibliothèque graphique exigée par MediaPipe sous Linux, absente de WSL sans sudo (paquet Ubuntu `libgles2`, chargé automatiquement si le système ne l'a pas). |

## Performances et limites

Validation croisée « un patient laissé de côté » sur les 489 vidéos (241 participants) :

| | MAE (points) | Corrélation de Pearson |
|---|---|---|
| Article (tableau 3) | 0,580 | 0,656 |
| Notre régénération | 0,597 | 0,625 |
| Écart moyen entre deux neurologues experts (article) | 0,53 | 0,72 |

L'écart avec l'article vient probablement des versions de bibliothèques (LightGBM 4.7 contre la version de
2023) : de petites variantes de réglage déplacent la MAE de ±0,01. C'est le même modèle, pas une copie bit à bit.

À garder en tête :

- **Ce n'est pas un diagnostic.** Le modèle note souvent 1 un sujet noté 0 par les neurologues, et il est peu fiable pour les notes 3 et 4, rares dans les données.
- **Il n'a jamais vu d'écart ON/OFF.** Pour le suivi, il vaut mieux comparer les mesures d'un patient à ses propres mesures (vitesse, amplitude) que regarder la note seule.
- **Repères dans les données** : l'amplitude médiane vaut environ 37° pour les vidéos notées 0, puis 29°, 24°, 17° et 11° pour les notes 1 à 4.
- **La capture n'est pas encore validée sur une vraie vidéo.** L'auto-test passe par des signaux synthétiques. Une vidéo sans main est bien refusée.
