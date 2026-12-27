/**
 * Rappels d'export de la base (.db) — fonctions pures, testables sous Node
 * (voir test/smoke.mjs). Les données ne vivent que sur le téléphone : un
 * export régulier en garde une copie ailleurs (Drive, mail, PC…).
 *
 * etat (ops.getVentesNonExportees) : { nb, premiere, derniere } — lignes de
 * vente enregistrées depuis le dernier export, et leurs dates (AAAA-MM-JJ).
 */
import { dateCourte } from './z.js'

/** Horodatage UTC comparable à ventes.created_at : 'AAAA-MM-JJ HH:MM:SS'. */
export const horodatageUtc = (d = new Date()) => d.toISOString().replace('T', ' ').slice(0, 19)

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`

/**
 * Rappel à l'ouverture de la vente : des ventes d'un jour passé n'ont jamais
 * été exportées. null si rien à signaler, ou si reporté à aujourd'hui.
 */
export function rappelJourPasse(etat, aujourdhui, reporteAu = null) {
  if (!etat || etat.nb === 0 || !etat.premiere || etat.premiere >= aujourdhui) return null
  if (reporteAu === aujourdhui) return null
  const quand = etat.derniere && etat.derniere !== etat.premiere
    ? `depuis le ${dateCourte(etat.premiere).slice(0, 5)}`
    : `du ${dateCourte(etat.premiere).slice(0, 5)}`
  return { texte: `Les ventes ${quand} ne sont enregistrées que sur ce téléphone.` }
}

/**
 * Rappel de fin de journée (Récap, Z de caisse) pour le salon courant :
 * plus appuyé le dernier jour du salon (date de fin atteinte).
 */
export function rappelFinDeJournee(etat, salon, aujourdhui) {
  if (!etat || etat.nb === 0) return null
  const fin = salon?.date_fin || ''
  const lignes = pluriel(etat.nb, 'ligne') + ' de vente'
  if (fin && fin <= aujourdhui) {
    return {
      fin: true,
      texte: fin === aujourdhui
        ? `Dernier jour du salon : exportez la base avant de partir (${lignes} pas encore exportée${etat.nb > 1 ? 's' : ''}).`
        : `Salon terminé : exportez la base pour garder une copie hors du téléphone (${lignes} pas encore exportée${etat.nb > 1 ? 's' : ''}).`,
    }
  }
  return {
    fin: false,
    texte: `${lignes[0].toUpperCase()}${lignes.slice(1)} pas encore exportée${etat.nb > 1 ? 's' : ''} : pensez à exporter la base en fin de journée.`,
  }
}

/** 'AAAA-MM-JJ HH:MM:SS' (UTC) → « Dernier export : le 27/11 à 18:02 » (heure locale). */
export function texteDernierExport(stamp) {
  if (!stamp) return 'Aucun export depuis ce téléphone'
  const d = new Date(stamp.replace(' ', 'T') + 'Z')
  if (Number.isNaN(d.getTime())) return 'Aucun export depuis ce téléphone'
  const pad = n => String(n).padStart(2, '0')
  return `Dernier export : le ${pad(d.getDate())}/${pad(d.getMonth() + 1)} à ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Clé de sauvegarde 'zeste-2026-07-25-14-30-00' → « 25/07/2026 à 14:30 » (préfixe quelconque). */
export function libelleSauvegarde(cle) {
  const m = cle.match(/^[a-z]+-(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]} à ${m[4]}:${m[5]}` : cle
}
