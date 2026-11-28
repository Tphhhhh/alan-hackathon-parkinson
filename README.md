# Suivi ON/OFF de Parkinson par vidéo de tapotement

Hackathon Alan, 28 novembre 2026. Le patient filme 10 tapotements pouce-index avec sa webcam ou son téléphone ;
on en tire une note de lenteur des gestes (0 à 4, item 3.4 du MDS-UPDRS) avec le modèle publié par l'université
de Rochester. Cadrage produit et synthèse des études : [CONTEXTE.md](CONTEXTE.md).

## Lancer la démo live

```bash
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt   # une seule fois
.venv/bin/python app/server.py
```

Puis ouvrir **http://localhost:8000** dans Chrome ou Edge et autoriser la caméra. Depuis WSL, le navigateur Windows
joint le serveur directement. Au premier lancement, le serveur télécharge MediaPipe JS (15 Mo) et le modèle de main
(8 Mo) ; ensuite la démo marche hors ligne.

Déroulé : choisir la main, la montrer à la caméra (le bandeau passe au vert), appuyer sur **Lancer le test** ou la
barre d'espace, tapoter 10 fois. Le test s'arrête seul au 10e tapotement et affiche la note, les mesures et
l'amplitude de chaque tapotement. Chaque test est ajouté à `data/sessions.jsonl` (non versionné).

## Lire le résultat

Le modèle tasse l'échelle 0-4 : les vidéos notées 0, 1, 2, 3 et 4 par les neurologues y obtiennent en médiane
0,73 / 1,11 / 1,60 / 2,08 / 2,86. Arrondir l'indice induirait en erreur (2,3 deviendrait « 2 · léger » alors que
ces vidéos ressemblent surtout à celles notées 3). La page affiche donc un **verdict** : la catégorie des
neurologues dont la médiane est la plus proche (Normal < 0,92 ≤ Minime < 1,36 ≤ Léger < 1,84 ≤ Modéré < 2,47 ≤ Sévère),
avec une jauge colorée, l'écart avec le test précédent de la même main et la courbe des tests du jour
(en haut = mieux). L'indice brut reste affiché en petit.

Pour imiter un état OFF en démo : petits tapotements (10-15°), de plus en plus petits, à 2-3 par seconde avec
une hésitation. Un geste lent mais ample n'est pas « mauvais » pour le modèle, et un rythme très lent sort de
ses données.

## Comment ça marche

```
navigateur                                   serveur (app/server.py)
webcam 30 img/s ─► MediaPipe Hand Landmarker ─► repères de chaque image ─► model/capture.py : main, angle, 30 img/s
(app/static/app.js)  affichage + compteur en direct                       model/score.py : mesures Rochester + LightGBM
                                                                          ─► note 0-4, mesures, amplitude par tapotement
```

Le navigateur ne calcule rien de définitif : le serveur refait tout le calcul avec le code de Rochester
([model/README.md](model/README.md)), le même que pour une vidéo enregistrée :

```bash
.venv/bin/python model/score.py ma_video.mp4 --hand right
```

## Vérifier

```bash
.venv/bin/python -m pytest -q                  # chaîne complète sur signaux synthétiques, API comprise
.venv/bin/python model/score.py --selftest
```
