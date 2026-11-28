# Contexte du projet : suivi ON/OFF de Parkinson par vidéo

Hackathon Alan, samedi 28 novembre 2026. Ce fichier rassemble le cadrage fourni par l'équipe.

## Le problème

Chez un patient Parkinson traité depuis plusieurs années (typiquement 4 à 6 ans et plus), le traitement devient instable au fil de la journée :

- **ON** : le médicament fait effet, le patient bouge à peu près normalement. Commence en général 30 min à 1 h après la prise.
- **OFF** : l'effet s'épuise ou n'a pas encore commencé. Lenteur, raideur, tremblements, parfois blocages. Surtout au réveil et juste avant la prise suivante.
- **Dyskinésies** : le médicament est en excès et provoque des mouvements involontaires.

Le neurologue ajuste doses et horaires pour maximiser le temps ON et réduire les OFF et les dyskinésies. Mais il ne voit le patient qu'une ou deux fois par an (selon France Parkinson, le rendez-vous suivant arrive 6 à 9 mois plus tard), et se fie à ce que le patient raconte de mémoire, souvent via un carnet papier rempli sur 2 à 3 jours avant le rendez-vous. Ce carnet reflète mal les états réels.

## Ce que l'app apporte

- **Elle objective ce qui est subjectif.** Au lieu de « je crois que ça allait mal hier après-midi », une courbe : à quelle heure le score se dégrade, de combien, combien de temps après la dernière prise.
- **Elle révèle des schémas invisibles pour le patient.** Exemple : la dose de midi perd son effet 30 min plus tôt que celle du matin, ou un pic de dyskinésies 1 h 30 après chaque prise.
- **Elle aide à ajuster entre deux consultations**, ou au moins à arriver en consultation avec des données plutôt que des souvenirs.
- **Elle alerte si ça se dégrade** avant la consultation prévue, pour consulter plus tôt.

La comparaison qui résume tout :

> Le carnet papier : « hier après-midi, je me sentais mal ».
> L'app : « 1 h 50 après chaque prise, votre score de lenteur augmente de 40 %, et ça dure 45 minutes avant que la prise suivante ne fasse effet ».

Même information que le PKG ou les montres dédiées, sans objet à acheter ni à porter : le téléphone déjà dans la poche, quelques secondes, plusieurs fois par jour.

## Les médicaments

- **Lévodopa** (Modopar, Sinemet) : le traitement de référence, celui qui crée les montagnes russes d'effet entre les prises.
- **Agonistes dopaminergiques** (pramipexole, ropinirole, rotigotine en patch) : effet plus doux et régulier, souvent en début de maladie.
- **Inhibiteurs enzymatiques** (rasagiline, entacapone) : prolongent l'effet de la dopamine ou de la lévodopa.
- **Anticholinergiques, amantadine** : plus ciblés (tremblements, dyskinésies), moins prescrits aujourd'hui.
- **Cas sévères** : stimulation cérébrale profonde, pompe à lévodopa ou apomorphine en continu.

### Pourquoi la lévodopa fluctue

- Sa durée d'action dans le sang est très courte (1 à 1,5 h) : l'effet monte et redescend vite, contrairement aux agonistes ou au patch.
- En début de maladie, les neurones restants stockent de la dopamine et lissent l'effet. Avec la progression, ce stock disparaît et chaque prise devient un pic suivi d'une chute.
- Le neurologue vise une fenêtre étroite entre « pas assez » (blocage, lenteur) et « trop » (mouvements involontaires). Elle se resserre avec les années.

### Ce qui fait varier l'état d'un jour à l'autre

- **Repas** : les protéines gênent l'absorption de la lévodopa ; le « ON retardé » survient souvent à la 1re dose ou après un repas.
- **Digestion** : à jeun, pic d'absorption en 15 à 60 min ; une vidange gastrique lente ou une constipation le retardent.
- **Stress**, **échecs de dose** (une prise sans effet), **OFF soudains** imprévisibles au stade avancé.
- Sur plusieurs mois : l'effet de chaque dose raccourcit et les fluctuations deviennent moins prévisibles.

## Suivi actuel et concurrence

- **À la maison** : carnet papier ON/OFF sur 3 jours avant chaque consultation. Il reflète mal les états moteurs réels.
- **En consultation** : grille ON/OFF et échelle MDS-UPDRS.
- **En EHPAD** : suivi neurologique souvent interrompu ou réduit.
- **Concurrence** : Parkinson's KinetiGraph (PKG, montre dédiée, le plus établi), smartwatches grand public en recherche clinique, capteurs portés (REMPARK, PERFORM). Tous demandent de porter un objet en continu.
- **Notre différence** : aucun matériel à porter, une vidéo de quelques secondes avec le téléphone du patient. Chiffre avancé : jusqu'à 50 % des patients ont des symptômes mal contrôlés malgré les outils existants (source à retrouver).

## Cible : le domicile

- France : 177 624 personnes traitées pour un Parkinson au 31/12/2020 (Santé publique France).
- Au Royaume-Uni, 10 à 15 % des patients vivent en maison de retraite. Appliqué à la France : environ 150 000 à 160 000 à domicile contre 18 000 à 27 000 en EHPAD (pas de chiffre national français trouvé).
- Après 5 ans de lévodopa, près de 40 % des patients ont des fluctuations motrices ; ils sont surtout à un stade intermédiaire, donc chez eux.
- L'EHPAD est moins adapté au départ : résidents à un stade très avancé, dose moins optimisée (confort plutôt qu'ajustement), personnel en sous-effectif. Il reste un canal B2B pour plus tard, avec un autre argument : vérifier que les doses sont données à l'heure.

## Protocole de tournage

Chaque vidéo est calée sur une prise de médicament, pas sur une heure fixe. Test : environ 30 s par vidéo (10 tapotements pouce-index par main).

### Phase intensive : 3 à 7 jours d'affilée, 4 vidéos par jour

1. Au réveil, avant la 1re prise (OFF du matin)
2. 1 h à 1 h 30 après la 1re prise (pic ON)
3. Juste avant une prise de l'après-midi (fin de dose)
4. 1 h à 1 h 30 après cette prise (deuxième pic ON)

En plus : une vidéo à la demande quand le patient se sent bloqué.

### Phase d'entretien : 2 à 3 jours par semaine, 2 vidéos par jour

- Avant la 1re prise
- 1 h à 1 h 30 après

L'écart entre les deux scores mesure la réponse à la dose ; on le compare semaine après semaine.

### À chaque vidéo, l'app enregistre

- l'heure de la dernière prise ;
- s'il y a eu un repas dans l'heure précédente (oui/non) ;
- le moment de la séance dans la journée (au réveil avant la prise, au pic d'effet, en fin de dose, au second pic, à la demande) et le délai en minutes depuis la prise : la démo les saisit pour relier chaque score à la prise, comme le recommande l'étude de Rochester (comparer des mesures prises au même délai après la dernière dose).

Correspondance avec les 4 vidéos du protocole intensif (plus la vidéo à la demande) :

| Vidéo du protocole | Moment saisi dans l'app |
|---|---|
| 1. au réveil, avant la 1re prise | `off_matin` |
| 2. 1 h à 1 h 30 après la 1re prise | `pic_on` |
| 3. juste avant la prise de l'après-midi | `fin_de_dose` |
| 4. 1 h à 1 h 30 après cette prise | `pic_on_2` |
| vidéo à la demande (patient bloqué) | `demande` |

### Quand lancer une phase intensive

- Toujours : dans les 7 à 10 jours avant chaque rendez-vous chez le neurologue
- 2 à 4 semaines après un changement de traitement
- Après une hospitalisation ou l'ajout d'un nouveau médicament

### Déclencheurs automatiques (repérés pendant la phase d'entretien)

- La vidéo « avant la prise » se dégrade pendant 2 à 3 semaines
- L'écart entre avant et après la prise se réduit (la prise améliore moins qu'avant)
- Des mouvements involontaires apparaissent sur la vidéo « après »
- Un nouveau signe apparaît (blocage de la marche, demi-tour difficile)
- Le patient filme beaucoup plus de vidéos à la demande
- Le patient ou un proche signale une chute ou un changement

### Règles anti-fausses alertes

- On compare toujours le patient à lui-même, jamais aux autres
- Un signal doit se répéter sur 2 sessions d'entretien d'affilée avant de déclencher
- Maximum 1 phase intensive déclenchée par mois

### Après une phase intensive

Un rapport court est envoyé au médecin traitant ou au neurologue. L'app ne modifie jamais la dose. Le rapport sert à décider s'il faut avancer le rendez-vous.

## Workflow patient / neurologue

Deux outils :

- **Patient (ou aidant)** : app mobile pour filmer, noter les prises, recevoir les rappels.
- **Neurologue** : tableau de bord web, rien à installer.

1. **Inscription en consultation** : le neurologue crée le patient, saisit le traitement et les horaires, lui donne un code ou un QR code ; l'app programme les rappels.
2. **Au quotidien** : le patient appuie sur « dose prise », reçoit une notification 1 h à 1 h 30 plus tard pour filmer 30 s ; l'IA calcule le score. Le neurologue ne regarde pas ces données tous les jours.
3. **Entre deux rendez-vous** : alertes seulement (tendance qui se dégrade), vers le neurologue ou une infirmière ; le patient reçoit le conseil d'avancer son rendez-vous.
4. **Avant et pendant la consultation** : phase intensive automatique 7 jours avant, rapport d'une page (courbe ON/OFF par jour, réponse à chaque dose, heure où l'effet s'épuise) lu en 2 minutes ; nouvelle phase intensive 1 à 2 semaines après un changement de traitement.

Modèle économique cible : télésurveillance médicale remboursée en France depuis 2023 (forfait mensuel par patient), à condition d'être inscrit sur la liste LATM, ce qui suppose un dispositif médical marqué CE.

## Périmètre de la démo

- L'app patient, avec l'enregistrement de la dose et le test vidéo.
- Le rapport d'une page que le patient apporte en consultation ou dépose dans Mon espace santé.
- La courbe d'une journée avec 4 points (OFF, ON, fin de dose, ON).
- Tableau de bord neurologue, alertes et remboursement : présentés comme la V2 dans le pitch.

## Ce que disent les 2 études du repo

### Rochester : `etude parkinson.pdf`

Islam et al., *Using AI to measure Parkinson's disease severity at home*, npj Digital Medicine 6:156 (2023).

- **Dispositif** : 250 participants (172 Parkinson, 78 témoins) filmés à la webcam via un site web (parktest.net), à 80 % chez eux, sans supervision. 489 vidéos de finger tapping, notées 0 à 4 (item 3.4 du MDS-UPDRS) par 3 neurologues experts.
- **Suivi de la main** : MediaPipe Hands, 21 points. Le signal est l'**angle pouce–poignet–index**, qui ne dépend pas de la distance à la caméra. Une image est jugée sans main si la confiance est < 0,9 ; on interpole les trous courts, puis on retire le 1er et le dernier tapotement.
- **Mesures les plus corrélées à la note des neurologues** : écart interquartile de la vitesse (r = −0,56), vitesse médiane (−0,52), amplitude médiane (−0,50), amplitude max (−0,41), irrégularité de la fréquence et des périodes (+0,27 à +0,32). Il y a aussi les interruptions (vitesse < 50°/s), les blocages, l'apériodicité et le décrément d'amplitude.
- **Modèle** : LightGBM sur 22 mesures. Erreur moyenne de 0,58 point, contre 0,53 entre deux experts et 0,83 pour des non-spécialistes. Le modèle classe 63 % des sujets notés 0 en 1, et il est peu fiable pour les notes 3 et 4 (peu d'exemples).
- **Qualité vidéo** : la qualité dégradée gêne peu le modèle, mais le flou fort et le bruit font baisser la confiance de MediaPipe. Les auteurs recommandent un retour en temps réel au patient (cadrage, lumière).
- **ON/OFF** : pas étudié. Les auteurs le citent comme piste future. Ils rappellent aussi la bonne pratique : comparer des mesures prises à la même heure, au même délai après la dernière prise.
- **Code et données publics (licence MIT)** : https://github.com/ROC-HCI/finger-tapping-severity. On y trouve l'extraction des mesures, l'entraînement du modèle et un CSV de 488 vidéos avec les 53 mesures et les notes des experts.

### Avicenne : `parkinson.pdf`

Vignoud et al., *Video-Based Automated Assessment of Movement Parameters Consistent with MDS-UPDRS III in Parkinson's Disease*, Journal of Parkinson's Disease 12 (2022). Équipe de l'hôpital Avicenne (AP-HP, Bobigny) et du Collège de France.

- **Dispositif** : 36 patients et 11 témoins filmés au smartphone en consultation (720×1280, 30 ou 60 images/s) pour les items 3.4 (finger tapping), 3.5 (mouvements de la main) et 3.6 (pronation-supination).
- **Mesure du finger tapping** : distance entre les bouts du pouce et de l'index, lissée (Savitzky-Golay) et normalisée. Les 10 répétitions sont détectées avec `scipy.signal.find_peaks`, et on analyse 9 cycles.
- **7 paramètres** : fréquence ; variation entre les 3 premiers et les 3 derniers cycles de la durée, de l'amplitude et de la vitesse ; fatigue (amplitude min / max − 1) ; deux variations issues d'un ajustement périodique.
- **Résultats** : la baisse d'amplitude, la baisse de vitesse et la fatigue sont corrélées à la note des neurologues, mais pas la fréquence seule. Un arbre de décision de profondeur 3 explique 61 % de la variance pour le finger tapping (R² = 0,609).
- **Les neurologues ne s'accordent pas** : sur 272 vidéos, 5 neurologues n'ont donné la même note que dans 58 cas (ICC = 0,79). C'est un argument pour une mesure objective.
- **Vidéos inexploitables** : seules 67 % des vidéos de finger tapping ont passé l'analyse automatique.
- **Notations à l'aveugle** : les neurologues ne savaient pas si le patient était ON ou OFF, et l'écart ON/OFF n'a pas été analysé.
- **Pour le pitch** : les auteurs écrivent que des vidéos faites à la maison, dans un contexte moins stressant que la consultation, donneraient une évaluation plus fiable au quotidien. Ils envisagent un suivi à distance avec des vidéos faites par le patient ou un aidant.

## Sources citées

- Notation OFF le matin / ON 60 à 90 min après lévodopa : https://pmc.ncbi.nlm.nih.gov/articles/PMC6754945
- 85 % des patients fluctuants ont des OFF tôt le matin : https://link.springer.com/article/10.1007/s40120-023-00486-5
- ON retardé, repas, OFF soudains : https://pmc.ncbi.nlm.nih.gov/articles/PMC9884436/
- Absorption de la lévodopa et vidange gastrique : https://nature.com/articles/s41531-023-00541-w.pdf
- Prévalence en France : https://www.santepubliquefrance.fr/en/les-actualites/parkinsons-disease-how-has-situation-evolved-between-2016-and-2020
- Patients en maison de retraite (Royaume-Uni) : https://researchportal.northumbria.ac.uk/en/publications/medication-use-in-people-with-late-stage-parkinsons-disease-and-p/
- 40 % de fluctuations après 5 ans : https://www.frontiersin.org/journals/aging-neuroscience/articles/10.3389/fnagi.2017.00206/pdf
- EHPAD (Avicenne, 2026) : https://www.em-consulte.com/article/1849108
- Retards d'administration en maison de retraite (Australie) : https://www.mq.edu.au/faculty-of-medicine-health-and-human-sciences/departments-and-schools/australian-institute-of-health-innovation/news/parkinsons-medication-delays-in-aged-care
- Délai entre consultations (France Parkinson) : https://www.lequotidiendumedecin.fr/hopital/relations-medecin-patient/acces-direct-les-kines-la-manoeuvre-pour-une-nouvelle-consultation-de-prevention
- Télésurveillance : https://www.vidal.fr/infos-pratiques/telesante-telesurveillance-medecins-liberaux-id16625.html
- Page Notion « Marmot2019 » (workspace ldvr) : pas encore accessible.
