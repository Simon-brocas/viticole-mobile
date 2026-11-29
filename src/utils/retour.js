/**
 * Préférences du retour à la validation (son, vibration) — fonctions pures,
 * testables sous Node (voir test/smoke.mjs). Réglées par téléphone.
 */

export const RETOUR_DEFAUT = { son: true, vibration: true }

/** Texte stocké → préférences ; absent ou illisible → tout activé. */
export function lirePreferencesRetour(texte) {
  try {
    const p = JSON.parse(texte)
    if (!p || typeof p !== 'object') return { ...RETOUR_DEFAUT }
    return { son: p.son !== false, vibration: p.vibration !== false }
  } catch {
    return { ...RETOUR_DEFAUT }
  }
}

// Notes jouées : [fréquence Hz, début s, durée s]. Succès : deux notes qui
// montent (« ding-ding ») ; refus : deux notes graves qui descendent.
export const SON_SUCCES = [[880, 0, 0.12], [1320, 0.1, 0.2]]
export const SON_REFUS = [[330, 0, 0.16], [247, 0.18, 0.28]]
export const VIBRATION_SUCCES = [40]
export const VIBRATION_REFUS = [80, 60, 80]
