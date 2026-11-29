/**
 * Retour à la validation d'une vente, pour confirmer sans regarder l'écran :
 * un son (Web Audio, aucun fichier) et une vibration, différents pour une vente
 * enregistrée et pour une vente refusée. Réglable par téléphone (Admin → Données).
 *
 * L'iPhone ne permet pas aux apps web de vibrer : le son y fait seul le retour,
 * et il est coupé par le bouton silencieux.
 */
import {
  lirePreferencesRetour, SON_SUCCES, SON_REFUS, VIBRATION_SUCCES, VIBRATION_REFUS,
} from './utils/retour'

const CLE = 'retour:validation'
let audio = null

export function preferencesRetour() {
  try { return lirePreferencesRetour(localStorage.getItem(CLE)) } catch { return lirePreferencesRetour(null) }
}

export function enregistrerPreferencesRetour(p) {
  try { localStorage.setItem(CLE, JSON.stringify(p)) } catch { /* non bloquant */ }
}

export const vibrationDisponible = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'

/**
 * À appeler pendant l'appui sur « Valider » : les navigateurs (iPhone surtout)
 * n'autorisent le son qu'à la suite d'un geste, or la vente s'enregistre après.
 */
export function preparerSon() {
  try {
    if (!audio) {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      audio = new Ctx()
    }
    if (audio.state === 'suspended') audio.resume()
  } catch { /* pas de son : non bloquant */ }
}

function jouer(notes) {
  if (!audio) return
  try {
    const t0 = audio.currentTime
    for (const [freq, debut, duree] of notes) {
      const osc = audio.createOscillator()
      const vol = audio.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      vol.gain.setValueAtTime(0.0001, t0 + debut)
      vol.gain.exponentialRampToValueAtTime(0.3, t0 + debut + 0.015)
      vol.gain.exponentialRampToValueAtTime(0.0001, t0 + debut + duree)
      osc.connect(vol)
      vol.connect(audio.destination)
      osc.start(t0 + debut)
      osc.stop(t0 + debut + duree + 0.02)
    }
  } catch { /* non bloquant */ }
}

function vibrer(motif) {
  try { if (vibrationDisponible()) navigator.vibrate(motif) } catch { /* non bloquant */ }
}

function signaler(son, vibration) {
  const p = preferencesRetour()
  if (p.son) jouer(son)
  if (p.vibration) vibrer(vibration)
}

export const signalerVente = () => signaler(SON_SUCCES, VIBRATION_SUCCES)
export const signalerRefus = () => signaler(SON_REFUS, VIBRATION_REFUS)

/** Bouton « Tester » des réglages (appelé depuis un geste). */
export function testerRetour() {
  preparerSon()
  signalerVente()
}
