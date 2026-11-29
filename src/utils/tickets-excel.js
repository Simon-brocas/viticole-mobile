/**
 * Onglet « Tickets » de l'export Excel : une ligne par ticket, avec remises,
 * TVA par taux et répartition du paiement — fonctions pures, testables sous
 * Node (voir test/smoke.mjs). Mise en forme dans src/excel.js.
 */
import { tvaTicket, MODES } from './recu.js'
import { tauxTexte, euros } from './z.js'

const r2 = x => Math.round(x * 100) / 100

/** Taux de TVA présents dans les tickets (colonnes « TVA 20 % », « TVA 5,5 % »…), du plus fort au plus faible. */
export function tauxDesTickets(tickets) {
  const taux = new Set()
  for (const t of tickets) {
    for (const v of tvaTicket(t)?.taux ?? []) taux.add(v.taux)
  }
  return [...taux].sort((a, b) => b - a)
}

/** « Chinon rouge ×3 ; Crémant 1 carton de 6 ; Vouvray (dégustation ×0.5) » */
export function resumeArticles(t) {
  return t.lignes.map(l => {
    if (l.type === 'degustation') return `${l.nom} (dégustation ×${l.quantite})`
    if (l.type === 'offert') return `${l.nom} (offert ×${l.quantite})`
    if (l.unite === 'carton') {
      return `${l.nom} ${l.quantite} carton${l.quantite > 1 ? 's' : ''}${l.carton_taille ? ` de ${l.carton_taille}` : ''}`
    }
    return `${l.nom} ×${l.quantite}`
  }).join(' ; ')
}

/** Remise sur le ticket : « −5 % », « −2.00 € », « prix 30.00 € » (vide sans remise). */
function detailRemiseTicket(t) {
  if (!(t.remise_ticket > 0) || !t.remise_ticket_type) return ''
  const v = t.remise_ticket_valeur
  if (t.remise_ticket_type === 'pct') return `−${v} %`
  if (t.remise_ticket_type === 'prix') return `prix ${euros(v)}`
  return `−${euros(v)}`
}

export const COLONNES_MONTANTS = ['Montant brut (€)', 'Remises articles (€)', 'Remise ticket (€)', 'Total TTC (€)', 'Total HT (€)']

export function enTetesTickets(taux) {
  return [
    'N°', 'Date', 'Heure', 'Articles',
    ...COLONNES_MONTANTS, 'Détail remise ticket',
    ...taux.map(x => `TVA ${tauxTexte(x)} (€)`), 'TVA totale (€)',
    'Paiement', 'Espèces (€)', 'CB (€)', 'Chèque (€)', 'Remis (€)', 'Rendu (€)', 'Statut',
  ]
}

/**
 * Valeurs d'une ligne. Ticket antérieur à la TVA (sans taux figé) : cases TVA
 * et HT vides. Ticket annulé : montants gardés, statut renseigné (exclu des totaux).
 */
export function ligneTicket(t, taux) {
  const tva = tvaTicket(t)
  const payant = t.total > 0
  return [
    t.numero, t.date, t.heure, resumeArticles(t),
    t.total_brut, t.remise_lignes, t.remise_ticket, t.total,
    tva ? tva.ht : payant ? '' : 0,
    detailRemiseTicket(t),
    ...taux.map(x => tva ? (tva.taux.find(v => v.taux === x)?.tva ?? 0) : payant ? '' : 0),
    tva ? tva.tva : payant ? '' : 0,
    t.mode_paiement ? (MODES[t.mode_paiement] ?? t.mode_paiement) : 'Sans paiement',
    t.montant_especes, t.montant_cb, t.montant_cheque,
    t.montant_remis ?? '', t.rendu ?? '',
    t.annule ? `Annulé le ${t.annule_le}` : '',
  ]
}

/** Ligne de totaux, tickets annulés exclus. */
export function totauxTickets(tickets, taux) {
  const valides = tickets.filter(t => !t.annule)
  const somme = f => r2(valides.reduce((s, t) => s + (f(t) || 0), 0))
  const tvas = valides.map(t => tvaTicket(t))
  const sommeTva = f => r2(tvas.reduce((s, v) => s + (v ? f(v) : 0), 0))
  return [
    '', '', '', `TOTAL (${valides.length} ticket${valides.length > 1 ? 's' : ''}, hors annulés)`,
    somme(t => t.total_brut), somme(t => t.remise_lignes), somme(t => t.remise_ticket), somme(t => t.total),
    sommeTva(v => v.ht), '',
    ...taux.map(x => sommeTva(v => v.taux.find(l => l.taux === x)?.tva ?? 0)),
    sommeTva(v => v.tva),
    '', somme(t => t.montant_especes), somme(t => t.montant_cb), somme(t => t.montant_cheque), '', '', '',
  ]
}
