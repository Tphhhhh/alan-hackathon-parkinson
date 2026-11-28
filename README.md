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

Déroulé d'une **séance** (comme l'item 3.4 du MDS-UPDRS, qui note chaque main séparément) : renseigner le moment,
l'heure de la dernière prise et le repas, puis **main droite** et **main gauche** à la suite, 10 tapotements chacune.
Chaque test s'arrête seul au 10e tapotement ; une main ratée se refait sans perdre l'autre. Le résultat montre
les deux notes sur 10, l'écart avec la séance précédente pour chaque main et l'**asymétrie** (Parkinson commence
souvent d'un côté : la main la plus touchée est celle qui suit le mieux les fluctuations ON/OFF). La courbe du jour
trace une ligne par main. Chaque test est ajouté à `data/sessions.jsonl` avec son identifiant de séance, et ses
repères bruts à `data/raw/` (non versionnés).

## Lire le résultat : une note sur 10

Le modèle de Rochester sort un indice de 0 à 4 qui tasse l'échelle : les vidéos notées 0, 1, 2, 3 et 4 par les
neurologues y obtiennent en médiane 0,73 / 1,11 / 1,60 / 2,08 / 2,86. On le recale sur ces repères (interpolation
linéaire) puis on l'affiche **sur 10, où 10 = geste normal** : chaque repère tombe sur 10 / 7,5 / 5 / 2,5 / 0,
et 2,5 points valent 1 point de l'échelle des neurologues.

| Note sur 10 | ≥ 8,75 | 6,25 – 8,75 | 3,75 – 6,25 | 1,25 – 3,75 | < 1,25 |
|---|---|---|---|---|---|
| Verdict | Normal (vert) | Minime (vert clair) | Léger (jaune) | Modéré (orange) | Sévère (rouge) |

Le recalage garde l'ordre des tests mais colle un peu moins à la note des neurologues vidéo par vidéo (écart moyen
0,72 point contre 0,60 pour l'indice brut ; note exacte 44 % contre 51 %, sachant que deux neurologues experts ne
sont d'accord que dans 51 % des cas). L'indice brut reste enregistré et affiché en petit.

La page montre la note en grand, une jauge de « ralenti » à « normal », l'écart avec le test précédent de la même
main (en points sur 10) et la courbe des tests du jour (en haut = mieux).

**Le test se fait le plus vite possible.** Dans l'étude, les personnes sans symptôme tapotent environ 4 fois par
seconde sans s'arrêter, et 98 % des vidéos (patients compris) dépassent 2 par seconde. Tapoter « assez vite » à
1,5 par seconde avec des pauses donne une note de 3 à 4 sur 10, même sans Parkinson. Pendant le test, la page affiche
le rythme en direct (vert à partir de 3 par seconde) ; le résultat liste ce qui pèse sur la note (pauses, doigts
lents, ouverture réduite, ouverture qui diminue), comparé au geste des sujets notés 0.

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

## API de la démo

| Route | Rôle |
|---|---|
| `POST /api/score` | note un test (repères MediaPipe + contexte) et l'ajoute à `data/sessions.jsonl` |
| `POST /api/explain` | lecture de la séance en langage simple (Claude, ou texte modèle sans clé) |
| `GET /api/sessions` | tout l'historique (les tests anciens sont complétés zone/note à la lecture), filtrable : `?hand=left|right`, `?ok=true|false`, `?limit=N` |
| `GET /api/sessions/summary` | une ligne par séance, les deux mains agrégées avec la pire zone atteinte |
| `GET /api/sessions/{id}` | une seule séance, `404` si inconnue (le message liste les séances connues) |
| `DELETE /api/sessions` | efface tout l'historique (bouton « Effacer » de la page) |
| `DELETE /api/sessions/{id}` | supprime une seule séance, `404` si inconnue |
| `GET /api/stats` | chiffres d'ensemble : tests totaux/ok, nb de séances, moyenne/min/max de la note sur 10, répartition par zone |
| `GET /api/config` | contraintes publiques de `POST /api/score` (moments connus, bornes du payload) lues dans le schéma des modèles |
| `GET /api/zones` | seuils, libellés et textes des verdicts, pour la jauge et la courbe du jour |
| `GET /api/health` | sonde de santé (load balancer + `HEALTHCHECK` du conteneur) |
| `GET /api/ask?q=...` | question libre à la passerelle du hackathon (modèle `claude-sonnet`), renvoie `{"answer": ...}` ; `500` explicite si `HACKATHON_AI_BASE_URL`/`HACKATHON_AI_KEY` manquent |

## Vérifier

```bash
.venv/bin/python -m pytest -q                  # chaîne complète sur signaux synthétiques, API comprise
.venv/bin/python model/score.py --selftest
```

La suite épingle les garanties de la chaîne : rééchantillonnage 30 img/s sans interpolation à travers un trou de
suivi, temps immobile rogné avant/après le geste, gardes-fours (main vue < 50 %, moins de 5 tapotements, repères
invalides → 422 ou refus propre), note sur 10 monotone et bornée, zones à seuil exact, lignes JSON corrompues ignorées,
et les routes de l'historique (filtres, résumé par séance, statistiques, suppressions).
S'y ajoutent : les bornes exposées par `GET /api/config` (lues dans le schéma Pydantic, pas recopiées),
le champ `previous` de `POST /api/score` (dernière note ok de la même main, test refusé ignoré),
le mode `mirrored` et le compteur `labels_seen`, `GET /api/ask` (500 explicite sans clé, forward à la
passerelle avec `x-api-key`), et le comportement sur historique vide (stats à 0/`None`, résumé `[]`,
`POST /api/explain` en 404).

## Lecture par Claude

Après chaque séance, la page affiche 3-4 phrases en langage simple : les deux notes, l'écart entre les mains,
l'évolution depuis la séance précédente du jour (reliée au délai depuis la prise) et ce qui pèse sur la note.
Le serveur (`app/explain.py`, route `POST /api/explain`) les demande à Claude via la passerelle LiteLLM du hackathon,
avec le SDK Anthropic (`base_url` = la passerelle). Seuls les chiffres et le contexte de la séance partent : ni identifiant, ni repère brut.

| Variable | Rôle |
|---|---|
| `HACKATHON_AI_BASE_URL` | URL de la passerelle, ex. `https://ze800a795-zaa24ca99-gtw.qovery.dev` |
| `HACKATHON_AI_KEY` | clé de la passerelle (secret) |
| `HACKATHON_AI_MODEL` | modèle côté passerelle, défaut `claude-sonnet` |

Sans clé, ou si la passerelle ne répond pas, la page affiche une « lecture automatique (sans IA) » construite à partir
des mêmes chiffres : la démo et les environnements de prévisualisation marchent sans secret.

## Docker en local

Même image que Qovery, construite et servie en local (port 8000) :

```bash
docker build -t parkinson-tapping .
docker run --rm -p 8000:8000 -v "$PWD/data:/app/data" parkinson-tapping   # http://localhost:8000
```

Le volume `data` conserve les séances entre les redémarrages du conteneur ; sans lui, elles repartent de zéro.

## Déployer (Qovery)

Le `Dockerfile` construit l'image de la démo (port 8000) : MediaPipe JS et le modèle de main y sont téléchargés à la
construction, et `model/score.py --selftest` doit passer pour que l'image soit livrée. Chaque pull request obtient son
environnement de prévisualisation Qovery, cloné de l'environnement principal.

Attention : `data/` vit sur le disque du conteneur. Toutes les personnes qui ouvrent l'URL partagent le même historique
(et le bouton « Effacer » l'efface pour tout le monde), et il repart de zéro à chaque redéploiement. Pour une démo,
pas pour de vrais patients.
