// Petits utilitaires de dates, en heure locale.

export const MINUTE = 60_000
export const HEURE = 60 * MINUTE
export const JOUR = 24 * HEURE

export function debutJour(d: Date): Date {
  const r = new Date(d)
  r.setHours(0, 0, 0, 0)
  return r
}

export function ajouterJours(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

export function ajouterMinutes(d: Date, n: number): Date {
  return new Date(d.getTime() + n * MINUTE)
}

export function memeJour(a: Date, b: Date): boolean {
  return debutJour(a).getTime() === debutJour(b).getTime()
}

/** "16:00" + jour → Date de ce jour à 16:00. */
export function aHoraire(horaire: string, jour: Date): Date {
  const [h, m] = horaire.split(':').map(Number)
  const r = new Date(jour)
  r.setHours(h, m, 0, 0)
  return r
}

export function cleJour(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function fmtHeure(d: Date | string): string {
  return new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
}

export function fmtDate(d: Date | string): string {
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
}

export function fmtDateCourte(d: Date | string): string {
  return new Date(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function fmtDateLongue(d: Date | string): string {
  return new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
}

export function fmtDuree(minutes: number): string {
  const m = Math.round(minutes)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`
}

/** Heure décimale (14.5 pour 14:30), utile pour les graphiques d'une journée. */
export function heureDecimale(d: Date | string): number {
  const x = new Date(d)
  return x.getHours() + x.getMinutes() / 60
}

export function fmtHeureDecimale(h: number): string {
  const hh = Math.floor(h)
  const mm = Math.round((h - hh) * 60)
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}
