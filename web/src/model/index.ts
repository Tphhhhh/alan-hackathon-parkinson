// >>> Point de branchement du modèle. <<<
// Quand le modèle est prêt : importez votre fonction (même signature que AnalyseurVideo),
// remplacez `analyserSimule` par elle et passez MODELE_REEL à true. Rien d'autre à modifier.

// Modèle de Rochester branché : il faut que le serveur tourne (voir web/MODELE.md).
// Pour revenir au score simulé : analyserSimule et MODELE_REEL = false.

import type { AnalyseurVideo } from './contrat'
import { analyserRochester } from './rochester'

export const analyser: AnalyseurVideo = analyserRochester
export const MODELE_REEL = true

export type { AnalyseurVideo, ContexteTest, EnregistrementMain, ResultatModele } from './contrat'
