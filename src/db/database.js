/**
 * Base SQLite locale (sql.js/WebAssembly) persistée dans IndexedDB.
 * - Même schéma que zeste.db du logiciel desktop : le fichier exporté ici
 *   s'ouvre dans Zeste.exe, et inversement.
 * - Une sauvegarde horodatée est créée à chaque démarrage (les 5 dernières
 *   + une par jour sur 14 jours), comme le dossier backups/ du desktop.
 * - Les photos sont rangées à part (store 'photos') : la base réécrite après
 *   chaque vente ne pèse que quelques centaines de Ko au lieu de plusieurs Mo.
 *   L'export .db réinjecte les images, le fichier reste lisible par Zeste.exe.
 *   Les sauvegardes ne contiennent pas les photos : en restaurer une conserve
 *   les photos actuelles.
 */
import initSqlJs from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import {
  initSchema, ensureAdmin, getPhoto, photosInternes, externaliserPhotos,
  internaliserPhotos, retirerMarqueursOrphelins,
} from './operations'
import { hashPassword } from './auth'
import { backupsToDelete } from './backups'

// Nom historique conservé : le renommer ferait perdre les données déjà
// saisies sur les téléphones (base IndexedDB distincte).
const IDB_NAME = 'viticole'
const IDB_VERSION = 2
const STORE_MAIN = 'sqlite'     // clé 'main' → Uint8Array de la base
const STORE_BACKUPS = 'backups' // clé horodatage → Uint8Array (conservation : voir backups.js)
const STORE_PHOTOS = 'photos'   // clé 'table/id' → Uint8Array de l'image (depuis la v2)

let db = null
let SQL = null
// Copie mémoire du store photos : les <img> ont besoin d'une URL synchrone
const photos = new Map()
const photoKey = (table, id) => `${table}/${id}`

// ── IndexedDB helpers ─────────────────────────────────────────────────────────

function openIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION)
    req.onupgradeneeded = () => {
      const d = req.result
      if (!d.objectStoreNames.contains(STORE_MAIN)) d.createObjectStore(STORE_MAIN)
      if (!d.objectStoreNames.contains(STORE_BACKUPS)) d.createObjectStore(STORE_BACKUPS)
      if (!d.objectStoreNames.contains(STORE_PHOTOS)) d.createObjectStore(STORE_PHOTOS)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/**
 * Joue fn dans une transaction. Un stockage plein (quota) abandonne la
 * transaction sans passer par onerror : sans onabort, l'appel ne finirait jamais.
 */
function idbTx(stores, mode, fn, options) {
  return openIdb().then(d => new Promise((resolve, reject) => {
    const echec = e => { d.close(); reject(e || new Error('Écriture interrompue.')) }
    try {
      const tx = d.transaction(stores, mode, options)
      const lire = fn(tx)
      tx.oncomplete = () => { d.close(); resolve(lire?.()) }
      tx.onabort = () => echec(tx.error)
    } catch (e) {
      echec(e)
    }
  }))
}

const idbOp = (store, mode, fn) => idbTx(store, mode, tx => {
  const req = fn(tx.objectStore(store))
  return () => req.result
})

const idbGet = (store, key) => idbOp(store, 'readonly', s => s.get(key))
const idbPut = (store, key, value) => idbOp(store, 'readwrite', s => s.put(value, key))
const idbDelete = (store, key) => idbOp(store, 'readwrite', s => s.delete(key))
const idbKeys = store => idbOp(store, 'readonly', s => s.getAllKeys())

/** Écrit plusieurs entrées dans une seule transaction (tout ou rien). */
const idbPutMany = (store, entries) => idbTx(store, 'readwrite', tx => {
  for (const [key, value] of entries) tx.objectStore(store).put(value, key)
})

/** Lit tout un store : [[clé, valeur], …]. */
const idbEntries = store => idbTx(store, 'readonly', tx => {
  const keys = tx.objectStore(store).getAllKeys()
  const values = tx.objectStore(store).getAll()
  return () => keys.result.map((k, i) => [k, values.result[i]])
})

/**
 * Écrit la base, et les photos qui vont avec, dans une même transaction.
 * 'strict' : sur le disque avant de confirmer (batterie vide, téléphone éteint).
 */
const idbPutBase = (bytes, photosBase = []) => idbTx([STORE_MAIN, STORE_PHOTOS], 'readwrite', tx => {
  tx.objectStore(STORE_MAIN).put(bytes, 'main')
  for (const p of photosBase) tx.objectStore(STORE_PHOTOS).put(p.bytes, photoKey(p.table, p.id))
}, { durability: 'strict' })

// ── Cycle de vie de la base ───────────────────────────────────────────────────

export function getDb() {
  if (!db) throw new Error("La base de données n'est pas initialisée.")
  return db
}

// Dernier état réellement enregistré : on y revient si une écriture échoue
let enregistre = null
// Écritures l'une après l'autre : une écriture annulée n'emporte pas la suivante
let file = Promise.resolve()
// L'app a été ouverte ailleurs (voir verrou.js) : cette page ne doit plus rien écrire
let enPause = false

export function mettreEnPause() {
  enPause = true
}

function enFile(fn) {
  const suite = file.then(() => {
    if (enPause) throw new Error('Zeste est ouvert ailleurs sur ce téléphone.')
    return fn()
  })
  file = suite.catch(() => { /* l'erreur est rendue à l'appelant */ })
  return suite
}

async function persist() {
  const bytes = getDb().export()
  try {
    await idbPutBase(bytes)
  } catch {
    // iPhone : la connexion à IndexedDB peut être coupée après une mise en veille
    await new Promise(r => setTimeout(r, 200))
    await idbPutBase(bytes)
  }
  enregistre = bytes
}

/**
 * Exécute une écriture métier puis l'enregistre. Si l'enregistrement échoue,
 * la base en mémoire revient à l'état enregistré : une vente refusée n'est
 * pas comptée, et la valider de nouveau ne la double pas.
 */
export function ecrire(fn) {
  return enFile(async () => {
    const result = await fn(getDb())
    try {
      await persist()
    } catch (e) {
      console.error(e)
      if (enregistre) {
        const saine = new SQL.Database(enregistre)
        db.close()
        db = saine
      }
      throw new Error('Enregistrement impossible : rien n’a été modifié. L’espace du téléphone est peut-être plein ; libérez de la place puis réessayez.')
    }
    return result
  })
}

// ── Photos hors base ──────────────────────────────────────────────────────────

/** Image d'un salon / article, ou null. */
export function photoBytes(table, id) {
  const stored = photos.get(photoKey(table, id))
  if (stored) return stored
  // Repli : photo encore dans la base (migration impossible, ex. stockage plein)
  const inline = getPhoto(getDb(), table, id)
  return inline?.length ? inline : null
}

/** Range l'image hors base (à appeler avant d'écrire le marqueur dans la base). */
export async function savePhoto(table, id, bytes) {
  await idbPut(STORE_PHOTOS, photoKey(table, id), bytes)
  photos.set(photoKey(table, id), bytes)
}

export async function dropPhoto(table, id) {
  photos.delete(photoKey(table, id))
  await idbDelete(STORE_PHOTOS, photoKey(table, id))
}

/**
 * Sort de la base les photos encore stockées dedans (base d'avant la v2, ou
 * fichier venant du PC), puis retire les marqueurs sans image.
 * Les images sont écrites hors base AVANT d'être retirées de la base : une
 * interruption ne perd rien. En cas d'échec, elles restent dans la base et
 * l'app fonctionne comme avant.
 */
async function sortirPhotos(target) {
  const list = photosInternes(target)
  if (list.length > 0) {
    try {
      await idbPutMany(STORE_PHOTOS, list.map(p => [photoKey(p.table, p.id), p.bytes]))
      for (const p of list) photos.set(photoKey(p.table, p.id), p.bytes)
      externaliserPhotos(target, list)
    } catch (e) {
      console.warn('Photos laissées dans la base :', e)
    }
  }
  retirerMarqueursOrphelins(target, (table, id) => photos.has(photoKey(table, id)))
}

async function saveStartupBackup(bytes) {
  const d = new Date()
  const pad = n => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
  await idbPut(STORE_BACKUPS, `viticole-${stamp}`, bytes)
  for (const old of backupsToDelete(await idbKeys(STORE_BACKUPS))) {
    await idbDelete(STORE_BACKUPS, old)
  }
}

export async function initDatabase() {
  SQL ??= await initSqlJs({ locateFile: () => wasmUrl })
  const saved = await idbGet(STORE_MAIN, 'main')
  const existante = saved?.length > 0
  try {
    db = existante ? new SQL.Database(saved) : new SQL.Database()
    initSchema(db)
  } catch (e) {
    db = null
    if (existante) e.baseIllisible = true
    throw e
  }
  if (existante) {
    enregistre = saved
    // Après l'ouverture : une base abîmée ne chasse pas les bonnes sauvegardes.
    // Un échec (téléphone plein) n'empêche pas d'ouvrir l'app et d'exporter.
    try { await saveStartupBackup(saved) } catch (e) { console.warn('Sauvegarde impossible :', e) }
  }
  for (const [key, bytes] of await idbEntries(STORE_PHOTOS)) photos.set(key, bytes)
  await sortirPhotos(db)
  await ensureAdmin(db, hashPassword)
  try {
    await persist()
  } catch (e) {
    if (!existante) throw e
    console.warn('Base ouverte mais pas réenregistrée :', e)
  }
  // Demande au navigateur de ne jamais purger le stockage (best effort)
  try { await navigator.storage?.persist?.() } catch { /* non bloquant */ }
}

/** Ouvre des octets et vérifie qu'ils contiennent une base Zeste saine, migrée. */
function ouvrirBase(bytes) {
  const candidate = new SQL.Database(bytes)
  try {
    const tables = candidate.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values.flat() ?? []
    for (const required of ['salons', 'produits', 'ventes']) {
      if (!tables.includes(required)) throw new Error(`table ${required} absente`)
    }
    const etat = candidate.exec('PRAGMA quick_check')[0]?.values[0]?.[0]
    if (etat !== 'ok') throw new Error(`base abîmée : ${etat}`)
    initSchema(candidate) // migrations si la base vient d'une version plus ancienne
    return candidate
  } catch (e) {
    candidate.close()
    throw e
  }
}

// ── Base illisible à l'ouverture ──────────────────────────────────────────────

/** Sauvegarde saine la plus récente (clé), ou null. */
export async function sauvegardeSaine() {
  const keys = (await idbKeys(STORE_BACKUPS)).sort((a, b) => b.slice(-19).localeCompare(a.slice(-19)))
  for (const key of keys) {
    try {
      ouvrirBase(await idbGet(STORE_BACKUPS, key)).close()
      return key
    } catch { /* abîmée aussi : essayer la précédente */ }
  }
  return null
}

/** Remet une sauvegarde à la place de la base illisible (gardée à part, au cas où). */
export async function remplacerBaseIllisible(key) {
  const [abimee, saine] = [await idbGet(STORE_MAIN, 'main'), await idbGet(STORE_BACKUPS, key)]
  await idbPutMany(STORE_MAIN, [['illisible', abimee], ['main', saine]])
}

// ── Export / import du fichier .db (échange avec le desktop) ─────────────────

/** Fichier .db complet, photos réinjectées (format attendu par le desktop). */
export function exportBytes() {
  const copy = new SQL.Database(getDb().export())
  try {
    internaliserPhotos(copy, (table, id) => photos.get(photoKey(table, id)))
    return copy.export()
  } finally {
    copy.close()
  }
}

/**
 * Remplace la base courante par le contenu d'un fichier .db. Le fichier est
 * vérifié, migré et enregistré en entier avant de remplacer quoi que ce soit :
 * en cas d'échec, les données actuelles restent intactes.
 */
export function importBytes(bytes) {
  return enFile(async () => {
    let candidate
    try {
      candidate = ouvrirBase(bytes)
    } catch (e) {
      console.warn(e)
      throw new Error('Fichier non reconnu : ce n’est pas une base Zeste valide.')
    }
    try {
      const nouvelles = photosInternes(candidate)
      externaliserPhotos(candidate, nouvelles)
      const cles = new Set(nouvelles.map(p => photoKey(p.table, p.id)))
      retirerMarqueursOrphelins(candidate, (table, id) => cles.has(photoKey(table, id)) || photos.has(photoKey(table, id)))
      await ensureAdmin(candidate, hashPassword)
      const contenu = candidate.export()
      // Sauvegarde de l'ancienne base avant remplacement
      await saveStartupBackup(db.export())
      await idbPutBase(contenu, nouvelles)
      for (const p of nouvelles) photos.set(photoKey(p.table, p.id), p.bytes)
      enregistre = contenu
    } catch (e) {
      candidate.close()
      console.error(e)
      throw new Error('Import impossible : les données actuelles sont conservées. L’espace du téléphone est peut-être plein.')
    }
    db.close()
    db = candidate
  })
}

// ── Sauvegardes automatiques ──────────────────────────────────────────────────

export async function listBackups() {
  const keys = (await idbKeys(STORE_BACKUPS)).sort().reverse()
  const out = []
  for (const key of keys) {
    const bytes = await idbGet(STORE_BACKUPS, key)
    out.push({ key, size: bytes?.length ?? 0 })
  }
  return out
}

export async function restoreBackup(key) {
  const bytes = await idbGet(STORE_BACKUPS, key)
  if (!bytes) throw new Error('Sauvegarde introuvable.')
  await importBytes(bytes)
}

// ── Infos stockage ────────────────────────────────────────────────────────────

export async function storageInfo() {
  const info = { persisted: null, usage: null, quota: null }
  try { info.persisted = await navigator.storage?.persisted?.() ?? null } catch { /* ignore */ }
  try {
    const est = await navigator.storage?.estimate?.()
    if (est) { info.usage = est.usage; info.quota = est.quota }
  } catch { /* ignore */ }
  return info
}
