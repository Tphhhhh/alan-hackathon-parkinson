// Gamification, côté affichage : compteur de nénuphars et grenouille habillée de la tenue achetée.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { IMAGE_NENUPHAR, imageTenue, useBoutique } from '../lib/boutique'
import { Grenouille } from './Mascotte'
import type { Pose } from './Mascotte'

/** Pastille « 🪷 30 » ; elle rebondit quand le nombre augmente. Avec `lien`, elle ouvre la boutique. */
export function CompteurNenuphars({ lien = false }: { lien?: boolean }) {
  const { nenuphars } = useBoutique()
  const avant = useRef(nenuphars)
  const [rebond, setRebond] = useState(0)
  useEffect(() => {
    if (nenuphars > avant.current) setRebond((n) => n + 1)
    avant.current = nenuphars
  }, [nenuphars])
  const contenu = (
    <>
      <img src={IMAGE_NENUPHAR} alt="" aria-hidden="true" />
      <b key={rebond} className={rebond ? 'rebond' : ''}>{nenuphars}</b>
      <span className="sr-only">nénuphars</span>
    </>
  )
  return lien
    ? <Link to="/patient/boutique" className="compteur-nenuphars" aria-label={`${nenuphars} nénuphars, ouvrir la boutique`}>{contenu}</Link>
    : <span className="compteur-nenuphars">{contenu}</span>
}

/**
 * La grenouille avec sa tenue. Les tenues n'existent que de face (geste OK) : avec une tenue,
 * on montre cette image quelle que soit la pose demandée ; sans tenue (« classique »), la pose habituelle.
 */
export function GrenouilleHabillee({ pose, hauteur, className }: { pose: Pose; hauteur: number; className?: string }) {
  const { porte } = useBoutique()
  if (porte === 'classique') return <Grenouille pose={pose} hauteur={hauteur} className={className} />
  return <img src={imageTenue(porte)} alt="" aria-hidden="true" className={className} style={{ height: hauteur, width: 'auto' }} />
}
