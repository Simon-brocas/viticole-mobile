/** Dates d'un salon ('AAAA-MM-JJ') en toutes lettres courtes — fonctions pures. */
function fmt(d) {
  if (!d) return ''
  // Midi : la date seule serait lue en UTC et reculerait d'un jour à l'ouest (Antilles, Québec)
  return new Date(`${d}T12:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** « 26 → 27 déc. 2026 » : mois et année ne sont pas répétés s'ils sont communs. */
export function periode(debut, fin) {
  if (!debut || !fin || debut === fin) return fmt(debut || fin)
  const memeAnnee = debut.slice(0, 4) === fin.slice(0, 4)
  const memeMois = memeAnnee && debut.slice(0, 7) === fin.slice(0, 7)
  const court = new Date(`${debut}T12:00`).toLocaleDateString('fr-FR',
    memeMois ? { day: 'numeric' } : { day: 'numeric', month: 'short', ...(memeAnnee ? {} : { year: 'numeric' }) })
  return `${court} → ${fmt(fin)}`
}
