// Stockage de toutes les données dans le navigateur (localStorage).
// Les onglets patient et soignant d'un même navigateur partagent ces données
// et se mettent à jour l'un l'autre grâce à l'événement "storage".

import { useEffect, useState, useSyncExternalStore } from 'react'
import type { EtatApp, Mesure, Patient, PhaseIntensive, Prise, Signalement } from '../types'
import { creerEtatDemo } from '../demo/seed'
import { ajouterJours, debutJour, MINUTE } from './temps'

const CLE = 'parkinson-suivi-v1'

function charger(): EtatApp {
  try {
    const brut = localStorage.getItem(CLE)
    if (brut) {
      const e = JSON.parse(brut) as EtatApp
      if (e.version === 1) return e
    }
  } catch {
    // stockage indisponible ou données corrompues : on repart des données de démo
  }
  return creerEtatDemo(new Date())
}

let etat: EtatApp = charger()
const abonnes = new Set<() => void>()

function sauver() {
  try {
    localStorage.setItem(CLE, JSON.stringify(etat))
  } catch {
    // ignoré : la démo continue en mémoire
  }
}
sauver()

function prevenir() {
  abonnes.forEach((f) => f())
}

window.addEventListener('storage', (ev) => {
  if (ev.key !== CLE || !ev.newValue) return
  try {
    etat = JSON.parse(ev.newValue) as EtatApp
    prevenir()
  } catch {
    // ignoré
  }
})

export function lireEtat(): EtatApp {
  return etat
}

export function modifier(f: (e: EtatApp) => EtatApp) {
  etat = f(etat)
  sauver()
  prevenir()
}

function sAbonner(f: () => void) {
  abonnes.add(f)
  return () => {
    abonnes.delete(f)
  }
}

export function useEtat(): EtatApp {
  return useSyncExternalStore(sAbonner, lireEtat)
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

// ---------- Horloge (avec décalage pour la démo) ----------

export function maintenant(e: EtatApp = etat): Date {
  return new Date(Date.now() + e.decalageMinutes * MINUTE)
}

/** Heure courante, rafraîchie toutes les 15 s et à chaque changement de l'horloge de démo. */
export function useMaintenant(): Date {
  const e = useEtat()
  const [, setTic] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTic((t) => t + 1), 15_000)
    return () => clearInterval(id)
  }, [])
  return maintenant(e)
}

export function avancerHorloge(minutes: number) {
  modifier((e) => ({ ...e, decalageMinutes: e.decalageMinutes + minutes }))
}

export function allerA(cible: Date) {
  modifier((e) => ({ ...e, decalageMinutes: Math.round((cible.getTime() - Date.now()) / MINUTE) }))
}

export function allerDemainMatin() {
  const demain = ajouterJours(debutJour(maintenant()), 1)
  demain.setHours(7, 0, 0, 0)
  allerA(demain)
}

export function heureReelle() {
  modifier((e) => ({ ...e, decalageMinutes: 0 }))
}

/** Recharge les patients d'exemple et place l'horloge à 7 h ce matin :
 *  la démo s'ouvre sur la demande de vidéo « au réveil ». */
export function reinitialiserDemo() {
  const septHeures = debutJour(new Date())
  septHeures.setHours(7, 0, 0, 0)
  // Décalage non arrondi : l'horloge démarre à 7:00:00 pile, et « +1 h » tombe bien sur 8:00.
  etat = { ...creerEtatDemo(new Date()), decalageMinutes: (septHeures.getTime() - Date.now()) / MINUTE }
  sauver()
  prevenir()
}

// ---------- Actions ----------

export function ajouterPatient(p: Patient) {
  modifier((e) => ({ ...e, patients: [...e.patients, p] }))
}

export function majPatient(id: string, changements: Partial<Patient>) {
  modifier((e) => ({ ...e, patients: e.patients.map((p) => (p.id === id ? { ...p, ...changements } : p)) }))
}

export function ajouterPrise(patientId: string, heure: Date): Prise {
  const prise: Prise = { id: uid(), patientId, heure: heure.toISOString() }
  modifier((e) => ({ ...e, prises: [...e.prises, prise] }))
  return prise
}

export function supprimerPrise(id: string) {
  modifier((e) => ({ ...e, prises: e.prises.filter((p) => p.id !== id) }))
}

/** À l'heure prévue, la prise est enregistrée comme supposée faite à cette heure-là. */
export function enregistrerPriseSupposee(patientId: string, prevue: Date) {
  const iso = prevue.toISOString()
  modifier((e) => e.prises.some((p) => p.patientId === patientId && p.prevue === iso) ? e : {
    ...e, prises: [...e.prises, { id: uid(), patientId, heure: iso, prevue: iso, confirmee: false }],
  })
}

/** Le patient a appuyé sur « C'est fait » : la prise prend l'heure réelle. Renvoie l'identifiant de la prise. */
export function confirmerPrise(patientId: string, prevue: Date, heure: Date): string {
  const iso = prevue.toISOString()
  const existante = etat.prises.find((p) => p.patientId === patientId && p.prevue === iso)
  const id = existante?.id ?? uid()
  modifier((e) => ({
    ...e,
    prises: existante
      ? e.prises.map((p) => (p.id === id ? { ...p, heure: heure.toISOString(), confirmee: true } : p))
      : [...e.prises, { id, patientId, heure: heure.toISOString(), prevue: iso, confirmee: true }],
  }))
  return id
}

/**
 * « Je me suis trompé(e) » : la prise redevient supposée, à l'heure prévue.
 * Si l'heure prévue n'est pas encore passée (prise cochée en avance), la prise est simplement retirée.
 */
export function annulerConfirmation(id: string) {
  const now = maintenant()
  modifier((e) => ({
    ...e,
    prises: e.prises
      .filter((p) => !(p.id === id && p.prevue && new Date(p.prevue) > now))
      .map((p) => (p.id === id && p.prevue ? { ...p, heure: p.prevue, confirmee: false } : p)),
  }))
}

export function ajouterMesure(m: Mesure) {
  modifier((e) => ({ ...e, mesures: [...e.mesures, m] }))
}

export function ajouterSignalement(s: Signalement) {
  modifier((e) => ({ ...e, signalements: [...e.signalements, s] }))
}

export function ajouterPhase(p: PhaseIntensive) {
  modifier((e) => ({ ...e, phases: [...e.phases, p] }))
}

export function marquerNotifie(id: string) {
  modifier((e) => ({ ...e, notifies: [...e.notifies.slice(-200), id] }))
}

/** L'espace patient montre toujours cette patiente (démo) : pas d'écran de choix. */
export const PATIENTE_DEMO = 'jeanne-martin'

export function connecterPatient(id: string | null) {
  modifier((e) => ({ ...e, patientConnecte: id }))
}

/** Minutes écoulées depuis la dernière prise avant `heure`, ou null si aucune dans les 8 h. */
export function minutesDepuisDernierePrise(e: EtatApp, patientId: string, heure: Date): number | null {
  let meilleure: number | null = null
  for (const p of e.prises) {
    if (p.patientId !== patientId) continue
    const delta = (heure.getTime() - new Date(p.heure).getTime()) / MINUTE
    if (delta >= 0 && delta <= 8 * 60 && (meilleure === null || delta < meilleure)) meilleure = delta
  }
  return meilleure === null ? null : Math.round(meilleure)
}
