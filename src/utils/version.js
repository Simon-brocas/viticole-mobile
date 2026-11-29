/**
 * Version affichée de l'application — fonction pure, testable sous Node
 * (voir test/smoke.mjs). La version est fixée au build (vite.config.js).
 */

/** { date: ISO, commit } → « 27 novembre 2026 à 08:08 · 7e89ba5 » (heure locale). */
export function libelleVersion(v) {
  if (!v?.date) return 'inconnue'
  const d = new Date(v.date)
  if (Number.isNaN(d.getTime())) return 'inconnue'
  const jour = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
  const heure = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  return `${jour} à ${heure}${v.commit ? ` · ${v.commit}` : ''}`
}
