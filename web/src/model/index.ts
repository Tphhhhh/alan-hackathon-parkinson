// >>> Point de branchement du modèle. <<<
// Quand le modèle est prêt : importez votre fonction (même signature que AnalyseurVideo),
// remplacez `analyserSimule` par elle et passez MODELE_REEL à true. Rien d'autre à modifier.

import type { AnalyseurVideo } from './contrat'
import { analyserSimule } from './simule'

export const analyser: AnalyseurVideo = analyserSimule
export const MODELE_REEL = false

export type { AnalyseurVideo, ContexteTest, EnregistrementMain, ResultatModele } from './contrat'
