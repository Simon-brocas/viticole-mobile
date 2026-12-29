/**
 * Mise en forme du tableau de bord (données de ops.getTableauDeBord) —
 * fonctions pures, testables sous Node (voir test/smoke.mjs).
 */

/** 9 → « 9h », plage 9 → « 9h–10h » */
export const libelleHeure = h => `${h}h`
export const plageHeure = h => `${h}h–${h + 1}h`

/** Heure au plus fort CA (à égalité, la plus tôt) ; null sans vente. */
export function heureForte(heures) {
  let best = null
  for (const h of heures) if (h.ca > 0 && (!best || h.ca > best.ca)) best = h
  return best
}

/** Articles classés par CA ou par quantité (unités), du premier au dernier. */
export function classerArticles(articles, critere = 'ca') {
  const cle = critere === 'unites' ? 'unites' : 'ca'
  const autre = cle === 'ca' ? 'unites' : 'ca'
  return [...articles].sort((a, b) => b[cle] - a[cle] || b[autre] - a[autre] || a.nom.localeCompare(b.nom))
}

/** 12.5 → « 12,5 % » */
export const pourcent = x => `${String(x).replace('.', ',')} %`

/** Quantité de dégustation : 3.5 → « 3,5 » */
export const quantite = x => String(x).replace('.', ',')

/** Salons classés selon un critère (ca, ca_jour, ticket_moyen) ; sans valeur en dernier. */
export function classerSalons(salons, critere = 'ca') {
  return [...salons].sort((a, b) =>
    (b[critere] ?? -1) - (a[critere] ?? -1) || b.ca - a.ca || a.nom.localeCompare(b.nom))
}
