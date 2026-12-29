/**
 * Test de bout en bout de la logique métier (portage de backend/smoke_test.py).
 * S'exécute sous Node sur une base en mémoire : npm test
 */
import initSqlJs from 'sql.js'
import * as ops from '../src/db/operations.js'
import { verifyPassword, hashPassword } from '../src/db/auth.js'
import { backupsToDelete } from '../src/db/backups.js'
import { suggestionsEspeces } from '../src/utils/especes.js'
import { reconcilierPanier } from '../src/utils/panier.js'
import { prixArrondis } from '../src/utils/remise.js'
import { libelleVersion } from '../src/utils/version.js'
import { lirePreferencesRetour, SON_SUCCES, SON_REFUS } from '../src/utils/retour.js'
import { heureForte, classerArticles, classerSalons, plageHeure, pourcent } from '../src/utils/bilan.js'
import { tauxDesTickets, resumeArticles, enTetesTickets, ligneTicket, totauxTickets } from '../src/utils/tickets-excel.js'
import { horodatageUtc, rappelJourPasse, rappelFinDeJournee, texteDernierExport, libelleSauvegarde } from '../src/utils/sauvegarde.js'
import { zTexte, detailArticle, dateLongue } from '../src/utils/z.js'
import { libelleCoupure, totalDetail, lireEcart, ecartSigne, GROUPES } from '../src/utils/comptage.js'
import { libelleRemise, texteRemise, tvaTicket, quantiteLigne, paiementTexte, recuTexte } from '../src/utils/recu.js'
import { normaliserEntete, trouverColonnes, lignesCatalogue, lireCsv, decoderTexte } from '../src/utils/catalogue.js'
import { lireCatalogue, classeurCatalogue } from '../src/catalogue-fichier.js'
import { niveauStock, categoriesDe, filtrerProduits, alertesFranchies, messageAlertes, SANS_CATEGORIE, STOCK_BAS } from '../src/utils/stock.js'

let passed = 0
let failed = 0

function ok(cond, label) {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}`)
  } else {
    failed++
    console.error(`  ✗ ${label}`)
  }
}

function throws(fn, label, match) {
  try {
    fn()
    failed++
    console.error(`  ✗ ${label} (aucune erreur levée)`)
  } catch (e) {
    const okMsg = !match || String(e.message).includes(match)
    if (okMsg) {
      passed++
      console.log(`  ✓ ${label}`)
    } else {
      failed++
      console.error(`  ✗ ${label} (message inattendu : ${e.message})`)
    }
  }
}

const SQL = await initSqlJs()
const db = new SQL.Database()

console.log('— Schéma et compte admin')
ops.initSchema(db)
await ops.ensureAdmin(db, hashPassword)
ok((await ops.authStatus(db, verifyPassword)).default_password === true, 'mot de passe par défaut détecté')

console.log('— Authentification')
await ops.login(db, verifyPassword, 'admin123')
ok(true, 'login admin123')
try {
  await ops.login(db, verifyPassword, 'mauvais')
  ok(false, 'login refusé avec mauvais mot de passe')
} catch {
  ok(true, 'login refusé avec mauvais mot de passe')
}
await ops.changePassword(db, { verifyPassword, hashPassword }, 'admin123', 'nouveau1')
await ops.login(db, verifyPassword, 'nouveau1')
ok(true, 'changement de mot de passe + login')
// hash werkzeug scrypt (généré par le desktop) vérifiable ici
const scryptHash = 'scrypt:32768:8:1$giLPJ4oEiNHTA2CE$3384761b021f82376515b2f7fc51c9fa2ef9966ebe0398da54fe0f0ef9cc1c25ed385b0c0a968e92980c3d308fce925854a436729be27dc0695809bd04fd9e0f'
ok(await verifyPassword(scryptHash, 'admin123') === true, 'hash scrypt werkzeug vérifié (compat desktop)')

console.log('— Produits')
const p1 = ops.createProduit(db, { nom: 'Chinon Rouge', prix: 8.5 })
const p2 = ops.createProduit(db, { nom: 'Vouvray Blanc', prix: 6, carton_taille: 6, carton_prix: 34 })
throws(() => ops.createProduit(db, { nom: '', prix: 5 }), 'nom obligatoire')
throws(() => ops.createProduit(db, { nom: 'X', prix: -2 }), 'prix négatif refusé')
throws(() => ops.createProduit(db, { nom: 'X', prix: 5, carton_taille: 6 }), 'carton incomplet refusé')
throws(() => ops.createProduit(db, { nom: 'X', prix: 5, carton_taille: 1, carton_prix: 10 }), 'carton < 2 refusé')
ok(ops.getProduits(db).length === 2, '2 produits actifs')

console.log('— Salon et stocks')
const salon = ops.createSalon(db, { nom: 'Salon de Tours', lieu: 'Tours', date_debut: '2026-07-25', date_fin: '2026-07-27' })
throws(() => ops.createSalon(db, { nom: '  ' }), 'nom de salon obligatoire')
const sid = salon.id
ok(ops.getSalonProduits(db, sid).length === 2, 'produits liés au salon à la création')
ops.updateSalonProduit(db, sid, p1.id, { selectionne: 1, stock_initial: 24, stock_restant: 24 })
ops.updateSalonProduit(db, sid, p2.id, { selectionne: 1, stock_initial: 60, stock_restant: 60 })
throws(() => ops.updateSalonProduit(db, sid, p1.id, { selectionne: 1, stock_initial: -1, stock_restant: 0 }),
  'stock négatif refusé')

console.log('— Ventes : validations')
throws(() => ops.ajouterVente(db, sid, { items: [] }), 'panier vide refusé')
throws(() => ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 2 }], mode_paiement: 'Bitcoin',
}), 'mode de paiement invalide refusé')
throws(() => ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 1.5 }], mode_paiement: 'CB',
}), 'quantité non entière refusée (vente normale)')
throws(() => ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 0.3, type_quantite: 'degustation' }],
}), 'dégustation non multiple de 0.5 refusée')
throws(() => ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 1, unite: 'carton' }], mode_paiement: 'CB',
}), 'carton sans définition refusé', 'Pas de carton')
throws(() => ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 2 }], mode_paiement: 'Especes', montant_remis: 10,
}), 'espèces insuffisantes refusées', 'insuffisant')
throws(() => ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 2 }], mode_paiement: 'Mixte',
  montant_especes: 10, montant_cb: 5, montant_cheque: 0,
}), 'total mixte incorrect refusé', 'ne correspond pas')
throws(() => ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 100 }], mode_paiement: 'CB',
}), 'stock insuffisant refusé', 'Stock insuffisant')

console.log('— Ventes : cas nominaux')
let r = ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 2, sync_id: 'v1' }],
  mode_paiement: 'Especes', montant_remis: 20,
})
ok(r.total === 17, 'vente espèces : total 17 €')
r = ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 2, sync_id: 'v1' }],
  mode_paiement: 'Especes', montant_remis: 20,
})
ok(r.duplicate === true, 'doublon sync_id ignoré (idempotence)')
ops.ajouterVente(db, sid, {
  items: [
    { produit_id: p1.id, quantite: 1, sync_id: 'v2a' },   // 8.50
    { produit_id: p2.id, quantite: 1, unite: 'carton', sync_id: 'v2b' }, // 34.00
  ],
  mode_paiement: 'Mixte', montant_especes: 20, montant_cb: 22.5, montant_cheque: 0,
})
ok(true, 'panier mixte bouteille + carton accepté')
ops.ajouterVente(db, sid, {
  items: [{ produit_id: p2.id, quantite: 1.5, type_quantite: 'degustation', sync_id: 'v3' }],
})
ops.ajouterVente(db, sid, {
  items: [{ produit_id: p1.id, quantite: 1, type_quantite: 'offert', sync_id: 'v4' }],
})
ok(true, 'dégustation 1.5 et offert acceptés sans paiement')

console.log('— Stocks après ventes')
const sp = Object.fromEntries(ops.getSalonProduits(db, sid).map(x => [x.produit_id, x]))
ok(sp[p1.id].stock_restant === 24 - 2 - 1 - 1, `Chinon restant = 20 (obtenu ${sp[p1.id].stock_restant})`)
ok(sp[p2.id].stock_restant === 60 - 6 - 1.5, `Vouvray restant = 52.5 (obtenu ${sp[p2.id].stock_restant})`)

console.log('— Stats')
const stats = ops.getStats(db, sid)
ok(stats.total_global === 17 + 8.5 + 34, `CA global 59.50 (obtenu ${stats.total_global})`)
ok(stats.total_especes === 17 + 20, `espèces 37.00 (obtenu ${stats.total_especes})`)
ok(stats.total_cb === 22.5, `CB 22.50 (obtenu ${stats.total_cb})`)
ok(stats.total_cheque === 0, 'chèque 0')
ok(stats.nb_unites === 2 + 1 + 6, `unités vendues 9 (obtenu ${stats.nb_unites})`)
ok(stats.nb_cartons === 1, 'cartons vendus 1')
ok(stats.nb_degustations === 1.5, 'dégustations 1.5')
ok(stats.nb_offerts === 1, 'offerts 1')

console.log('— Répartition mixte (prorata au centime)')
const parts = ops.prorate(42.5, [8.5, 34])
ok(Math.abs(parts[0] + parts[1] - 42.5) < 1e-9, 'somme des parts = montant')
const ventesMixte = ops.getVentes(db, sid).filter(v => v.mode_paiement === 'Mixte')
const sumEsp = ventesMixte.reduce((s, v) => s + v.montant_especes, 0)
const sumCb = ventesMixte.reduce((s, v) => s + v.montant_cb, 0)
ok(Math.abs(sumEsp - 20) < 1e-9, `parts espèces mixte = 20 (obtenu ${sumEsp})`)
ok(Math.abs(sumCb - 22.5) < 1e-9, `parts CB mixte = 22.5 (obtenu ${sumCb})`)

console.log('— Fond de caisse')
const today = new Date()
const pad = n => String(n).padStart(2, '0')
const dateStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
ops.setCaisse(db, sid, { date: dateStr, montant_initial: 150 })
throws(() => ops.setCaisse(db, sid, { date: '2026-13-45', montant_initial: 10 }), 'date invalide refusée')
throws(() => ops.setCaisse(db, sid, { date: dateStr, montant_initial: -5 }), 'fond négatif refusé')
const caisse = ops.getCaisse(db, sid)
ok(caisse.length === 1, '1 jour de caisse')
ok(caisse[0].especes_encaissees === 37, `espèces encaissées 37 (obtenu ${caisse[0].especes_encaissees})`)
ok(caisse[0].solde === 187, `solde 187 (obtenu ${caisse[0].solde})`)

console.log('— Annulation de ticket (restaure le stock)')
const vente = ops.getVentes(db, sid).find(v => v.sync_id === 'v1')
throws(() => ops.supprimerVente(db, sid, vente.id), 'ligne d’un ticket : suppression seule refusée', 'annulez le ticket')
const t1 = ops.getTickets(db, sid).find(t => t.lignes.some(l => l.vente_id === vente.id))
ok(t1.numero === 1 && t1.total === 17 && t1.lignes.length === 1, 'la vente v1 est le ticket n°1 (17 €)')
ops.annulerTicket(db, sid, t1.id)
const spAfter = Object.fromEntries(ops.getSalonProduits(db, sid).map(x => [x.produit_id, x]))
ok(spAfter[p1.id].stock_restant === 22, `stock restauré à 22 (obtenu ${spAfter[p1.id].stock_restant})`)
ok(ops.getStats(db, sid).total_global === 42.5, 'CA recalculé après annulation')
ok(ops.getTicket(db, sid, t1.id).annule === true && ops.getTicket(db, sid, t1.id).annule_le, 'ticket conservé, marqué annulé')
throws(() => ops.annulerTicket(db, sid, t1.id), 'double annulation refusée', 'déjà annulé')

console.log('— Suppression d’une ligne sans ticket (saisie sur le PC)')
db.run(`INSERT INTO ventes (salon_id, produit_id, type_quantite, quantite, unite, nb_bouteilles, prix_unitaire,
        mode_paiement, total, date, heure, sync_id) VALUES (?, ?, 'normal', 1, 'bouteille', 1, 8.5, 'CB', 8.5, ?, '12:00', 'pc1')`,
  [sid, p1.id, ops.localDate()])
db.run('UPDATE salon_produits SET stock_restant = stock_restant - 1 WHERE salon_id = ? AND produit_id = ?', [sid, p1.id])
const ligneSansTicket = ops.getVentesSansTicket(db, sid)
ok(ligneSansTicket.length === 1 && ligneSansTicket[0].sync_id === 'pc1', 'ligne sans ticket listée à part')
ops.supprimerVente(db, sid, ligneSansTicket[0].id)
ok(ops.getSalonProduits(db, sid).find(x => x.produit_id === p1.id).stock_restant === 22, 'suppression d’une ligne sans ticket : stock restauré')
ok(ops.getStats(db, sid).total_global === 42.5, 'CA inchangé après suppression de la ligne PC')

console.log('— Export : assemblage des données')
const exportData = ops.getExportData(db, sid)
ok(exportData.salon.nom === 'Salon de Tours', 'salon présent')
ok(exportData.ventes.length === ops.getVentes(db, sid).length, 'toutes les ventes présentes')
ok(exportData.salonProduits.length === 2, '2 produits en stock')
ok(exportData.caisse.length === 1, 'caisse présente')

console.log('— Photos')
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
ops.checkPhoto('produits', jpeg)
ops.setPhotoExterne(db, 'produits', p1.id)
ok(ops.getPhoto(db, 'produits', p1.id)?.length === 0, 'base : marqueur vide, image hors base')
ok(ops.getProduits(db).find(p => p.id === p1.id).has_photo === 1, 'has_photo = 1 avec le marqueur')
throws(() => ops.checkPhoto('produits', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])),
  'format non image refusé')
throws(() => ops.checkPhoto('ventes', jpeg), 'table photo inconnue refusée')
ops.deletePhoto(db, 'produits', p1.id)
ok(ops.getPhoto(db, 'produits', p1.id) === null, 'photo supprimée')

console.log('— Photos hors base : migration et export desktop')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const sa = ops.createSalon(d, { nom: 'A' }).id
  const pa = ops.createProduit(d, { nom: 'X', prix: 5 }).id
  const pb = ops.createProduit(d, { nom: 'Y', prix: 6 }).id
  // Base au format desktop : images dans la base
  d.run('UPDATE produits SET photo = ? WHERE id = ?', [jpeg, pa])
  d.run('UPDATE salons SET photo = ? WHERE id = ?', [jpeg, sa])
  const store = new Map()
  const list = ops.photosInternes(d)
  ok(list.length === 2, '2 photos internes détectées (salon + article)')
  for (const p of list) store.set(`${p.table}/${p.id}`, p.bytes)
  ops.externaliserPhotos(d, list)
  ok(ops.photosInternes(d).length === 0, 'plus aucune image dans la base après migration')
  ok(ops.getProduits(d).find(p => p.id === pa).has_photo === 1, 'has_photo conservé après migration')
  ok(ops.getProduits(d).find(p => p.id === pb).has_photo === 0, 'article sans photo inchangé')
  // Export vers le PC : copie de la base avec images réinjectées
  const copy = new SQL.Database(d.export())
  ops.internaliserPhotos(copy, (t, id) => store.get(`${t}/${id}`))
  const back = ops.getPhoto(copy, 'produits', pa)
  ok(back?.length === jpeg.length && back.every((b, i) => b === jpeg[i]), 'export : image réinjectée à l’identique')
  ok(ops.getPhoto(copy, 'salons', sa)?.length === jpeg.length, 'export : photo de salon réinjectée')
  ok(ops.getPhoto(d, 'produits', pa)?.length === 0, 'base courante non modifiée par l’export')
  // Marqueur sans image (ex. sauvegarde restaurée après suppression)
  store.delete(`salons/${sa}`)
  ops.retirerMarqueursOrphelins(d, (t, id) => store.has(`${t}/${id}`))
  ok(ops.getSalons(d).find(s => s.id === sa).has_photo === 0, 'marqueur orphelin retiré')
  ok(ops.getProduits(d).find(p => p.id === pa).has_photo === 1, 'marqueur valide conservé')
  const copy2 = new SQL.Database(d.export())
  store.delete(`produits/${pa}`)
  ops.internaliserPhotos(copy2, (t, id) => store.get(`${t}/${id}`))
  ok(ops.getPhoto(copy2, 'produits', pa) === null, 'export : image introuvable → NULL (pas de BLOB vide)')
  copy.close(); copy2.close(); d.close()
}

console.log('— Index des ventes')
const idx = ops.queryAll(db, "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='ventes'").map(r => r.name)
ok(idx.includes('idx_ventes_salon_date') && idx.includes('idx_ventes_salon_produit'), 'index ventes créés')
const plan = ops.queryAll(db, 'EXPLAIN QUERY PLAN SELECT * FROM ventes WHERE salon_id = ? ORDER BY date DESC, heure DESC, id DESC', [1])
  .map(r => r.detail).join(' | ')
ok(plan.includes('idx_ventes_salon_date') && !plan.includes('TEMP B-TREE'), `liste des ventes servie par l'index, sans tri (${plan})`)

console.log('— Suppression de salon (soft delete)')
ops.updateSalon(db, sid, { nom: 'Salon de Tours', actif: 0 })
ok(ops.getSalons(db).find(s => s.id === sid).actif === 0, 'salon désactivé, données conservées')

console.log('— Arrondis et date locale')
ok(ops.round2(9.9 * 3) === 29.7, `3 × 9.90 arrondi à 29.70 (obtenu ${ops.round2(9.9 * 3)})`)
ok(ops.round2(16.3 * 6) === 97.8, '6 × 16.30 arrondi à 97.80')
ok(ops.localDate(new Date(2026, 9, 14, 0, 30)) === '2026-10-14', 'date locale à 00h30 = jour même')

console.log('— Conservation des sauvegardes')
const key = (day, h) => `viticole-2026-10-${String(day).padStart(2, '0')}-${String(h).padStart(2, '0')}-00-00`
// 20 jours avec 3 ouvertures par jour, puis 15 ouvertures le jour du salon
const keys = []
for (let d = 1; d <= 20; d++) for (const h of [8, 12, 18]) keys.push(key(d, h))
for (let h = 0; h < 15; h++) keys.push(`viticole-2026-10-21-09-${String(h).padStart(2, '0')}-00`)
keys.push('import-inconnu')
const del = new Set(backupsToDelete(keys))
const kept = keys.filter(k => !del.has(k))
ok(!del.has('import-inconnu'), 'clé au format inconnu jamais supprimée')
ok(kept.includes(key(20, 18)), 'la veille du salon est conservée malgré 15 ouvertures')
ok(kept.includes(key(8, 18)) && !kept.includes(key(7, 18)), '14 jours distincts conservés, pas plus')
ok(kept.filter(k => k.startsWith('viticole-2026-10-21')).length === 5, '5 dernières ouvertures conservées')
ok(kept.length === 5 + 13 + 1, `${kept.length} sauvegardes conservées (attendu 19)`)
ok(!kept.includes(key(20, 8)), 'seule la dernière sauvegarde d’un jour passé est gardée')
ok(backupsToDelete(['zeste-2026-10-01-08-00-00', 'viticole-2026-10-02-08-00-00'], 1, 1)[0] === 'zeste-2026-10-01-08-00-00',
  'tri chronologique indépendant du préfixe')

console.log('— Montants rapides espèces')
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const round = x => Math.round(x * 100) / 100
ok(eq(suggestionsEspeces(26.7), [30, 40, 50]), `26.70 → 30, 40, 50 (obtenu ${suggestionsEspeces(26.7)})`)
ok(eq(suggestionsEspeces(9.9), [10, 20, 50]), `9.90 → 10, 20, 50 (obtenu ${suggestionsEspeces(9.9)})`)
ok(eq(suggestionsEspeces(50), [60, 100, 200]), `50 → 60, 100, 200 (obtenu ${suggestionsEspeces(50)})`)
ok(eq(suggestionsEspeces(4.5), [5, 10, 20]), `4.50 → 5, 10, 20 (obtenu ${suggestionsEspeces(4.5)})`)
ok(eq(suggestionsEspeces(250), [260, 300]), `250 → 260, 300 (obtenu ${suggestionsEspeces(250)})`)
ok(eq(suggestionsEspeces(0), []), 'total nul : aucune suggestion')

console.log('— Reprise du panier')
const fiche = (id, extra = {}) => ({ produit_id: id, nom: `P${id}`, prix: 10, carton_taille: 6, carton_prix: 50, ...extra })
const brouillonPanier = [
  { key: 1, produit: fiche(1), type: 'normal', unite: 'bouteille', quantite: 2 },
  { key: 2, produit: fiche(2), type: 'normal', unite: 'carton', quantite: 1 },
  { key: 3, produit: fiche(3), type: 'offert', unite: 'bouteille', quantite: 1 },
]
const frais = [fiche(1, { prix: 12, stock_restant: 7 }), fiche(2, { carton_taille: null, carton_prix: null })]
const repris = reconcilierPanier(brouillonPanier, frais)
ok(repris.length === 1 && repris[0].key === 1, 'lignes impossibles retirées (article retiré, carton supprimé)')
ok(repris[0].produit.prix === 12 && repris[0].produit.stock_restant === 7, 'fiche article mise à jour (prix, stock)')

console.log('— Récap par jour et Z de caisse')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const sz = ops.createSalon(d, { nom: 'Salon Z', lieu: 'Tours' }).id
  const r = ops.createProduit(d, { nom: 'Rouge', prix: 9.9, carton_taille: 6, carton_prix: 54 }).id
  const b = ops.createProduit(d, { nom: 'Blanc', prix: 8 }).id
  for (const id of [r, b]) ops.updateSalonProduit(d, sz, id, { selectionne: 1, stock_initial: 100, stock_restant: 100 })
  const J1 = '2026-10-13', J2 = '2026-10-14'
  ops.ajouterVente(d, sz, { date: J1, heure: '10:00', items: [{ produit_id: r, quantite: 2 }], mode_paiement: 'CB' })
  ops.ajouterVente(d, sz, { date: J2, heure: '09:15', mode_paiement: 'Especes', montant_remis: 30,
    items: [{ produit_id: r, quantite: 3 }] })
  ops.ajouterVente(d, sz, { date: J2, heure: '11:40', mode_paiement: 'Mixte', montant_especes: 20, montant_cb: 42,
    items: [{ produit_id: r, quantite: 1, unite: 'carton' }, { produit_id: b, quantite: 1 }] })
  ops.ajouterVente(d, sz, { date: J2, heure: '16:05', items: [
    { produit_id: b, quantite: 1.5, type_quantite: 'degustation' }, { produit_id: r, quantite: 1, type_quantite: 'offert' }] })
  ops.setCaisse(d, sz, { date: J2, montant_initial: 150 })

  const tout = ops.getStats(d, sz)
  const j2 = ops.getStats(d, sz, J2)
  ok(tout.total_global === 111.5, `stats salon : 111.50 (obtenu ${tout.total_global})`)
  ok(j2.total_global === 91.7, `stats du 14 : 91.70 (obtenu ${j2.total_global})`)
  ok(j2.total_especes === 49.7 && j2.total_cb === 42 && j2.total_cheque === 0,
    `stats du 14 par mode : espèces 49.70, CB 42 (obtenu ${j2.total_especes} / ${j2.total_cb})`)
  ok(ops.getStats(d, sz, J1).total_global === 19.8, 'stats du 13 : 19.80')
  ok(ops.getStats(d, sz, '2026-10-20').total_global === 0, 'jour sans vente : 0')
  throws(() => ops.getStats(d, sz, '14/10/2026'), 'date mal formée refusée', 'Date invalide')

  const z = ops.getZ(d, sz, J2)
  ok(z.salon.nom === 'Salon Z' && z.date === J2, 'Z : salon et date')
  ok(z.premiere === '09:15' && z.derniere === '16:05' && z.nb_lignes === 5, `Z : ventes de 09:15 à 16:05, 5 lignes (obtenu ${z.premiere}-${z.derniere}, ${z.nb_lignes})`)
  ok(z.stats.nb_unites === 10 && z.stats.nb_cartons === 1, `Z : 10 unités dont 1 carton (obtenu ${z.stats.nb_unites})`)
  const zr = z.articles.find(a => a.nom === 'Rouge'), zb = z.articles.find(a => a.nom === 'Blanc')
  ok(z.articles[0].nom === 'Rouge', 'Z : articles triés par CA décroissant')
  ok(zr.unites === 9 && zr.cartons === 1 && zr.offerts === 1 && zr.total === 83.7, `Z : Rouge 9 u, 1 carton, 1 offert, 83.70 (obtenu ${JSON.stringify(zr)})`)
  ok(zb.unites === 1 && zb.degustations === 1.5 && zb.total === 8, 'Z : Blanc 1 u, 1.5 dégust., 8.00')
  ok(z.caisse.fond_initial === 150 && z.caisse.especes === 49.7 && z.caisse.solde_theorique === 199.7,
    `Z : caisse 150 + 49.70 = 199.70 (obtenu ${JSON.stringify(z.caisse)})`)
  const z1 = ops.getZ(d, sz, J1)
  ok(z1.caisse.fond_initial === null && z1.caisse.solde_theorique === 0, 'Z sans fond de caisse : fond null, solde = espèces')
  const zVide = ops.getZ(d, sz, '2026-10-20')
  ok(zVide.nb_lignes === 0 && zVide.articles.length === 0 && zVide.stats.total_global === 0, 'Z d’un jour sans vente : vide')
  throws(() => ops.getZ(d, 999, J2), 'Z : salon inconnu refusé', 'Salon introuvable')

  const txt = zTexte(z)
  ok(txt.startsWith('Z DE CAISSE — Salon Z (Tours)'), 'texte : en-tête')
  ok(txt.includes(dateLongue(J2)) && dateLongue(J2) === 'mercredi 14 octobre 2026', `texte : date longue (${dateLongue(J2)})`)
  ok(txt.includes("Chiffre d'affaires : 91.70 €") && txt.includes('- Espèces : 49.70 €'), 'texte : CA et modes')
  ok(txt.includes('- Rouge : 9 unités dont 1 carton · 1 offert — 83.70 €'), 'texte : ligne article')
  ok(txt.includes('- Solde théorique : 199.70 €'), 'texte : solde théorique')
  ok(zTexte(z1).includes('- Fond initial : non saisi'), 'texte : fond non saisi')
  ok(zTexte(zVide).includes('Aucune vente ce jour'), 'texte : jour sans vente')
  ok(detailArticle({ unites: 1, cartons: 0, degustations: 0, offerts: 2 }) === '1 unité · 2 offerts', 'détail article : singulier / pluriel')
  d.close()
}

console.log('— Comptage de caisse')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const sc = ops.createSalon(d, { nom: 'Salon C' }).id
  const pc = ops.createProduit(d, { nom: 'Rouge', prix: 9.9 }).id
  ops.updateSalonProduit(d, sc, pc, { selectionne: 1, stock_initial: 50, stock_restant: 50 })
  const J = '2026-10-14'
  ops.setCaisse(d, sc, { date: J, montant_initial: 150 })
  ops.ajouterVente(d, sc, { date: J, heure: '10:00', mode_paiement: 'Especes', items: [{ produit_id: pc, quantite: 3 }] })

  // 150 + 29.70 = 179.70 théorique ; compté : 1×100 + 1×50 + 1×20 + 1×5 + 2×2 + 1×0.50 + 1×0.20 = 179.70
  const detail = { 10000: 1, 5000: 1, 2000: 1, 500: 1, 200: 2, 50: 1, 20: 1, 10: 0 }
  ok(ops.totalComptage(detail).montant === 179.7, `total du comptage : 179.70 (obtenu ${ops.totalComptage(detail).montant})`)
  ok(!('10' in ops.totalComptage(detail).detail), 'coupures à zéro retirées du détail')
  throws(() => ops.totalComptage({ 300: 1 }), 'coupure inconnue refusée', 'Coupure inconnue')
  throws(() => ops.totalComptage({ 100: -1 }), 'nombre négatif refusé')
  throws(() => ops.totalComptage({ 100: 1.5 }), 'nombre non entier refusé')
  throws(() => ops.totalComptage(null), 'détail absent refusé')
  throws(() => ops.setComptage(d, sc, { date: 'hier', detail }), 'date invalide refusée', 'Date invalide')
  ok(ops.totalComptage({ 1: 3, 2: 1, 5: 1 }).montant === 0.1, 'centimes exacts : 3×0.01 + 0.02 + 0.05 = 0.10')

  ok(ops.getCaisse(d, sc)[0].comptage === null && ops.getCaisse(d, sc)[0].ecart === null, 'avant comptage : pas d’écart')
  ok(ops.setComptage(d, sc, { date: J, detail }).montant === 179.7, 'comptage enregistré')
  let row = ops.getCaisse(d, sc)[0]
  ok(row.comptage.montant === 179.7 && row.comptage.detail[10000] === 1 && /^\d{2}:\d{2}$/.test(row.comptage.heure),
    'comptage relu (montant, détail, heure)')
  ok(row.ecart === 0, `caisse juste : écart 0 (obtenu ${row.ecart})`)
  ok(row.montant_initial === 150 && row.especes_encaissees === 29.7 && row.solde === 179.7,
    'champs de l’export Excel inchangés')

  // Une vente espèces après le comptage : l'écart suit (manquant)
  ops.ajouterVente(d, sc, { date: J, heure: '18:30', mode_paiement: 'Especes', items: [{ produit_id: pc, quantite: 1 }] })
  row = ops.getCaisse(d, sc)[0]
  ok(row.ecart === -9.9, `vente après comptage : manquant −9.90 (obtenu ${row.ecart})`)
  ops.setComptage(d, sc, { date: J, detail: { ...detail, 1000: 1 } })
  row = ops.getCaisse(d, sc)[0]
  ok(row.ecart === 0.1, `recomptage : excédent +0.10 (obtenu ${row.ecart})`)
  ok(ops.queryAll(d, 'SELECT * FROM comptage_caisse').length === 1, 'recomptage : remplace, une seule ligne par jour')

  const z = ops.getZ(d, sc, J)
  ok(z.caisse.compte === 189.7 && z.caisse.ecart === 0.1 && z.caisse.solde_theorique === 189.6,
    `Z : compté 189.70, théorique 189.60, écart +0.10 (obtenu ${JSON.stringify(z.caisse)})`)
  const tz = zTexte(z)
  ok(tz.includes('- Espèces comptées : 189.70 €') && tz.includes('- Écart : +0.10 € (excédent)'), 'texte du Z : comptage et écart')

  ops.deleteComptage(d, sc, J)
  ok(ops.getCaisse(d, sc)[0].comptage === null && ops.getZ(d, sc, J).caisse.compte === null, 'comptage effacé')
  ok(zTexte(ops.getZ(d, sc, J)).includes('- Caisse non comptée'), 'texte du Z : caisse non comptée')

  ok(libelleCoupure(2000) === '20 €' && libelleCoupure(50) === '0,50 €' && libelleCoupure(5) === '0,05 €', 'libellés des coupures')
  ok(GROUPES[0].coupures.length === 6 && GROUPES[1].coupures.length === 8, '6 billets, 8 pièces')
  ok(totalDetail({ 2000: '3', 50: '', 10: '7' }) === 60.7, 'total de la saisie en cours (champs texte)')
  ok(lireEcart(0.004).libelle === 'Caisse juste' && lireEcart(-2).libelle === 'Manquant' && lireEcart(1).libelle === 'Excédent',
    'lecture de l’écart')
  ok(ecartSigne(-3.5) === '−3.50 €' && ecartSigne(1.2) === '+1.20 €' && ecartSigne(0) === '0.00 €', 'écart signé')
  d.close()
}

console.log('— Remises et tickets')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const st = ops.createSalon(d, { nom: 'Salon T' }).id
  const A = ops.createProduit(d, { nom: 'A', prix: 10 }).id
  const Bp = ops.createProduit(d, { nom: 'B', prix: 25, carton_taille: 6, carton_prix: 140 }).id
  for (const id of [A, Bp]) ops.updateSalonProduit(d, st, id, { selectionne: 1, stock_initial: 100, stock_restant: 100 })
  const J = '2026-10-14'

  // 3 × A à 10 € −10 % = 27 ; B 25 € −5 € = 20 ; dégustation ; puis −10 % sur le ticket (4.70)
  const r = ops.ajouterVente(d, st, {
    date: J, heure: '10:00', mode_paiement: 'Especes', montant_remis: 50,
    remise: { type: 'pct', valeur: 10 },
    items: [
      { produit_id: A, quantite: 3, remise: { type: 'pct', valeur: 10 } },
      { produit_id: Bp, quantite: 1, remise: { type: 'eur', valeur: 5 } },
      { produit_id: A, quantite: 0.5, type_quantite: 'degustation' },
    ],
  })
  ok(r.total === 42.3 && r.ticket.numero === 1, `total net 42.30, ticket n°1 (obtenu ${r.total}, n°${r.ticket?.numero})`)
  const lv = ops.getVentes(d, st).sort((a, b) => a.id - b.id)
  ok(lv[0].total === 24.3 && lv[1].total === 18 && lv[2].total === 0,
    `lignes nettes : 24.30 / 18.00 / 0 (obtenu ${lv.map(v => v.total)})`)
  ok(lv[0].prix_unitaire === 10 && lv[1].prix_unitaire === 25, 'prix unitaire catalogue conservé')
  ok(ops.getStats(d, st).total_global === 42.3, 'CA (calcul du desktop) = montant net')
  ok(ops.getStats(d, st).total_especes === 42.3, 'espèces = montant net')
  const t = ops.getTicket(d, st, r.ticket.id)
  ok(t.total_brut === 55 && t.remise_lignes === 8 && t.remise_ticket === 4.7 && t.total === 42.3,
    `ticket : brut 55, remises lignes 8, ticket 4.70, net 42.30 (obtenu ${t.total_brut}/${t.remise_lignes}/${t.remise_ticket}/${t.total})`)
  ok(t.remise_ticket_type === 'pct' && t.remise_ticket_valeur === 10, 'ticket : remise −10 % mémorisée')
  ok(t.montant_remis === 50 && t.rendu === 7.7 && t.montant_especes === 42.3, 'ticket : remis 50, rendu 7.70')
  ok(t.lignes.length === 3 && t.lignes[0].nom === 'A' && t.lignes[0].remise.valeur === 10 &&
     t.lignes[0].remise_ligne === 3 && t.lignes[0].part_ticket === 2.7 && t.lignes[1].part_ticket === 2,
    'reçu figé : lignes, remises et répartition au prorata')
  ok(t.salon.nom === 'Salon T', 'ticket : salon joint pour le reçu')

  // Reçu texte
  const rt = recuTexte(t)
  ok(rt.startsWith('Salon T\nTicket n°1 · 14/10/2026 à 10:00'), 'reçu : en-tête')
  ok(rt.includes('  3 × 10.00 € = 30.00 €\n  Remise −10 % : −3.00 €'), 'reçu : ligne et remise article')
  ok(rt.includes('  dégustation × 0.5'), 'reçu : dégustation sans prix')
  ok(rt.includes('Sous-total : 55.00 €') && rt.includes('Remises articles : −8.00 €') &&
     rt.includes('Remise ticket −10 % : −4.70 €') && rt.includes('TOTAL : 42.30 €'), 'reçu : sous-total, remises, total')
  ok(rt.includes('Paiement : Espèces · remis 50.00 € · rendu 7.70 €'), 'reçu : paiement espèces')
  ok(libelleRemise({ type: 'pct', valeur: 15 }) === '−15 %' && libelleRemise({ type: 'eur', valeur: 2.5 }) === '−2.50 €', 'libellés de remise')
  ok(quantiteLigne({ type: 'normal', unite: 'carton', quantite: 2, carton_taille: 6, prix_unitaire: 54 }) === '2 cartons de 6 × 54.00 €',
    'quantité : cartons')
  ok(paiementTexte({ mode_paiement: 'Mixte', montant_especes: 10, montant_cb: 5, montant_cheque: 0 }) === 'Mixte · espèces 10.00 € · CB 5.00 €',
    'paiement mixte détaillé')
  ok(paiementTexte({ mode_paiement: null }) === 'Sans paiement', 'ticket sans paiement (dégustations seules)')

  // Mixte avec remise : la somme des paiements doit égaler le net
  throws(() => ops.ajouterVente(d, st, { mode_paiement: 'Mixte', montant_especes: 10, montant_cb: 10,
    remise: { type: 'eur', valeur: 5 }, items: [{ produit_id: A, quantite: 2 }] }),
  'mixte : paiements comparés au montant net', 'ne correspond pas')
  const r2 = ops.ajouterVente(d, st, { date: J, heure: '11:00', mode_paiement: 'Mixte', montant_especes: 10, montant_cb: 5,
    remise: { type: 'eur', valeur: 5 }, items: [{ produit_id: A, quantite: 2 }] })
  ok(r2.total === 15 && r2.ticket.numero === 2, 'mixte 10 + 5 = 15 après remise 5 € : ticket n°2')
  throws(() => ops.ajouterVente(d, st, { mode_paiement: 'Especes', montant_remis: 42,
    remise: { type: 'pct', valeur: 10 }, items: [{ produit_id: A, quantite: 5 }] }),
  'espèces : montant remis comparé au net (42 < 45)', 'insuffisant')

  // Validations
  const essai = (items, remise = null) => () => ops.ajouterVente(d, st, { mode_paiement: 'CB', items, remise })
  throws(essai([{ produit_id: A, quantite: 1, remise: { type: 'pct', valeur: 150 } }]), 'remise > 100 % refusée', '100 %')
  throws(essai([{ produit_id: A, quantite: 1, remise: { type: 'eur', valeur: 12 } }]), 'remise > montant de la ligne refusée', 'dépasse')
  throws(essai([{ produit_id: A, quantite: 1, remise: { type: 'eur', valeur: -2 } }]), 'remise négative refusée', 'positive')
  throws(essai([{ produit_id: A, quantite: 1, remise: { type: 'x', valeur: 2 } }]), 'type de remise inconnu refusé', 'invalide')
  throws(essai([{ produit_id: A, quantite: 1, type_quantite: 'offert', remise: { type: 'pct', valeur: 10 } }]),
    'remise sur un offert refusée', 'ne s’applique')
  throws(() => ops.ajouterVente(d, st, { items: [{ produit_id: A, quantite: 1, type_quantite: 'offert' }],
    remise: { type: 'pct', valeur: 10 } }), 'remise ticket sans vente refusée', 'sans vente')
  throws(essai([{ produit_id: A, quantite: 2 }], { type: 'eur', valeur: 25 }), 'remise ticket > total refusée', 'dépasse')
  ok(ops.getTickets(d, st).length === 2, 'aucun ticket créé par les paniers refusés')

  // Remise 100 % : ticket à 0 €, carton remisé
  const r3 = ops.ajouterVente(d, st, { date: J, heure: '12:00', mode_paiement: 'CB',
    items: [{ produit_id: A, quantite: 1, remise: { type: 'pct', valeur: 100 } },
            { produit_id: Bp, quantite: 1, unite: 'carton', remise: { type: 'eur', valeur: 20 } }] })
  ok(r3.total === 120 && ops.getTicket(d, st, r3.ticket.id).lignes[1].total === 120, 'carton 140 € − 20 € = 120, ligne à 100 % = 0')

  // Tickets et Z
  const tz = ops.getZ(d, st, J)
  ok(tz.tickets.nb === 3 && tz.tickets.remises === 8 + 4.7 + 5 + 10 + 20,
    `Z : 3 tickets, remises 47.70 (obtenu ${tz.tickets.nb}, ${tz.tickets.remises})`)
  ok(tz.tickets.moyen === round(((42.3 + 15 + 120) / 3)), `Z : ticket moyen 59.10 (obtenu ${tz.tickets.moyen})`)
  ok(zTexte(tz).includes('Tickets : 3 · ticket moyen 59.10 €') && zTexte(tz).includes('Remises accordées : 47.70 €'),
    'texte du Z : tickets, ticket moyen, remises')
  ops.annulerTicket(d, st, r2.ticket.id)
  ok(zTexte(ops.getZ(d, st, J)).includes('Tickets : 2 (+ 1 annulé)'), 'texte du Z : ticket annulé compté à part')
  ok(recuTexte(ops.getTicket(d, st, r2.ticket.id)).includes('*** TICKET ANNULÉ'), 'reçu : mention « annulé »')
  const tz2 = ops.getZ(d, st, J)
  ok(tz2.tickets.nb === 2 && tz2.tickets.nb_annules === 1 && tz2.stats.total_global === 162.3,
    `après annulation du n°2 : 2 tickets, 1 annulé, CA 162.30 (obtenu ${tz2.stats.total_global})`)
  const r4 = ops.ajouterVente(d, st, { date: J, heure: '13:00', mode_paiement: 'CB', items: [{ produit_id: A, quantite: 1 }] })
  ok(r4.ticket.numero === 4, 'numérotation continue après une annulation (n°4)')
  ok(ops.getTickets(d, st, J).length === 4 && ops.getTickets(d, st, '2026-10-15').length === 0, 'tickets filtrés par jour')
  ok(ops.getVentesSansTicket(d, st).length === 0, 'toutes les lignes saisies ont un ticket')

  // Fonction pure partagée avec l'écran de vente
  const c = ops.calculerRemises([
    { type_quantite: 'normal', prix_unitaire: 9.9, quantite: 3, remise: null },
    { type_quantite: 'normal', prix_unitaire: 12.5, quantite: 1, remise: null },
  ], ops.normaliserRemise({ type: 'eur', valeur: '2' }))
  ok(c.sous_total === 42.2 && c.total === 40.2 && Math.abs(c.lignes[0].total + c.lignes[1].total - 40.2) < 1e-9,
    'calculerRemises : 42.20 − 2 € = 40.20, somme des lignes exacte au centime')
  ok(ops.normaliserRemise(null) === null && ops.normaliserRemise('') === null, 'remise absente → null')
  d.close()
}

console.log('— Seuils de stock bas et catégories')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const s1 = ops.createSalon(d, { nom: 'S1' }).id
  const s2 = ops.createSalon(d, { nom: 'S2' }).id
  const rouge = ops.createProduit(d, { nom: 'Rouge', prix: 10, categorie: 'Rouges' }).id
  const blanc = ops.createProduit(d, { nom: 'Blanc', prix: 10, categorie: ' Blancs ' }).id
  const jus = ops.createProduit(d, { nom: 'Jus', prix: 3 }).id
  for (const id of [rouge, blanc, jus]) ops.updateSalonProduit(d, s1, id, { selectionne: 1, stock_initial: 20, stock_restant: 20 })
  const sp = () => Object.fromEntries(ops.getSalonProduits(d, s1).map(p => [p.produit_id, p]))
  ok(sp()[rouge].seuil_alerte === ops.SEUIL_DEFAUT && ops.SEUIL_DEFAUT === 5, 'seuil par défaut : 5')
  ops.updateSalonProduit(d, s1, rouge, { ...sp()[rouge], seuil_alerte: 12 })
  ok(sp()[rouge].seuil_alerte === 12, 'seuil enregistré : 12')
  ok(ops.getSalonProduits(d, s2).length === 3 && ops.getSalonProduits(d, s2).every(p => p.seuil_alerte === 5),
    'seuil propre au salon (S2 garde 5)')
  ops.updateSalonProduit(d, s1, rouge, { ...sp()[rouge], stock_restant: 15 })
  ok(sp()[rouge].seuil_alerte === 12 && sp()[rouge].stock_restant === 15, 'modifier le stock garde le seuil')
  ops.updateSalonProduit(d, s1, rouge, { stock_initial: 20, stock_restant: 15, selectionne: 1 })
  ok(sp()[rouge].seuil_alerte === 12, 'seuil absent de la requête : inchangé')
  ops.updateSalonProduit(d, s1, rouge, { ...sp()[rouge], seuil_alerte: 5 })
  ok(ops.queryAll(d, 'SELECT * FROM seuils_stock').length === 0, 'retour au seuil par défaut : ligne supprimée')
  ops.updateSalonProduit(d, s1, jus, { ...sp()[jus], seuil_alerte: 0 })
  ok(sp()[jus].seuil_alerte === 0, 'seuil 0 accepté (alerte seulement si épuisé)')
  throws(() => ops.updateSalonProduit(d, s1, jus, { ...sp()[jus], seuil_alerte: -1 }), 'seuil négatif refusé', 'seuil')
  throws(() => ops.updateSalonProduit(d, s1, jus, { ...sp()[jus], seuil_alerte: 'abc' }), 'seuil non numérique refusé', 'seuil')
  const fond = ops.queryAll(d, 'PRAGMA table_info(salon_produits)').map(r => r.name).join(',')
  ok(fond === 'id,salon_id,produit_id,selectionne,stock_initial,stock_restant', `table salon_produits du desktop inchangée (${fond})`)

  ok(niveauStock(0, 5) === 'epuise' && niveauStock(-1, 5) === 'epuise' && niveauStock(5, 5) === 'bas' &&
     niveauStock(5.5, 5) === 'ok' && niveauStock(1, 0) === 'ok', 'niveaux : épuisé / bas (≤ seuil) / ok')
  const liste = ops.getSalonProduits(d, s1)
  const cat = categoriesDe(liste)
  ok(JSON.stringify(cat.categories) === '["Blancs","Rouges"]' && cat.sansCategorie, `catégories triées, espaces retirés, « sans » détecté (${cat.categories})`)
  const dispo = p => p.stock_restant
  ok(filtrerProduits(liste, 'Blancs', dispo).map(p => p.nom).join() === 'Blanc', 'filtre catégorie')
  ok(filtrerProduits(liste, SANS_CATEGORIE, dispo).map(p => p.nom).join() === 'Jus', 'filtre sans catégorie')
  ok(filtrerProduits(liste, '', dispo).length === 3, 'sans filtre : tout')
  ok(filtrerProduits(liste, STOCK_BAS, p => (p.nom === 'Blanc' ? 4 : 20)).map(p => p.nom).join() === 'Blanc', 'filtre stock bas (dispo panier déduit)')

  const fiches = [
    { produit_id: 1, nom: 'Rouge', stock_restant: 8, seuil_alerte: 5 },
    { produit_id: 2, nom: 'Blanc', stock_restant: 2, seuil_alerte: 5 },
    { produit_id: 3, nom: 'Rosé', stock_restant: 4, seuil_alerte: 5 },
    { produit_id: 4, nom: 'Jus', stock_restant: 10, seuil_alerte: 5 },
  ]
  const al = alertesFranchies(fiches, { 1: 5, 2: 2, 3: 1, 4: 1 })
  ok(JSON.stringify(al) === JSON.stringify([{ nom: 'Rouge', restant: 3, niveau: 'bas' }, { nom: 'Blanc', restant: 0, niveau: 'epuise' }]),
    `alertes : Rouge passe sous le seuil, Blanc s'épuise ; Rosé déjà bas et Jus au-dessus ignorés (${JSON.stringify(al)})`)
  ok(messageAlertes(al) === 'Stock bas : Rouge (3 restants) · Épuisé : Blanc', `message : ${messageAlertes(al)}`)
  ok(messageAlertes([]) === '', 'aucune alerte : message vide')
  d.close()
}

console.log('— Duplication de salon')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const src = ops.createSalon(d, { nom: 'Salon A', lieu: 'Tours' }).id
  const r = ops.createProduit(d, { nom: 'Rouge', prix: 10 }).id
  const b = ops.createProduit(d, { nom: 'Blanc', prix: 12 }).id
  ops.createProduit(d, { nom: 'Jus', prix: 3 })
  ops.updateSalonProduit(d, src, r, { selectionne: 1, stock_initial: 30, stock_restant: 30, seuil_alerte: 10 })
  ops.updateSalonProduit(d, src, b, { selectionne: 1, stock_initial: 12, stock_restant: 12 })
  ops.ajouterVente(d, src, { mode_paiement: 'CB', items: [{ produit_id: r, quantite: 8 }] })
  ops.setCaisse(d, src, { date: ops.localDate(), montant_initial: 100 })
  const sp = id => Object.fromEntries(ops.getSalonProduits(d, id).map(p => [p.nom, p]))

  const n1 = ops.dupliquerSalon(d, src, { nom: 'Salon B', lieu: 'Angers', stocks: 'restant' }).id
  const b1 = sp(n1)
  ok(ops.getSalons(d).find(x => x.id === n1).lieu === 'Angers', 'nouveau salon créé (nom, lieu saisis)')
  ok(b1.Rouge.selectionne === 1 && b1.Blanc.selectionne === 1 && b1.Jus.selectionne === 0, 'sélection d’articles reprise')
  ok(b1.Rouge.stock_initial === 22 && b1.Rouge.stock_restant === 22 && b1.Blanc.stock_initial === 12,
    `stocks « restant » : Rouge 30 − 8 = 22, Blanc 12 (obtenu ${b1.Rouge.stock_initial}, ${b1.Blanc.stock_initial})`)
  ok(b1.Rouge.seuil_alerte === 10 && b1.Blanc.seuil_alerte === 5, 'seuils d’alerte repris')
  ok(ops.getVentes(d, n1).length === 0 && ops.getCaisse(d, n1).length === 0 && ops.getTickets(d, n1).length === 0,
    'ni ventes, ni caisse, ni tickets copiés')
  ok(sp(src).Rouge.stock_restant === 22 && ops.getVentes(d, src).length === 1, 'salon d’origine inchangé')
  const n2 = ops.dupliquerSalon(d, src, { nom: 'Salon C', stocks: 'initial' }).id
  ok(sp(n2).Rouge.stock_initial === 30 && sp(n2).Rouge.stock_restant === 30, 'stocks « initial » : 30')
  const n3 = ops.dupliquerSalon(d, src, { nom: 'Salon D', stocks: 'zero' }).id
  ok(sp(n3).Rouge.selectionne === 1 && sp(n3).Rouge.stock_initial === 0, 'stocks « zéro » : sélection seule')
  throws(() => ops.dupliquerSalon(d, src, { nom: '', stocks: 'restant' }), 'nom obligatoire', 'obligatoire')
  throws(() => ops.dupliquerSalon(d, src, { nom: 'X', stocks: 'tout' }), 'choix de stock inconnu refusé', 'inconnu')
  throws(() => ops.dupliquerSalon(d, 999, { nom: 'X' }), 'salon d’origine inconnu', 'introuvable')
  ok(ops.getSalons(d).length === 4, 'aucun salon créé par les duplications refusées')
  d.close()
}

console.log('— Article restauré : présent dans les salons créés pendant son archivage')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const p = ops.createProduit(d, { nom: 'Rosé', prix: 8 }).id
  ops.updateProduit(d, p, { nom: 'Rosé', prix: 8, actif: 0 })
  const s = ops.createSalon(d, { nom: 'Nouveau' }).id
  ok(ops.getSalonProduits(d, s).length === 0, 'archivé : absent du salon créé ensuite')
  ops.updateProduit(d, p, { nom: 'Rosé', prix: 8, actif: 1 })
  ok(ops.getSalonProduits(d, s).length === 1, 'restauré : présent dans ce salon (corrigé)')
  d.close()
}

console.log('— Import du catalogue')
{
  ok(normaliserEntete('Prix carton (€)') === 'prix carton' && normaliserEntete(' Catégorie ') === 'categorie', 'titres normalisés')
  const idx = trouverColonnes(['Désignation', 'Famille', 'Tarif', 'Colisage', 'Prix du carton', 'Qté'])
  ok(JSON.stringify(idx) === '{"nom":0,"categorie":1,"prix":2,"carton_taille":3,"carton_prix":4,"stock":5}', `synonymes reconnus (${JSON.stringify(idx)})`)
  throws(() => trouverColonnes(['Article', 'Couleur']), 'colonne Prix absente : erreur claire', 'introuvables')

  const csv = 'Nom;Prix;Catégorie;Carton;Prix carton;Stock\r\n' +
    '"Chinon ""Les Picasses""";12,50;Rouges;6;70;24\r\n' +
    ';;;;;\r\n' +
    'Vouvray sec;9.90 €;Blancs;;;\r\n'
  const t = lireCsv(csv)
  ok(t[1][0] === 'Chinon "Les Picasses"' && t[1][1] === '12,50', 'CSV : guillemets échappés, séparateur « ; »')
  ok(lireCsv('nom,prix\nA,"1,5"\n')[1][1] === '1,5', 'CSV : séparateur « , » détecté, virgule entre guillemets')
  const lc = lignesCatalogue(t)
  ok(lc.length === 2 && lc[0].ligne === 2 && lc[1].ligne === 4 && lc[1].nom === 'Vouvray sec', 'lignes vides ignorées, numéros de ligne du fichier')
  const cp1252 = new Uint8Array([0x43, 0x72, 0xe9, 0x6d, 0x61, 0x6e, 0x74]) // « Crémant » en Windows-1252
  ok(decoderTexte(cp1252) === 'Crémant', 'CSV Windows-1252 (Excel français) décodé')
  ok(decoderTexte(new TextEncoder().encode('﻿Crémant')) === 'Crémant', 'CSV UTF-8 avec BOM décodé')

  const d = new SQL.Database()
  ops.initSchema(d)
  const sa = ops.createSalon(d, { nom: 'Salon' }).id
  const chinon = ops.createProduit(d, { nom: 'Chinon "Les Picasses"', prix: 11, categorie: 'Rouges' }).id
  ops.createProduit(d, { nom: 'Crémant de Loire', prix: 14 })
  const rose = ops.createProduit(d, { nom: 'Rosé', prix: 8 }).id
  ops.updateProduit(d, rose, { nom: 'Rosé', prix: 8, actif: 0 })
  ops.updateSalonProduit(d, sa, chinon, { selectionne: 1, stock_initial: 20, stock_restant: 20 })
  ops.ajouterVente(d, sa, { mode_paiement: 'CB', items: [{ produit_id: chinon, quantite: 5 }] })

  const lignes = [
    ...lc,                                                           // Chinon (prix, carton, stock), Vouvray (nouveau)
    { ligne: 5, nom: 'cremant  de loire', prix: '14', categorie: '' }, // inchangé (nom reconnu)
    { ligne: 6, nom: 'ROSE', prix: '8,50' },                         // archivé → réactivé
    { ligne: 7, nom: 'Sans prix', prix: '' },
    { ligne: 8, nom: 'Vouvray Sec', prix: 10 },                      // doublon dans le fichier
    { ligne: 9, nom: 'Carton bancal', prix: 5, carton_taille: 6 },   // carton sans prix
    { ligne: 10, nom: 'Prix faux', prix: 'douze' },
    { ligne: 11, nom: 'Stock faux', prix: 3, stock: -2 },
  ]
  const apercu = ops.importerCatalogue(d, lignes, { salonId: sa })
  const act = Object.fromEntries(apercu.lignes.map(l => [l.ligne, l]))
  ok(JSON.stringify(apercu.resume) === '{"creer":1,"maj":1,"reactiver":1,"inchange":1,"erreur":5}', `aperçu : ${JSON.stringify(apercu.resume)}`)
  ok(act[2].action === 'maj' && act[2].changements.join() === 'prix,carton,prix du carton,stock', `Chinon : ${act[2].changements}`)
  ok(act[4].action === 'creer' && act[5].action === 'inchange' && act[6].action === 'reactiver', 'nouveau / inchangé / réactivé')
  ok(act[5].nom === 'Crémant de Loire' && act[6].nom === 'Rosé', 'article reconnu : nom du catalogue conservé')
  ok(act[7].erreur === 'Prix manquant.' && act[8].erreur === 'Déjà présent ligne 4.' && act[9].erreur.includes('ensemble') &&
     act[10].erreur.includes('illisible') && act[11].erreur.includes('négatif'), 'erreurs explicites par ligne')
  ok(ops.getProduits(d, true).length === 3 && ops.getProduits(d).length === 2, 'aperçu : rien n’est modifié')

  const res = ops.importerCatalogue(d, lignes, { salonId: sa, appliquer: true })
  ok(res.applique && JSON.stringify(res.resume) === JSON.stringify(apercu.resume), 'import : même résultat que l’aperçu')
  const prods = Object.fromEntries(ops.getProduits(d, true).map(p => [p.nom, p]))
  const pc = prods['Chinon "Les Picasses"']
  ok(pc.prix === 12.5 && pc.carton_taille === 6 && pc.carton_prix === 70 && pc.categorie === 'Rouges', 'Chinon mis à jour')
  ok(prods['Vouvray sec']?.prix === 9.9 && prods['Vouvray sec'].categorie === 'Blancs', 'Vouvray créé (9.90 €, Blancs)')
  ok(prods['Rosé']?.actif === 1 && prods['Rosé'].prix === 8.5, 'Rosé réactivé à 8.50 €')
  ok(prods['Crémant de Loire'].prix === 14, 'Crémant inchangé')
  const spc = ops.getSalonProduits(d, sa).find(p => p.produit_id === chinon)
  ok(spc.stock_initial === 24 && spc.stock_restant === 19,
    `stock : initial 24, restant 15 + 4 = 19, ventes préservées (obtenu ${spc.stock_initial}/${spc.stock_restant})`)
  ok(ops.getSalonProduits(d, sa).some(p => p.nom === 'Vouvray sec' && p.selectionne === 0), 'article créé présent dans le salon (non sélectionné)')
  ok(ops.importerCatalogue(d, lignes.slice(0, 2), { salonId: sa }).resume.inchange === 2, 'réimport du même fichier : tout inchangé')
  ok(ops.importerCatalogue(d, [{ ligne: 2, nom: 'Neuf', prix: 1, stock: 5 }]).lignes[0].changements.length === 0,
    'colonne Stock ignorée sans salon choisi')
  throws(() => ops.importerCatalogue(d, []), 'fichier sans ligne refusé', 'Aucune ligne')

  // Excel : export du catalogue puis relecture (aller-retour)
  const buf = await classeurCatalogue(ops.getProduits(d), new Map([[chinon, 24]]))
  const relu = await lireCatalogue('catalogue.xlsx', new Uint8Array(buf))
  const rc = relu.find(l => l.nom === 'Chinon "Les Picasses"')
  ok(relu.length === 4 && rc.prix === 12.5 && rc.carton_taille === 6 && rc.stock === 24 && rc.categorie === 'Rouges',
    `xlsx : export puis relecture identiques (${relu.length} lignes)`)
  ok(ops.importerCatalogue(d, relu, { salonId: sa }).resume.inchange === 4, 'xlsx : réimport de l’export → aucun changement')
  ok((await lireCatalogue('fichier-sans-extension', new Uint8Array(buf))).length === 4, 'xlsx reconnu à son contenu, sans extension')
  try { await lireCatalogue('vieux.xls', new Uint8Array(4)); ok(false, '.xls refusé') }
  catch (e) { ok(e.message.includes('.xlsx'), '.xls : message pour enregistrer en .xlsx / .csv') }
  d.close()
}

console.log('— Récap paginé (journal)')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const sj = ops.createSalon(d, { nom: 'J' }).id
  const pj = ops.createProduit(d, { nom: 'Vin', prix: 10 }).id
  ops.updateSalonProduit(d, sj, pj, { selectionne: 1, stock_initial: 1000, stock_restant: 1000 })
  // 2 lignes PC (sans ticket) intercalées entre 120 tickets sur 2 jours
  for (let i = 0; i < 120; i++) {
    const date = i < 60 ? '2026-10-13' : '2026-10-14'
    const heure = `${String(8 + Math.floor((i % 60) / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}`
    ops.ajouterVente(d, sj, { date, heure, mode_paiement: 'CB', items: [{ produit_id: pj, quantite: 1 }] })
  }
  for (const [date, heure, sync] of [['2026-10-14', '12:05', 'pc-a'], ['2026-10-13', '07:00', 'pc-b']]) {
    d.run(`INSERT INTO ventes (salon_id, produit_id, type_quantite, quantite, unite, nb_bouteilles, prix_unitaire,
           mode_paiement, total, date, heure, sync_id) VALUES (?, ?, 'normal', 1, 'bouteille', 1, 10, 'CB', 10, ?, ?, ?)`,
      [sj, pj, date, heure, sync])
  }
  const p1 = ops.getJournal(d, sj)
  ok(p1.total === 122 && p1.entrees.length === 50, `page 1 : 50 entrées sur 122 (obtenu ${p1.entrees.length}/${p1.total})`)
  const cle = e => e.ticket ? `${e.ticket.date} ${e.ticket.heure} t${e.ticket.numero}` : `${e.vente.date} ${e.vente.heure} ${e.vente.sync_id}`
  ok(cle(p1.entrees[0]) === '2026-10-14 17:50 t120', `plus récent en premier (${cle(p1.entrees[0])})`)
  const toutes = [...p1.entrees, ...ops.getJournal(d, sj, { offset: 50 }).entrees, ...ops.getJournal(d, sj, { offset: 100 }).entrees]
  ok(toutes.length === 122 && new Set(toutes.map(cle)).size === 122, 'trois pages : 122 entrées, sans doublon ni oubli')
  const ordre = toutes.map(e => (e.ticket ?? e.vente).date + (e.ticket ?? e.vente).heure)
  ok(ordre.every((x, i) => i === 0 || ordre[i - 1] >= x), 'ordre chronologique inverse sur toutes les pages')
  const pc = toutes.filter(e => e.vente)
  ok(pc.length === 2 && pc[0].vente.produit_nom === 'Vin' && cle(toutes.at(-1)) === '2026-10-13 07:00 pc-b',
    'lignes sans ticket intercalées à leur place (nom d’article joint)')
  ok(toutes[0].ticket.lignes.length === 1 && toutes[0].ticket.annule === false, 'tickets complets (lignes, annulé)')
  const j14 = ops.getJournal(d, sj, { date: '2026-10-14', limit: 100 })
  ok(j14.total === 61 && j14.entrees.length === 61 && j14.entrees.every(e => (e.ticket ?? e.vente).date === '2026-10-14'),
    'filtre par jour : 60 tickets + 1 ligne PC')
  ok(ops.getJournal(d, sj, { limit: 9999 }).entrees.length === 122 && ops.getJournal(d, sj, { limit: 0 }).entrees.length === 50,
    'limite bornée (500 max, 50 par défaut)')
  ok(ops.getJournal(d, sj, { offset: 500 }).entrees.length === 0, 'au-delà de la fin : page vide')
  throws(() => ops.getJournal(d, sj, { date: '14/10' }), 'date invalide refusée', 'Date invalide')
  ok(JSON.stringify(ops.getDatesActivite(d, sj)) === '["2026-10-14","2026-10-13"]', 'jours d’activité (tickets + lignes PC)')
  d.close()
}

console.log('— TVA (20 % et 5,5 %) et remise par le prix')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const s = ops.createSalon(d, { nom: 'Salon TVA' }).id
  ok(ops.validerTauxTva('5,5') === 5.5 && ops.validerTauxTva(0.055) === 5.5 && ops.validerTauxTva('20 %') === 20 &&
     ops.validerTauxTva(0.2) === 20, 'taux lus : « 5,5 », 0.055 (Excel %), « 20 % », 0.2')
  throws(() => ops.validerTauxTva(7), 'taux inconnu refusé', 'Taux de TVA inconnu')
  const vin = ops.createProduit(d, { nom: 'Vin', prix: 20 }).id
  const jus = ops.createProduit(d, { nom: 'Jus', prix: 3.5, taux_tva: '5,5' }).id
  const taux = () => Object.fromEntries(ops.getProduits(d).map(p => [p.nom, p.taux_tva]))
  ok(taux().Vin === 20 && taux().Jus === 5.5, 'taux par article : 20 % par défaut, 5,5 % saisi')
  ok(d.exec('SELECT COUNT(*) FROM tva_produits')[0].values[0][0] === 1, 'seul le taux différent du défaut est stocké')
  ops.updateProduit(d, jus, { nom: 'Jus', prix: 3.5 })
  ok(taux().Jus === 5.5, 'modification sans taux : taux inchangé')
  throws(() => ops.updateProduit(d, jus, { nom: 'Jus', prix: 3.5, taux_tva: 10 }), 'modification avec un taux inconnu refusée', 'inconnu')
  for (const id of [vin, jus]) ops.updateSalonProduit(d, s, id, { selectionne: 1, stock_initial: 50, stock_restant: 50 })
  ok(ops.getSalonProduits(d, s).find(p => p.nom === 'Jus').taux_tva === 5.5, 'taux transmis à l’écran de vente')

  // Remise par le prix : la remise est l'écart entre le montant et le prix saisi
  const prix = v => ops.normaliserRemise({ type: 'prix', valeur: v })
  ok(ops.montantRemise(prix('50'), 60) === 10 && ops.montantRemise(prix(60), 60) === 0 && ops.montantRemise(prix(0), 60) === 60,
    'prix 50 sur 60 → remise 10 ; prix identique → 0 ; prix 0 → tout offert')
  throws(() => ops.montantRemise(prix(61), 60), 'prix supérieur au montant refusé', 'Le prix saisi (61.00 €) dépasse le montant de la ligne')
  throws(() => ops.montantRemise(prix(70), 57, 'du ticket'), 'prix du ticket : message « du ticket »', 'dépasse le montant du ticket')
  throws(() => prix(-1), 'prix négatif refusé', 'négatif')

  // Vin 3 × 20 au prix de 50, jus 2 × 3.50, ticket au prix de 55 → remise 2 € répartie
  const r = ops.ajouterVente(d, s, { date: '2026-11-21', heure: '10:00', mode_paiement: 'CB',
    remise: { type: 'prix', valeur: 55 },
    items: [{ produit_id: vin, quantite: 3, remise: { type: 'prix', valeur: 50 } }, { produit_id: jus, quantite: 2 }] })
  const t = ops.getTicket(d, s, r.ticket.id)
  ok(r.total === 55 && t.remise_lignes === 10 && t.remise_ticket === 2 && t.remise_ticket_type === 'prix',
    `ticket au prix de 55 : remises 10 (ligne) + 2 (ticket) (obtenu ${r.total})`)
  ok(t.lignes[0].total === 48.25 && t.lignes[1].total === 6.75, 'remise ticket répartie : 48.25 + 6.75')
  ok(t.lignes[0].taux_tva === 20 && t.lignes[1].taux_tva === 5.5, 'taux figés sur les lignes du ticket')
  const tv = tvaTicket(t)
  ok(tv.taux.length === 2 && tv.taux[0].taux === 20 && tv.taux[0].ht === 40.21 && tv.taux[0].tva === 8.04 &&
     tv.taux[1].ht === 6.4 && tv.taux[1].tva === 0.35 && tv.ht === 46.61 && tv.tva === 8.39 && tv.ttc === 55,
    'TVA du ticket : 20 % 40.21 + 8.04, 5,5 % 6.40 + 0.35')
  const rt = recuTexte(t)
  ok(rt.includes('  Remise (prix 50.00 €) : −10.00 €') && rt.includes('Remise ticket (prix 55.00 €) : −2.00 €'),
    'reçu : remises par le prix')
  ok(rt.includes('dont TVA 20 % : 8.04 € (HT 40.21 €)') && rt.includes('dont TVA 5,5 % : 0.35 € (HT 6.40 €)'), 'reçu : TVA par taux')
  ok(libelleRemise({ type: 'prix', valeur: 25 }) === 'prix 25.00 €' && texteRemise('Remise', { type: 'pct', valeur: 10 }) === 'Remise −10 %',
    'libellés : prix, pourcentage')
  ok(tvaTicket({ lignes: [{ type: 'normal', total: 10 }] }) === null, 'ticket antérieur (sans taux) : pas de TVA affichée')

  // Le taux figé ne bouge pas ; une ligne saisie sur le PC prend le taux actuel
  ops.updateProduit(d, jus, { nom: 'Jus', prix: 3.5, taux_tva: 20 })
  ok(taux().Jus === 20 && d.exec('SELECT COUNT(*) FROM tva_produits')[0].values[0][0] === 0, 'retour à 20 % : ligne retirée')
  d.run(`INSERT INTO ventes (salon_id, produit_id, type_quantite, quantite, unite, nb_bouteilles, prix_unitaire,
         mode_paiement, total, date, heure, sync_id) VALUES (?, ?, 'normal', 2, 'bouteille', 2, 3, 'CB', 6, '2026-11-21', '11:00', 'pc-1')`,
    [s, jus])
  ops.ajouterVente(d, s, { date: '2026-11-21', heure: '12:00', items: [{ produit_id: vin, quantite: 1, type_quantite: 'offert' }] })
  const z = ops.getZ(d, s, '2026-11-21')
  ok(z.stats.tva.taux.map(x => `${x.taux}:${x.ttc}`).join() === '20:54.25,5.5:6.75',
    `Z : 5,5 % figé sur le ticket, ligne PC au taux actuel, offert exclu (${z.stats.tva.taux.map(x => `${x.taux}:${x.ttc}`)})`)
  ok(z.stats.tva.ht === 51.61 && z.stats.tva.tva === 9.39 && z.stats.tva.ttc === z.stats.total_global,
    `Z : HT 51.61, TVA 9.39, TTC = CA (${z.stats.tva.ht}, ${z.stats.tva.tva})`)
  ok(zTexte(z).includes('TVA collectée : 9.39 € (HT 51.61 €)') && zTexte(z).includes('- 5,5 % : TVA 0.35 € · HT 6.40 € · TTC 6.75 €'),
    'texte du Z : TVA collectée par taux')
  ok(ops.getStats(d, s).tva.tva === 9.39 && ops.getTva(d, s, '2026-11-20').taux.length === 0, 'TVA du salon ; jour sans vente : vide')
  const ex = ops.getExportData(d, s).ventes
  ok(ex.map(v => v.taux_tva).join() === '20,5.5,20,20', `export : taux de chaque ligne (${ex.map(v => v.taux_tva)})`)
  const { buildWorkbook } = await import('../src/excel.js')
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await buildWorkbook(ops.getExportData(d, s)))
  const f1 = wb.getWorksheet('Récap ventes')
  ok(f1.getRow(1).values.slice(10).join('|') === 'TVA (%)|HT (€)|TVA (€)' && f1.getRow(2).values.slice(9).join('|') === '48.25|20|40.21|8.04',
    'Excel : colonnes TVA (%), HT, TVA par ligne')
  const resume = []
  f1.eachRow(row => { if (String(row.getCell(8).value).startsWith('TVA')) resume.push(`${row.getCell(8).value}=${row.getCell(12).value}`) })
  ok(resume.join() === 'TVA 20 %=9.04,TVA 5,5 %=0.35', `Excel : TVA collectée par taux (${resume})`)

  // Import / export du catalogue avec la colonne TVA
  ok(trouverColonnes(['Nom', 'Prix', 'TVA (%)']).taux_tva === 2 && trouverColonnes(['Nom', 'Prix', 'Taux de TVA']).taux_tva === 2,
    'colonne « TVA (%) » / « Taux de TVA » reconnue')
  const plan = ops.importerCatalogue(d, [
    { ligne: 2, nom: 'jus', prix: '', taux_tva: '5,5' },
    { ligne: 3, nom: 'Bière', prix: '4', taux_tva: '5.5 %' },
    { ligne: 4, nom: 'Vin', prix: '', taux_tva: '7' },
  ], { appliquer: true })
  ok(plan.lignes[0].action === 'maj' && plan.lignes[0].changements.join() === 'TVA', 'import : changement de TVA détecté')
  ok(plan.lignes[2].action === 'erreur' && plan.lignes[2].erreur.includes('inconnu'), 'import : taux inconnu signalé')
  ok(taux().Jus === 5.5 && taux()['Bière'] === 5.5 && taux().Vin === 20, 'import : taux appliqués')
  const relu = await lireCatalogue('c.xlsx', new Uint8Array(await classeurCatalogue(ops.getProduits(d))))
  ok(relu.find(l => l.nom === 'Bière').taux_tva === 5.5 &&
     ops.importerCatalogue(d, relu).resume.inchange === 3, 'export du catalogue avec la TVA, réimport : rien à changer')
  d.close()
}

console.log('— Prix ronds proposés après une remise')
{
  const txt = a => a.map(v => v.toFixed(2)).join()
  ok(txt(prixArrondis(15.27)) === '15.20,15.00', '15.27 → 15.20 ou 15.00')
  ok(txt(prixArrondis(18.81)) === '18.80,18.00', '18.81 → 18.80 ou 18.00')
  ok(txt(prixArrondis(15.2)) === '15.00' && prixArrondis(15).length === 0, 'déjà rond : rien de plus haut proposé')
  ok(txt(prixArrondis(0.57)) === '0.50' && prixArrondis(0.05).length === 0 && prixArrondis(0).length === 0,
    'jamais 0 € ni de prix négatif')
  ok(txt(prixArrondis(29.7 * 0.95)) === '28.20,28.00', 'flottants : 28.215 arrondi au centime avant (28.20)')
  // Le prix choisi devient une remise « prix » : la remise suit au centime
  ok(ops.montantRemise(ops.normaliserRemise({ type: 'prix', valeur: '15.20' }), 16.07) === 0.87, '16.07 au prix de 15.20 : remise 0.87')
}

console.log('— Version affichée')
{
  const v = libelleVersion({ date: '2026-11-27T07:08:00Z', commit: '7e89ba5' })
  ok(/^27 novembre 2026 à \d\d:08 · 7e89ba5$/.test(v), `date en toutes lettres, heure locale, commit (${v})`)
  ok(libelleVersion(null) === 'inconnue' && libelleVersion({ date: 'x' }) === 'inconnue', 'version absente ou illisible : « inconnue »')
  ok(!libelleVersion({ date: '2026-11-27T12:00:00Z' }).includes('·'), 'sans commit : pas de séparateur')
}

console.log('— Rappel d’export de la base')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const s1 = ops.createSalon(d, { nom: 'S1' }).id
  const s2 = ops.createSalon(d, { nom: 'S2' }).id
  const p = ops.createProduit(d, { nom: 'Vin', prix: 10 }).id
  const vente = (salon, date, creee) => d.run(`INSERT INTO ventes (salon_id, produit_id, quantite, nb_bouteilles, total, date, heure, created_at)
    VALUES (?, ?, 1, 1, 10, ?, '10:00', ?)`, [salon, p, date, creee])
  vente(s1, '2026-11-27', '2026-11-27 09:00:00')
  vente(s1, '2026-11-28', '2026-11-28 09:00:00')
  vente(s2, '2026-11-29', '2026-11-29 09:00:00')
  const e = (depuis, salon = null) => JSON.stringify(ops.getVentesNonExportees(d, depuis, salon))
  ok(e(null) === '{"nb":3,"premiere":"2026-11-27","derniere":"2026-11-29"}', 'jamais exporté : toutes les ventes')
  ok(e('2026-11-27 18:00:00') === '{"nb":2,"premiere":"2026-11-28","derniere":"2026-11-29"}', 'depuis un export : les suivantes seulement')
  ok(e('2026-11-27 18:00:00', s1) === '{"nb":1,"premiere":"2026-11-28","derniere":"2026-11-28"}', 'filtré par salon')
  ok(e('2026-11-30 00:00:00').startsWith('{"nb":0'), 'tout exporté : 0')
  // Vente dans la même seconde que l'export : comptée à exporter (au doute, on rappelle)
  ok(e('2026-11-29 09:00:00').startsWith('{"nb":1'), 'vente de la seconde même de l’export : encore à exporter')
  ok(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(horodatageUtc()) && horodatageUtc(new Date('2026-11-29T17:02:03Z')) === '2026-11-29 17:02:03',
    'horodatage UTC au format de created_at')
  d.close()

  const J = '2026-11-29'
  ok(rappelJourPasse({ nb: 2, premiere: '2026-11-28', derniere: '2026-11-28' }, J).texte ===
    'Les ventes du 28/11 ne sont enregistrées que sur ce téléphone.', 'ouverture : ventes d’hier')
  ok(rappelJourPasse({ nb: 5, premiere: '2026-11-26', derniere: J }, J).texte.includes('depuis le 26/11'), 'ouverture : plusieurs jours')
  ok(rappelJourPasse({ nb: 3, premiere: J, derniere: J }, J) === null, 'ventes du jour seulement : pas de rappel à l’ouverture')
  ok(rappelJourPasse({ nb: 2, premiere: '2026-11-28', derniere: '2026-11-28' }, J, J) === null &&
     rappelJourPasse({ nb: 2, premiere: '2026-11-28', derniere: '2026-11-28' }, J, '2026-11-28') !== null,
    '« Plus tard » vaut pour la journée')
  ok(rappelJourPasse({ nb: 0, premiere: null, derniere: null }, J) === null, 'rien à exporter : pas de rappel')
  const fin = (nb, date_fin) => rappelFinDeJournee({ nb, premiere: J, derniere: J }, { date_fin }, J)
  ok(fin(1, J).fin && fin(1, J).texte === 'Dernier jour du salon : exportez la base avant de partir (1 ligne de vente pas encore exportée).',
    'fin de journée : dernier jour du salon')
  ok(fin(3, '2026-11-28').texte.startsWith('Salon terminé') && fin(3, '2026-11-28').texte.includes('3 lignes de vente pas encore exportées'),
    'salon terminé, pluriel')
  ok(!fin(2, '').fin && fin(2, '').texte === '2 lignes de vente pas encore exportées : pensez à exporter la base en fin de journée.',
    'salon sans date de fin : rappel discret')
  ok(fin(0, J) === null, 'tout exporté : pas de rappel')
  ok(/^Dernier export : le \d\d\/\d\d à \d\d:\d\d$/.test(texteDernierExport('2026-11-29 17:02:03')) &&
     texteDernierExport(null) === 'Aucun export depuis ce téléphone', 'texte du dernier export')
}

console.log('— Son et vibration à la validation')
{
  const t = x => JSON.stringify(lirePreferencesRetour(x))
  ok(t(null) === '{"son":true,"vibration":true}', 'par défaut : son et vibration activés')
  ok(t('{"son":false}') === '{"son":false,"vibration":true}', 'son coupé, vibration gardée')
  ok(t('{"son":true,"vibration":false}') === '{"son":true,"vibration":false}', 'vibration coupée')
  ok(t('pas du json') === '{"son":true,"vibration":true}' && t('42') === '{"son":true,"vibration":true}', 'réglage illisible : par défaut')
  ok(SON_SUCCES[1][0] > SON_SUCCES[0][0] && SON_REFUS[1][0] < SON_REFUS[0][0], 'succès : notes qui montent · refus : notes qui descendent')
}

console.log('— Export Excel : onglet Tickets')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const s = ops.createSalon(d, { nom: 'Salon' }).id
  const vin = ops.createProduit(d, { nom: 'Vin', prix: 20, carton_taille: 6, carton_prix: 110 }).id
  const jus = ops.createProduit(d, { nom: 'Jus', prix: 3.5, taux_tva: 5.5 }).id
  for (const id of [vin, jus]) ops.updateSalonProduit(d, s, id, { selectionne: 1, stock_initial: 100, stock_restant: 100 })
  const J = '2026-11-29'
  // n°1 : vin ×3 au prix de 50, jus ×2, ticket au prix de 55, espèces 60
  ops.ajouterVente(d, s, { date: J, heure: '10:00', mode_paiement: 'Especes', montant_remis: 60, remise: { type: 'prix', valeur: 55 },
    items: [{ produit_id: vin, quantite: 3, remise: { type: 'prix', valeur: 50 } }, { produit_id: jus, quantite: 2 }] })
  // n°2 : 1 carton, mixte 100 espèces + 10 CB
  ops.ajouterVente(d, s, { date: J, heure: '11:00', mode_paiement: 'Mixte', montant_especes: 100, montant_cb: 10,
    items: [{ produit_id: vin, quantite: 1, unite: 'carton' }] })
  // n°3 : dégustation seule ; n°4 : annulé
  ops.ajouterVente(d, s, { date: J, heure: '12:00', items: [{ produit_id: vin, quantite: 0.5, type_quantite: 'degustation' }] })
  const r4 = ops.ajouterVente(d, s, { date: J, heure: '13:00', mode_paiement: 'CB', items: [{ produit_id: jus, quantite: 1 }] })
  ops.annulerTicket(d, s, r4.ticket.id)
  // n°5 : ticket d'avant la TVA (lignes sans taux figé)
  const r5 = ops.ajouterVente(d, s, { date: J, heure: '14:00', mode_paiement: 'CB', items: [{ produit_id: vin, quantite: 1 }] })
  const ancien = JSON.parse(d.exec('SELECT lignes FROM tickets WHERE id = ?', [r5.ticket.id])[0].values[0][0]).map(({ taux_tva, ...l }) => l)
  d.run('UPDATE tickets SET lignes = ? WHERE id = ?', [JSON.stringify(ancien), r5.ticket.id])

  const tickets = ops.getExportData(d, s).tickets
  ok(tickets.map(t => t.numero).join() === '1,2,3,4,5', 'export : tickets du plus ancien au plus récent, annulés compris')
  const taux = tauxDesTickets(tickets)
  ok(taux.join() === '20,5.5', 'colonnes TVA : 20 % puis 5,5 %')
  const h = enTetesTickets(taux)
  ok(h.includes('TVA 20 % (€)') && h.includes('TVA 5,5 % (€)') && h[3] === 'Articles' && h.at(-1) === 'Statut', 'en-têtes')
  const col = nom => h.indexOf(nom)
  const l1 = ligneTicket(tickets[0], taux)
  ok(l1[col('Articles')] === 'Vin ×3 ; Jus ×2', 'articles résumés')
  ok(l1[col('Montant brut (€)')] === 67 && l1[col('Remises articles (€)')] === 10 && l1[col('Remise ticket (€)')] === 2 &&
     l1[col('Total TTC (€)')] === 55 && l1[col('Détail remise ticket')] === 'prix 55.00 €', 'n°1 : brut 67, remises 10 + 2, total 55')
  ok(l1[col('TVA 20 % (€)')] === 8.04 && l1[col('TVA 5,5 % (€)')] === 0.35 && l1[col('TVA totale (€)')] === 8.39 && l1[col('Total HT (€)')] === 46.61,
    'n°1 : TVA par taux (8.04 + 0.35) et HT 46.61')
  ok(l1[col('Paiement')] === 'Espèces' && l1[col('Espèces (€)')] === 55 && l1[col('Remis (€)')] === 60 && l1[col('Rendu (€)')] === 5,
    'n°1 : espèces, remis 60, rendu 5')
  const l2 = ligneTicket(tickets[1], taux)
  ok(l2[col('Articles')] === 'Vin 1 carton de 6' && l2[col('Paiement')] === 'Mixte' && l2[col('Espèces (€)')] === 100 && l2[col('CB (€)')] === 10 &&
     l2[col('TVA 5,5 % (€)')] === 0 && l2[col('Remis (€)')] === '', 'n°2 : carton, mixte 100 + 10, pas de 5,5 %')
  const l3 = ligneTicket(tickets[2], taux)
  ok(l3[col('Articles')] === 'Vin (dégustation ×0.5)' && l3[col('Paiement')] === 'Sans paiement' && l3[col('TVA totale (€)')] === 0,
    'n°3 : dégustation seule, sans paiement ni TVA')
  ok(ligneTicket(tickets[3], taux)[col('Statut')].startsWith('Annulé le '), 'n°4 : annulé')
  const l5 = ligneTicket(tickets[4], taux)
  ok(l5[col('Total TTC (€)')] === 20 && l5[col('TVA totale (€)')] === '' && l5[col('Total HT (€)')] === '', 'n°5 (avant la TVA) : cases TVA vides')
  const tot = totauxTickets(tickets, taux)
  ok(tot[col('Articles')] === 'TOTAL (4 tickets, hors annulés)' && tot[col('Total TTC (€)')] === 185 &&
     tot[col('Espèces (€)')] === 155 && tot[col('CB (€)')] === 30, 'totaux hors annulés : 55 + 110 + 0 + 20 = 185')
  ok(tot[col('TVA 20 % (€)')] === Math.round((8.04 + 18.33) * 100) / 100 && tot[col('TVA 5,5 % (€)')] === 0.35, `totaux TVA : 20 % ${tot[col('TVA 20 % (€)')]}, 5,5 % 0.35`)
  ok(resumeArticles({ lignes: [{ type: 'offert', nom: 'Jus', quantite: 2 }] }) === 'Jus (offert ×2)', 'offert résumé')

  // Classeur complet : 4 onglets, Tickets en dernier, annulé grisé
  const { buildWorkbook } = await import('../src/excel.js')
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await buildWorkbook(ops.getExportData(d, s)))
  ok(wb.worksheets.map(w => w.name).join() === 'Récap ventes,Stocks,Fond de caisse,Tickets', 'classeur : 3 onglets du desktop puis Tickets')
  const ft = wb.getWorksheet('Tickets')
  ok(ft.getRow(1).getCell(1).value === 'N°' && ft.getRow(2).getCell(col('Total TTC (€)') + 1).value === 55 &&
     ft.getRow(2).getCell(col('Total TTC (€)') + 1).numFmt === '#,##0.00 €', 'onglet Tickets : valeurs et format monétaire')
  ok(ft.getRow(5).font?.italic === true && ft.getRow(8).getCell(col('Total TTC (€)') + 1).value === 185 && ft.getRow(8).font?.bold,
    'onglet Tickets : annulé en italique, ligne de total en gras')
  const vide = new ExcelJS.Workbook()
  await vide.xlsx.load(await buildWorkbook({ ...ops.getExportData(d, s), tickets: [] }))
  ok(vide.getWorksheet('Tickets').rowCount === 1, 'aucun ticket : onglet avec les en-têtes seulement')
  d.close()
}

console.log('— Tableau de bord')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const s = ops.createSalon(d, { nom: 'Salon' }).id
  const vin = ops.createProduit(d, { nom: 'Vin', prix: 20 }).id
  const jus = ops.createProduit(d, { nom: 'Jus', prix: 3.5 }).id
  for (const id of [vin, jus]) ops.updateSalonProduit(d, s, id, { selectionne: 1, stock_initial: 100, stock_restant: 100 })
  const D1 = '2026-11-28', D2 = '2026-11-29'
  const v = (date, heure, items, extra = {}) => ops.ajouterVente(d, s, { date, heure, mode_paiement: 'CB', items, ...extra })
  v(D1, '10:15', [{ produit_id: vin, quantite: 2 }, { produit_id: jus, quantite: 1 }])
  v(D1, '15:05', [{ produit_id: vin, quantite: 1, remise: { type: 'pct', valeur: 10 } }])
  v(D1, '15:40', [{ produit_id: jus, quantite: 4 }])
  ops.ajouterVente(d, s, { date: D1, heure: '16:30', items: [{ produit_id: vin, quantite: 0.5, type_quantite: 'degustation' }, { produit_id: jus, quantite: 1, type_quantite: 'offert' }] })
  const annule = v(D1, '16:00', [{ produit_id: vin, quantite: 3 }])
  ops.annulerTicket(d, s, annule.ticket.id)
  v(D2, '11:20', [{ produit_id: vin, quantite: 1 }])
  d.run(`INSERT INTO ventes (salon_id, produit_id, type_quantite, quantite, unite, nb_bouteilles, prix_unitaire, mode_paiement, total, date, heure, sync_id)
         VALUES (?, ?, 'normal', 2, 'bouteille', 2, 3.5, 'CB', 7, ?, '12:00', 'pc-1')`, [s, jus, D2])

  const b = ops.getTableauDeBord(d, s)
  ok(b.kpi.ca === 102.5 && b.kpi.nb_tickets === 4 && b.kpi.ticket_moyen === 23.88, `chiffres clés : CA 102.50, 4 tickets, ticket moyen 23.88 (${JSON.stringify(b.kpi)})`)
  ok(b.kpi.unites_par_ticket === 2.3 && b.kpi.remises === 2 && b.kpi.taux_remise === 2.1, 'articles par ticket 2,3 ; remises 2.00 (2,1 % du brut)')
  ok(b.articles.map(a => `${a.nom}:${a.unites}:${a.ca}:${a.part}`).join() === 'Vin:4:78:76.1,Jus:7:24.5:23.9',
    `meilleures ventes par CA, annulé exclu, ligne PC comprise (${b.articles.map(a => `${a.nom}:${a.unites}:${a.ca}:${a.part}`)})`)
  ok(classerArticles(b.articles, 'unites').map(a => a.nom).join() === 'Jus,Vin', 'classées par quantité : Jus (7) avant Vin (4)')
  ok(b.heures.map(h => `${h.heure}:${h.ca}:${h.tickets}`).join() === '10:43.5:1,11:20:1,12:7:0,13:0:0,14:0:0,15:32:2',
    `heures continues de 10h à 15h, creux compris (${b.heures.map(h => `${h.heure}:${h.ca}:${h.tickets}`)})`)
  ok(heureForte(b.heures).heure === 10 && plageHeure(10) === '10h–11h', 'heure la plus forte : 10h–11h (43.50 contre 32.00 à 15h)')
  ok(heureForte([{ heure: 9, ca: 5 }, { heure: 10, ca: 5 }]).heure === 9, 'égalité : la plus tôt')
  ok(b.jours.map(j => `${j.date}:${j.ca}:${j.tickets}`).join() === `${D1}:75.5:3,${D2}:27:1`, 'par jour : CA et tickets')
  ok(b.gratuits.degustations === 0.5 && b.gratuits.valeur_degustations === 10 && b.gratuits.offerts === 1 &&
     b.gratuits.valeur_offerts === 3.5 && b.gratuits.valeur === 13.5 && b.gratuits.part_ca === 13.2,
    'dégustations 0,5 (10.00) et offert 1 (3.50) : 13.50, soit 13,2 % du CA')
  ok(b.gratuits.articles.map(a => `${a.nom}:${a.valeur}`).join() === 'Vin:10,Jus:3.5', 'dégustations et offerts par article')

  const b2 = ops.getTableauDeBord(d, s, D2)
  ok(b2.kpi.ca === 27 && b2.kpi.nb_tickets === 1 && b2.kpi.ticket_moyen === 20 && b2.jours.length === 0 &&
     b2.heures.map(h => h.heure).join() === '11,12' && b2.gratuits.valeur === 0, 'une journée : CA 27, 1 ticket, 11h–12h, pas de « par jour »')
  const vide = ops.getTableauDeBord(d, ops.createSalon(d, { nom: 'Vide' }).id)
  ok(vide.kpi.ca === 0 && vide.kpi.ticket_moyen === null && vide.heures.length === 0 && heureForte(vide.heures) === null &&
     vide.gratuits.part_ca === null, 'salon sans vente : rien à afficher')
  throws(() => ops.getTableauDeBord(d, s, '28/11'), 'date invalide refusée', 'Date invalide')
  ok(pourcent(13.2) === '13,2 %', 'pourcentage à la française')
  d.close()
}

// ── Jours avec espèces sans fond de caisse ───────────────────────────────────
{
  const d = new SQL.Database()
  ops.initSchema(d)
  const s = ops.createSalon(d, { nom: 'Sans fond' }).id
  const p = ops.createProduit(d, { nom: 'Vin', prix: 10 }).id
  ops.updateSalonProduit(d, s, p, { selectionne: 1, stock_initial: 50, stock_restant: 50 })
  const v = (date, paiement) => ops.ajouterVente(d, s, { date, heure: '10:00', items: [{ produit_id: p, quantite: 1 }], ...paiement })
  v('2026-12-01', { mode_paiement: 'Especes' })
  v('2026-12-02', { mode_paiement: 'Mixte', montant_especes: 4, montant_cb: 6 })
  v('2026-12-03', { mode_paiement: 'CB' })
  const texte = () => ops.getJoursSansFond(d, s).map(j => `${j.date}:${j.especes}`).join()
  ok(texte() === '2026-12-01:10,2026-12-02:4', `espèces et part espèces du mixte, pas la CB (${texte()})`)
  ops.setCaisse(d, s, { date: '2026-12-01', montant_initial: 0 })
  ok(texte() === '2026-12-02:4', 'fond saisi, même à 0 : jour retiré')
  ok(libelleSauvegarde('viticole-2026-12-01-09-05-00') === '01/12/2026 à 09:05' && libelleSauvegarde('x') === 'x', 'date d’une sauvegarde')
  d.close()
}

console.log('— Comparaison des salons')
{
  const d = new SQL.Database()
  ops.initSchema(d)
  ok(ops.comparerSalons(d).length === 0, 'aucun salon : liste vide')
  const p = ops.createProduit(d, { nom: 'Rouge', prix: 10 }).id
  const q = ops.createProduit(d, { nom: 'Bulles', prix: 15 }).id
  const salon = nom => {
    const id = ops.createSalon(d, { nom }).id
    for (const x of [p, q]) ops.updateSalonProduit(d, id, x, { selectionne: 1, stock_initial: 100, stock_restant: 100 })
    return id
  }
  const a = salon('A'), b = salon('B'), pc = salon('PC'), vide = salon('Vide')
  const v = (s, date, produit_id, quantite, x = {}) =>
    ops.ajouterVente(d, s, { date, heure: '10:00', mode_paiement: 'CB', items: [{ produit_id, quantite, ...x }] })
  v(a, '2026-10-03', p, 6); v(a, '2026-10-04', q, 2); v(a, '2026-10-04', p, 1, { remise: { type: 'eur', valeur: 1 } })
  v(b, '2026-10-10', q, 5)
  v(b, '2026-10-11', p, 2, { type_quantite: 'offert' })
  const annule = v(b, '2026-10-12', p, 9).ticket.id
  ops.annulerTicket(d, b, annule)
  d.run(`INSERT INTO ventes (salon_id, produit_id, type_quantite, quantite, unite, nb_bouteilles, prix_unitaire, mode_paiement, total, date, heure)
         VALUES (?, ?, 'normal', 1, 'bouteille', 1, 10, 'CB', 10, '2026-09-01', '10:00')`, [pc, p])
  v(vide, '2026-10-20', p, 1, { type_quantite: 'offert' })

  const r = ops.comparerSalons(d)
  ok(r.map(x => x.nom).join() === 'A,B,PC', 'classés par CA, sans le salon qui n’a que des offerts')
  const [A, B, P] = r
  ok(A.ca === 99 && A.nb_jours === 2 && A.ca_jour === 49.5 && A.nb_tickets === 3 && A.ticket_moyen === 33, 'A : 60 + 30 + 9 (remise déduite), 2 jours, 3 tickets')
  ok(A.meilleur_article === 'Rouge' && A.unites === 9 && A.premier_jour === '2026-10-03' && A.dernier_jour === '2026-10-04', 'A : meilleur article, unités, dates')
  ok(B.ca === 75 && B.nb_jours === 1 && B.nb_tickets === 1 && B.valeur_gratuits === 20, 'B : ticket annulé exclu, jour d’offerts non compté, offerts valorisés')
  ok(P.ca === 10 && P.ticket_moyen === null && P.nb_tickets === 0, 'ventes du PC sans ticket : pas de ticket moyen')
  ok(r.every(x => x.ca === ops.getTableauDeBord(d, x.id).kpi.ca && x.ticket_moyen === ops.getTableauDeBord(d, x.id).kpi.ticket_moyen), 'mêmes chiffres que le tableau de bord')
  ok(classerSalons(r, 'ca_jour').map(x => x.nom).join() === 'B,A,PC' && classerSalons(r, 'ticket_moyen').map(x => x.nom).join() === 'B,A,PC', 'classement par jour et par ticket moyen')
  ops.updateSalon(d, a, { nom: 'A', actif: 0 })
  ok(ops.comparerSalons(d).map(x => x.nom).join() === 'B,PC', 'salon supprimé retiré')
  d.close()
}

console.log(`\n${passed} réussis, ${failed} échoués`)
process.exit(failed > 0 ? 1 : 0)
