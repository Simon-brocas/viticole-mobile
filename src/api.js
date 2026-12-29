/**
 * Même interface que src/api.js de la version desktop, mais 100 % locale :
 * chaque appel exécute la logique métier (src/db/operations.js) sur la base
 * SQLite embarquée, puis persiste dans IndexedDB. Aucun réseau.
 */
import * as ops from './db/operations'
import {
  getDb, ecrire, exportBytes, importBytes,
  listBackups, restoreBackup, storageInfo,
  photoBytes, savePhoto, dropPhoto,
} from './db/database'
import { verifyPassword, hashPassword } from './db/auth'
import { horodatageUtc } from './utils/sauvegarde'

const SESSION_HOURS = 48

// Dernier export de la base depuis ce téléphone, et rappel reporté (stockage local)
const CLE_EXPORT = 'dernierExport'
const CLE_REPORT = 'rappelExport:reporte'
function lireLocal(cle) {
  try { return localStorage.getItem(cle) } catch { return null }
}
function ecrireLocal(cle, valeur) {
  try { localStorage.setItem(cle, valeur) } catch { /* stockage indisponible : pas de rappel */ }
}

/** Exécute une opération de lecture. */
function read(fn) {
  return Promise.resolve().then(() => fn(getDb()))
}

/** Exécute une opération d'écriture puis persiste la base (tout ou rien). */
const write = ecrire

/** Base remplacée : paniers et filtres en cours visaient les articles de l'ancienne. */
function oublierSaisies() {
  try {
    for (const cle of Object.keys(localStorage)) {
      if (/^(panier|filtre):/.test(cle)) localStorage.removeItem(cle)
    }
  } catch { /* stockage indisponible : rien à oublier */ }
}

// ── Photos : cache d'URLs blob (les <img> ont besoin d'une URL synchrone) ────

const photoUrlCache = new Map() // 'kind/id' → { version, url }

function invalidatePhoto(kind, id) {
  const key = `${kind}/${id}`
  const cached = photoUrlCache.get(key)
  if (cached) {
    URL.revokeObjectURL(cached.url)
    photoUrlCache.delete(key)
  }
}

export const api = {
  // ── Auth ────────────────────────────────────────────────────────────────────
  login: async password => {
    await ops.login(getDb(), verifyPassword, password)
    const exp = Date.now() + SESSION_HOURS * 3600 * 1000
    return { token: `local.${exp}.${crypto.randomUUID()}` }
  },
  authStatus: () => ops.authStatus(getDb(), verifyPassword),
  changePassword: (current, neu) =>
    write(db => ops.changePassword(db, { verifyPassword, hashPassword }, current, neu)),

  // ── Salons ──────────────────────────────────────────────────────────────────
  getSalons: () => read(db => ops.getSalons(db)),
  comparerSalons: () => read(db => ops.comparerSalons(db)),
  createSalon: d => write(db => ops.createSalon(db, d)),
  updateSalon: (id, d) => write(db => ops.updateSalon(db, id, d)),
  // stocks : 'restant' | 'initial' | 'zero'
  dupliquerSalon: (id, d) => write(db => ops.dupliquerSalon(db, id, d)),

  // ── Produits ────────────────────────────────────────────────────────────────
  getProduits: (all = false) => read(db => ops.getProduits(db, all)),
  createProduit: d => write(db => ops.createProduit(db, d)),
  updateProduit: (id, d) => write(db => ops.updateProduit(db, id, d)),

  // ── Catalogue : import / export (.xlsx, .csv), module chargé à la demande ──
  lireCatalogue: async file => {
    const { lireCatalogue } = await import('./catalogue-fichier')
    return lireCatalogue(file.name, new Uint8Array(await file.arrayBuffer()))
  },
  // Aperçu sans rien modifier, puis import réel avec les mêmes lignes
  analyserCatalogue: (lignes, sid = null) => read(db => ops.importerCatalogue(db, lignes, { salonId: sid })),
  importerCatalogue: (lignes, sid = null) =>
    write(db => ops.importerCatalogue(db, lignes, { salonId: sid, appliquer: true })),
  exportCatalogue: async (sid = null) => {
    const db = getDb()
    const stocks = new Map(sid === null ? [] : ops.getSalonProduits(db, sid)
      .filter(sp => sp.selectionne).map(sp => [sp.produit_id, sp.stock_initial]))
    const { classeurCatalogue } = await import('./catalogue-fichier')
    const buffer = await classeurCatalogue(ops.getProduits(db), stocks)
    await shareOrDownload(
      new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `catalogue_${ops.localDate()}.xlsx`
    )
  },

  getSalonProduits: sid => read(db => ops.getSalonProduits(db, sid)),
  updateSalonProduit: (sid, pid, d) => write(db => ops.updateSalonProduit(db, sid, pid, d)),

  // ── Ventes / stats / caisse ─────────────────────────────────────────────────
  getVentes: sid => read(db => ops.getVentes(db, sid)),
  validerPanier: (sid, panier) => write(db => ops.ajouterVente(db, sid, panier)),
  supprimerVente: (sid, vid) => write(db => ops.supprimerVente(db, sid, vid)),
  getTickets: (sid, date = null) => read(db => ops.getTickets(db, sid, date)),
  getTicket: (sid, tid) => read(db => ops.getTicket(db, sid, tid)),
  getVentesSansTicket: sid => read(db => ops.getVentesSansTicket(db, sid)),
  // Historique paginé du Récap : { date, limit, offset } → { entrees, total }
  getJournal: (sid, opts = {}) => read(db => ops.getJournal(db, sid, opts)),
  getDatesActivite: sid => read(db => ops.getDatesActivite(db, sid)),
  annulerTicket: (sid, tid) => write(db => ops.annulerTicket(db, sid, tid)),

  // date (AAAA-MM-JJ) facultative : statistiques d'une seule journée
  getStats: (sid, date = null) => read(db => ops.getStats(db, sid, date)),
  getZ: (sid, date) => read(db => ops.getZ(db, sid, date)),
  getTableauDeBord: (sid, date = null) => read(db => ops.getTableauDeBord(db, sid, date)),

  getJoursSansFond: sid => read(db => ops.getJoursSansFond(db, sid)),
  getCaisse: sid => read(db => ops.getCaisse(db, sid)),
  setCaisse: (sid, d) => write(db => ops.setCaisse(db, sid, d)),
  setComptage: (sid, d) => write(db => ops.setComptage(db, sid, d)),
  deleteComptage: (sid, date) => write(db => ops.deleteComptage(db, sid, date)),

  // ── Photos ──────────────────────────────────────────────────────────────────
  // kind : 'salons' ou 'produits' — retourne une URL blob: (cache par version)
  photoUrl: (kind, id, version) => {
    const key = `${kind}/${id}`
    const v = version ?? null
    const cached = photoUrlCache.get(key)
    if (cached && cached.version === v) return cached.url
    const bytes = photoBytes(kind, id)
    if (!bytes) return ''
    if (cached) URL.revokeObjectURL(cached.url)
    const url = URL.createObjectURL(
      new Blob([bytes], { type: ops.imageMime(bytes) || 'application/octet-stream' })
    )
    photoUrlCache.set(key, { version: v, url })
    return url
  },

  // Image rangée hors base (store photos), la base ne garde qu'un marqueur
  uploadPhoto: async (kind, id, blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    ops.checkPhoto(kind, bytes)
    await savePhoto(kind, id, bytes)
    const result = await write(db => ops.setPhotoExterne(db, kind, id))
    invalidatePhoto(kind, id)
    return result
  },

  deletePhoto: async (kind, id) => {
    const result = await write(db => ops.deletePhoto(db, kind, id))
    await dropPhoto(kind, id)
    invalidatePhoto(kind, id)
    return result
  },

  // ── Export Excel (généré côté client, module chargé à la demande) ──────────
  exportExcel: async sid => {
    const data = ops.getExportData(getDb(), sid)
    const { buildWorkbook } = await import('./excel')
    const buffer = await buildWorkbook(data)
    const nom = data.salon.nom.replace(/ /g, '_').replace(/\//g, '-')
    await shareOrDownload(
      new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `export_${nom}.xlsx`
    )
  },

  // ── Données (spécifique mobile) : échange du fichier .db avec le PC ────────
  /** Exporte la base ; false si la feuille de partage a été annulée (rien d'exporté). */
  exportDbFile: async () => {
    const d = new Date()
    const pad = n => String(n).padStart(2, '0')
    const name = `zeste-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.db`
    const ok = await shareOrDownload(new Blob([exportBytes()], { type: 'application/octet-stream' }), name)
    // Horodatage pris avant l'export : une vente faite pendant le partage reste à exporter
    if (ok) ecrireLocal(CLE_EXPORT, horodatageUtc(d))
    return ok
  },

  /**
   * Ventes pas encore exportées (tout le téléphone et le salon), date de fin du
   * salon et rappel reporté, pour les rappels d'export.
   */
  etatSauvegarde: (sid = null) => read(db => {
    const dernierExport = lireLocal(CLE_EXPORT)
    return {
      dernierExport,
      reporteAu: lireLocal(CLE_REPORT),
      global: ops.getVentesNonExportees(db, dernierExport),
      salon: sid === null ? null : ops.getVentesNonExportees(db, dernierExport, sid),
      date_fin: sid === null ? null : ops.queryOne(db, 'SELECT date_fin FROM salons WHERE id = ?', [sid])?.date_fin ?? null,
    }
  }),
  /** « Plus tard » : plus de rappel à l'ouverture jusqu'à demain. */
  reporterRappelExport: () => ecrireLocal(CLE_REPORT, ops.localDate()),

  importDbFile: async file => {
    const bytes = new Uint8Array(await file.arrayBuffer())
    await importBytes(bytes)
    // Les données viennent d'un fichier : une copie existe déjà hors du téléphone
    ecrireLocal(CLE_EXPORT, horodatageUtc())
    oublierSaisies()
    photoUrlCache.forEach(({ url }) => URL.revokeObjectURL(url))
    photoUrlCache.clear()
  },

  listBackups,
  restoreBackup: async key => {
    await restoreBackup(key)
    oublierSaisies()
    photoUrlCache.forEach(({ url }) => URL.revokeObjectURL(url))
    photoUrlCache.clear()
  },
  storageInfo,
}

/**
 * Sur mobile, la feuille de partage (Web Share API) est le moyen naturel
 * d'envoyer un fichier (WhatsApp, Drive, mail…) ; sinon téléchargement classique.
 */
async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename })
      return true
    } catch (e) {
      if (e.name === 'AbortError') return false // l'utilisateur a annulé la feuille de partage
      // sinon on retombe sur le téléchargement
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Révocation différée : révoquer immédiatement peut annuler le téléchargement
  setTimeout(() => URL.revokeObjectURL(url), 30000)
  return true
}

/** Jeton de session local : 'local.<expiration ms>.<uuid>' (48 h comme le desktop). */
export function tokenIsValid(token) {
  if (!token) return false
  const [prefix, exp] = token.split('.')
  return prefix === 'local' && Number(exp) > Date.now()
}
