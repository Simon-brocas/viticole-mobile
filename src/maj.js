/**
 * Mises à jour de l'application (service worker PWA).
 *
 * Une app installée sur l'écran d'accueil est le plus souvent ressortie de la
 * mémoire, sans redémarrer : la vérification faite au démarrage ne suffit pas.
 * On vérifie donc aussi à chaque retour de l'app à l'écran et toutes les
 * heures. Une nouvelle version s'installe aussitôt et l'app se recharge
 * (registerType 'autoUpdate') : le panier en cours est conservé.
 */
import { registerSW } from 'virtual:pwa-register'

const HEURE = 60 * 60 * 1000
const MINUTE = 60 * 1000

let registration = null
let swUrl = null
let derniere = null

/** Saisie en cours (fenêtre ouverte, champ actif) : on ne recharge pas sous les doigts. */
function occupe() {
  if (document.querySelector('[role="dialog"]')) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
}

/**
 * Cherche une nouvelle version → 'maj' (elle s'installe, l'app va se
 * recharger), 'a-jour', 'hors-ligne', 'reporte' (saisie en cours) ou
 * 'indisponible' (pas de service worker, ex. navigation privée).
 * force : vérifie même pendant une saisie (bouton de l'écran Admin).
 */
export async function rechercherMiseAJour({ force = false } = {}) {
  if (!registration) return 'indisponible'
  if (!navigator.onLine) return 'hors-ligne'
  if (!force && occupe()) return 'reporte'
  try {
    // Le serveur doit répondre : sinon update() échouerait sans le dire clairement
    const r = await fetch(swUrl, { cache: 'no-store' })
    if (!r.ok) return 'hors-ligne'
    await registration.update()
  } catch {
    return 'hors-ligne'
  }
  derniere = new Date()
  return registration.installing || registration.waiting ? 'maj' : 'a-jour'
}

/** Date de la dernière vérification réussie (null si aucune depuis l'ouverture). */
export const derniereVerification = () => derniere

export function demarrerMisesAJour() {
  registerSW({
    immediate: true,
    onRegisteredSW(url, r) {
      if (!r) return
      registration = r
      swUrl = url
      derniere = new Date() // l'enregistrement vient de vérifier
      setInterval(() => {
        if (document.visibilityState === 'visible') rechercherMiseAJour()
      }, HEURE)
      let dernierRetour = Date.now()
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - dernierRetour < MINUTE) return
        dernierRetour = Date.now()
        rechercherMiseAJour()
      })
    },
  })
}
