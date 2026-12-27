import { useState, useEffect, useContext } from 'react'
import { SalonCtx } from '../App'
import { api } from '../api'
import { localDate } from '../db/operations'
import { dateCourte, dateLongue } from '../utils/z'
import ComptageCaisse, { TON_ECART } from '../components/ComptageCaisse'
import { lireEcart, ecartSigne } from '../utils/comptage'
import { IconCoins, IconPlus, IconCash, IconAlert } from '../components/Icons'

export default function Caisse() {
  const { salon } = useContext(SalonCtx)
  const [rows, setRows] = useState([])
  const [sansFond, setSansFond] = useState([]) // jours avec espèces, sans fond saisi
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ date: localDate(), montant_initial: '' })
  const [saving, setSaving] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [comptage, setComptage] = useState(null) // ligne en cours de comptage

  useEffect(() => { load() }, [salon.id])

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [caisse, jours] = await Promise.all([api.getCaisse(salon.id), api.getJoursSansFond(salon.id)])
      setRows(caisse)
      setSansFond(jours)
    }
    catch { setError('Erreur de chargement de la caisse.') }
    finally { setLoading(false) }
  }

  const submit = async e => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await api.setCaisse(salon.id, { date: form.date, montant_initial: parseFloat(form.montant_initial) || 0 })
      setShowForm(false)
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  // Un jour déjà saisi reprend son montant : enregistrer le corrige
  const existant = rows.find(r => r.date === form.date)
  const ouvrirForm = date => {
    const deja = rows.find(r => r.date === date)
    setForm({ date, montant_initial: deja ? String(deja.montant_initial) : '' })
    setShowForm(true)
  }

  const totalEspeces = [...rows.map(r => r.especes_encaissees), ...sansFond.map(j => j.especes)]
    .reduce((s, x) => s + x, 0)

  if (loading) return <div className="text-center py-12 text-gray-500">Chargement…</div>

  return (
    <div className="p-3 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-gray-800">Fond de caisse</h2>
        <button onClick={() => ouvrirForm(localDate())}
          className="btn-primary py-2 px-3 text-sm inline-flex items-center gap-1.5">
          <IconPlus size={16} />
          Ajouter un jour
        </button>
      </div>

      {error && (
        <div role="alert" className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm">{error}</div>
      )}

      {/* Récap global espèces */}
      {(rows.length > 0 || sansFond.length > 0) && (
        <div className="card bg-green-50 border-green-200">
          <div className="text-xs text-green-700 font-medium mb-1">Total espèces encaissées</div>
          <div className="text-3xl font-bold text-green-700">{totalEspeces.toFixed(2)} €</div>
        </div>
      )}

      {/* Espèces encaissées un jour sans fond : la caisse de ce jour ne peut pas être comptée */}
      {sansFond.length > 0 && !showForm && (
        <div role="status" className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5 text-sm text-orange-800 space-y-2">
          <p className="flex items-start gap-2">
            <IconAlert size={18} className="shrink-0 mt-0.5 text-orange-500" />
            Espèces encaissées sans fond de caisse : saisissez-le pour pouvoir compter la caisse.
          </p>
          {sansFond.map(j => (
            <button key={j.date} onClick={() => ouvrirForm(j.date)}
              className="btn-secondary w-full py-2 text-sm">
              Saisir le fond du {dateCourte(j.date)} ({j.especes.toFixed(2)} €)
            </button>
          ))}
        </div>
      )}

      {/* Formulaire ajout jour */}
      {showForm && (
        <form onSubmit={submit} className="card space-y-3">
          <h3 className="font-semibold">{existant ? 'Modifier le fond' : 'Nouveau jour'}</h3>
          <div>
            <label htmlFor="fond-date" className="text-xs font-medium text-gray-600">Date</label>
            <input id="fond-date" type="date" className="input mt-1" value={form.date}
              onChange={e => ouvrirForm(e.target.value)} required />
          </div>
          <div>
            <label htmlFor="fond-montant" className="text-xs font-medium text-gray-600">Fond de caisse initial (€)</label>
            <input id="fond-montant" type="number" inputMode="decimal" step="0.01" min="0" className="input mt-1"
              placeholder="Ex : 150.00"
              value={form.montant_initial}
              onChange={e => setForm(f => ({ ...f, montant_initial: e.target.value }))} />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="btn-primary flex-1">
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary flex-1">
              Annuler
            </button>
          </div>
        </form>
      )}

      {/* Tableau journalier */}
      {rows.length === 0 ? (
        <div className="text-center py-10 text-gray-500">
          <IconCoins size={40} className="mx-auto mb-2 text-gray-400" />
          <p>Aucun jour saisi</p>
        </div>
      ) : (
        <div className="space-y-2">
          {rows.map(r => (
            <div key={r.id} className="card">
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold text-gray-800">
                  {dateLongue(r.date)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-gray-50 rounded-lg p-2">
                  <div className="text-xs text-gray-500">Fond initial</div>
                  <div className="font-semibold text-sm min-[360px]:text-base whitespace-nowrap">{r.montant_initial.toFixed(2)} €</div>
                </div>
                <div className="bg-green-50 rounded-lg p-2">
                  <div className="text-xs text-green-600">Encaissé</div>
                  <div className="font-semibold text-green-700 text-sm min-[360px]:text-base whitespace-nowrap">+ {r.especes_encaissees.toFixed(2)} €</div>
                </div>
                <div className="bg-forest-50 rounded-lg p-2 border border-forest-200">
                  <div className="text-xs text-forest-700">Solde caisse</div>
                  <div className="font-bold text-forest-700 text-sm min-[360px]:text-base whitespace-nowrap">{r.solde.toFixed(2)} €</div>
                </div>
              </div>
              {/* Comptage de fin de journée */}
              {r.comptage ? (() => {
                const ecart = lireEcart(r.ecart)
                return (
                  <div className={`mt-2 rounded-lg px-3 py-2 flex items-center justify-between gap-2 ${TON_ECART[ecart.ton]}`}>
                    <div className="text-sm min-w-0">
                      <div className="font-semibold">{ecart.libelle} : {ecartSigne(ecart.e)}</div>
                      <div className="text-xs opacity-80">
                        Compté {r.comptage.montant.toFixed(2)} €{r.comptage.heure ? ` à ${r.comptage.heure}` : ''}
                      </div>
                    </div>
                    <button onClick={() => setComptage(r)} className="text-sm underline py-2 shrink-0">
                      Recompter
                    </button>
                  </div>
                )
              })() : (
                <button onClick={() => setComptage(r)}
                  className="btn-secondary w-full mt-2 py-2 text-sm inline-flex items-center justify-center gap-1.5">
                  <IconCash size={16} />
                  Compter la caisse
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {comptage && (
        <ComptageCaisse salonId={salon.id} row={comptage}
          onClose={() => setComptage(null)}
          onSaved={() => { setComptage(null); load() }} />
      )}
    </div>
  )
}
