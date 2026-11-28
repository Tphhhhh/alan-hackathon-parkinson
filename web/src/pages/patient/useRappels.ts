// Rappels « C'est l'heure de votre médicament » et « C'est l'heure de vous filmer ».
// Sans serveur, les notifications ne partent que si l'app est ouverte (un onglet suffit, même en arrière-plan).

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Patient } from '../../types'
import { journee, LIBELLES_MOMENT } from '../../lib/protocole'
import type { TacheVideo } from '../../lib/protocole'
import { prisesPrevuesDuJour, FENETRE_CONFIRMATION_MIN } from '../../lib/prises'
import type { PrisePrevue } from '../../lib/prises'
import { enregistrerPriseSupposee, lireEtat, marquerNotifie, useEtat, useMaintenant } from '../../lib/store'
import { MINUTE } from '../../lib/temps'

export type Rappel = { type: 'prise'; prise: PrisePrevue } | { type: 'video'; tache: TacheVideo }

export function notificationsSupportees(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

function notifier(titre: string, corps: string, tag: string, auClic: () => void) {
  if (!notificationsSupportees() || Notification.permission !== 'granted') return
  const n = new Notification(titre, { body: corps, tag })
  n.onclick = () => {
    window.focus()
    auClic()
    n.close()
  }
}

export function useRappels(patient: Patient | null) {
  const e = useEtat()
  const now = useMaintenant()
  const navigate = useNavigate()
  const [rappel, setRappel] = useState<Rappel | null>(null)

  useEffect(() => {
    if (!patient) return

    // 1. Prises : à l'heure prévue, la prise est comptée comme faite et on prévient le patient.
    for (const p of prisesPrevuesDuJour(e, patient, now)) {
      if (p.statut === 'a_venir' || p.prise) continue
      enregistrerPriseSupposee(patient.id, p.prevue)
      const recente = now.getTime() - p.prevue.getTime() < FENETRE_CONFIRMATION_MIN * MINUTE
      if (!recente || lireEtat().notifies.includes(p.id)) continue
      marquerNotifie(p.id)
      setRappel({ type: 'prise', prise: p })
      notifier("C'est l'heure de votre médicament", `Médicament ${p.libelle}.`, p.id, () => navigate('/patient'))
      return
    }

    // 2. Vidéos.
    const { taches } = journee(e, patient, now)
    const aNotifier = taches.find((t) => t.statut === 'maintenant' && !lireEtat().notifies.includes(t.id))
    if (!aNotifier) return
    marquerNotifie(aNotifier.id)
    setRappel({ type: 'video', tache: aNotifier })
    const url = `/patient/test?moment=${aNotifier.moment}`
    notifier("C'est l'heure de vous filmer", `${LIBELLES_MOMENT[aNotifier.moment]} : un test de 30 secondes.`, aNotifier.id, () => navigate(url))
  }, [e, now, patient, navigate])

  return { rappel, fermer: () => setRappel(null) }
}
