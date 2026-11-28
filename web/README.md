# App web : suivi ON/OFF Parkinson

Deux interfaces dans la même app :

- **Espace patient** (`/patient`) : bouton « J'ai pris mon médicament », vidéos du jour selon la phase (intensive ou entretien), rappels « C'est l'heure de vous filmer », test vidéo guidé de 30 s, vidéo « je me sens bloqué(e) », signalement de chute.
- **Espace soignant** (`/soignant`) : liste des patients et alertes, création d'un patient (traitement, horaires, RDV, code à donner au patient), fiche patient (courbe d'une journée, évolution avant/après la prise, prises, vidéos), rapport d'une page imprimable.

Le protocole appliqué est celui de `../CONTEXTE.md`.

## Lancer en local

```bash
cd web
npm install
npm run dev
```

Puis ouvrir l'adresse affichée (http://localhost:5173). La caméra fonctionne sur `localhost` ; en ligne, il faut du HTTPS.

## Pour la démo

- Les données restent **dans le navigateur** (localStorage). Ouvrez l'espace patient et l'espace soignant dans **deux onglets** : ils se mettent à jour l'un l'autre.
- 3 patients d'exemple sont chargés au premier lancement :
  - **Jeanne Martin** (code `JM4K2P`) : en phase intensive avant son RDV, l'effet de chaque prise s'épuise avant la suivante, 2 alertes.
  - **Paul Lefèvre** (code `PL9T5R`) : chute signalée hier, phase intensive déclenchée automatiquement.
  - **Marie Dubois** (code `MD7Q3X`) : stable, en entretien.
- La **barre noire** en haut fait avancer l'heure (+15 min, +1 h, demain 7:00) pour montrer les rappels sans attendre. « Réinitialiser la démo » recharge les données d'exemple.

Scénario conseillé : patiente Jeanne → « J'ai pris mon médicament » → « +1 h » → le rappel arrive → test vidéo → onglet soignant, la vidéo apparaît dans la fiche de Jean → « Rapport d'une page ».

## Ce qui est simulé

- **Le score vidéo** : `src/model/simule.ts` renvoie un score plausible selon le temps écoulé depuis la prise, sans analyser la vidéo. Le vrai modèle se branche dans `src/model/index.ts` : voir **[MODELE.md](./MODELE.md)**.
- **Les notifications** ne partent que si l'app est ouverte (un onglet suffit). Les vraies notifications push demandent un serveur.
- **Pas de comptes** : le patient se relie avec son code, le soignant n'a pas de connexion.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `src/lib/protocole.ts` | Phase du jour, vidéos attendues et leurs fenêtres horaires |
| `src/lib/alertes.ts` | Déclencheurs automatiques, règles anti-fausses alertes |
| `src/lib/analyse.ts` | Constats « ce qu'il faut retenir », tableau des prises, journée type |
| `src/lib/store.ts` | Données (localStorage), horloge de démo |
| `src/demo/seed.ts` | Patients d'exemple |
| `src/model/` | Point de branchement du modèle |
| `src/pages/patient/` | Espace patient et test vidéo |
| `src/pages/soignant/` | Espace soignant et rapport |

## Design de l'espace patient

Public âgé : police **Lexend** (conçue pour faciliter la lecture), texte de 20 px minimum, gros boutons, une seule information à la fois dans la bulle de la grenouille. La mascotte (images détourées dans `public/mascotte/`) change de pose selon la situation : `src/components/Mascotte.tsx`.
