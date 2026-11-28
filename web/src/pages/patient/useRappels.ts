// Rappels « C'est l'heure de vous filmer ».
// Sans serveur, les notifications ne partent que si l'app est ouverte (un onglet suffit, même en arrière-plan).

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Patient } from '../../types'
import { journee, LIBELLES_MOMENT } from '../../lib/protocole'
import type { TacheVideo } from '../../lib/protocole'
import { lireEtat, marquerNotifie, useEtat, useMaintenant } from '../../lib/store'

export function notificationsSupportees(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function useRappels(patient: Patient | null) {
  const e = useEtat()
  const now = useMaintenant()
  const navigate = useNavigate()
  const [rappel, setRappel] = useState<TacheVideo | null>(null)

  useEffect(() => {
    if (!patient) return
    const { taches } = journee(e, patient, now)
    const aNotifier = taches.find((t) => t.statut === 'maintenant' && !lireEtat().notifies.includes(t.id))
    if (!aNotifier) return
    marquerNotifie(aNotifier.id)
    setRappel(aNotifier)
    const url = `/patient/test?moment=${aNotifier.moment}`
    if (notificationsSupportees() && Notification.permission === 'granted') {
      const n = new Notification("C'est l'heure de vous filmer", {
        body: `${LIBELLES_MOMENT[aNotifier.moment]} : un test de 30 secondes.`,
        tag: aNotifier.id,
      })
      n.onclick = () => {
        window.focus()
        navigate(url)
        n.close()
      }
    }
  }, [e, now, patient, navigate])

  return { rappel, fermer: () => setRappel(null) }
}
