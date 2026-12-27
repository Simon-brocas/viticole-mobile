/**
 * Une seule page de l'app ouverte à la fois. L'app installée et un onglet du
 * navigateur partagent la même base : chacun la garde en mémoire et la réécrit
 * en entier, donc deux pages ouvertes effaceraient leurs ventes l'une l'autre.
 * Verrou du navigateur (Web Locks), libéré tout seul à la fermeture de la page.
 */
const NOM = 'zeste-base'
const ATTENTE_MS = 1500 // laisse à une page qui se recharge le temps de le libérer
const CLE_REPRISE = 'verrou:reprise'

/**
 * Prend le verrou → true, ou false si l'app est ouverte ailleurs.
 * forcer : le reprend à l'autre page, dont surPerte() est alors appelé.
 */
export function prendreVerrou({ forcer = false, surPerte } = {}) {
  if (!navigator.locks) return Promise.resolve(true) // navigateur ancien : comme avant
  return new Promise(resolve => {
    let obtenu = false
    const attente = new AbortController()
    if (!forcer) setTimeout(() => { if (!obtenu) attente.abort() }, ATTENTE_MS)
    navigator.locks.request(NOM, forcer ? { steal: true } : { signal: attente.signal }, () => {
      obtenu = true
      resolve(true)
      return new Promise(() => { /* gardé jusqu'à la fermeture de la page */ })
    }).catch(e => {
      if (obtenu) surPerte?.()
      else resolve(e.name !== 'AbortError') // verrou indisponible (pas « déjà pris ») : on ouvre
    })
  })
}

/** Recharge la page en demandant à reprendre la main (ses données ne sont plus à jour). */
export function reprendreIci() {
  try { sessionStorage.setItem(CLE_REPRISE, '1') } catch { /* le verrou sera redemandé */ }
  window.location.reload()
}

/** Vrai une seule fois après reprendreIci(). */
export function repriseDemandee() {
  try {
    const oui = sessionStorage.getItem(CLE_REPRISE) === '1'
    sessionStorage.removeItem(CLE_REPRISE)
    return oui
  } catch {
    return false
  }
}
