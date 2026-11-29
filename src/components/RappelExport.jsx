import { useState, useEffect } from 'react'
import { api } from '../api'
import { localDate } from '../db/operations'
import { rappelJourPasse, rappelFinDeJournee } from '../utils/sauvegarde'
import { IconUpload, IconAlert, IconCheck } from './Icons'

/**
 * Rappel d'exporter la base (.db), seule copie des ventes hors du téléphone.
 * - mode 'ouverture' (écran de vente) : ventes d'un jour passé jamais
 *   exportées ; « Plus tard » le masque jusqu'à demain.
 * - mode 'fin' (Récap, Z de caisse) : ventes du salon pas encore exportées,
 *   plus appuyé le dernier jour du salon.
 */
export default function RappelExport({ salonId, mode }) {
  const [etat, setEtat] = useState(null)
  const [busy, setBusy] = useState(false)
  const [fait, setFait] = useState(false)
  const [masque, setMasque] = useState(false)
  const [erreur, setErreur] = useState('')

  const charger = () => api.etatSauvegarde(salonId).then(setEtat).catch(() => { /* rappel facultatif */ })
  useEffect(() => { charger() }, [salonId])

  const aujourdhui = localDate()
  const rappel = !etat ? null : mode === 'ouverture'
    ? rappelJourPasse(etat.global, aujourdhui, etat.reporteAu)
    : rappelFinDeJournee(etat.salon, { date_fin: etat.date_fin }, aujourdhui)

  const exporter = async () => {
    setBusy(true)
    setErreur('')
    try {
      if (await api.exportDbFile()) {
        setFait(true)
        setTimeout(() => setFait(false), 4000)
        charger()
      }
    } catch (e) {
      setErreur(e.message || 'Export impossible.')
    } finally {
      setBusy(false)
    }
  }

  const plusTard = () => {
    api.reporterRappelExport()
    setMasque(true)
  }

  if (fait) {
    return (
      <div role="status" className="no-print bg-green-50 border border-green-200 text-green-700 rounded-xl p-3 text-sm flex items-center gap-2">
        <IconCheck size={16} />
        Base exportée : gardez le fichier hors du téléphone (Drive, mail, PC).
      </div>
    )
  }
  if (!rappel || masque) return null

  const fort = mode === 'ouverture' || rappel.fin
  return (
    <div role="region" aria-label="Rappel d'export"
      className={`no-print rounded-xl p-3 space-y-2 border ${fort ? 'bg-amber-50 border-amber-200' : 'bg-gray-50 border-gray-200'}`}>
      <p className={`text-sm flex items-start gap-2 ${fort ? 'text-amber-800 font-medium' : 'text-gray-700'}`}>
        <IconAlert size={16} className="shrink-0 mt-0.5" />
        {rappel.texte}
      </p>
      {fort && (
        <p className="text-xs text-gray-600">
          Si le téléphone est perdu ou que ses données sont effacées, elles sont perdues :
          exportez la base et gardez le fichier ailleurs (Drive, mail, PC).
        </p>
      )}
      {erreur && <p role="alert" className="text-xs text-red-600">{erreur}</p>}
      <div className="flex gap-2">
        <button onClick={exporter} disabled={busy}
          className="btn-primary py-2 px-3 text-sm inline-flex items-center justify-center gap-1.5 flex-1">
          <IconUpload size={16} />
          {busy ? '…' : 'Exporter la base'}
        </button>
        {mode === 'ouverture' && (
          <button onClick={plusTard} className="btn-secondary py-2 px-3 text-sm">Plus tard</button>
        )}
      </div>
    </div>
  )
}
