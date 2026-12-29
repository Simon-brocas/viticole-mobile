import { useState, useEffect } from 'react'
import { api } from '../api'
import { euros } from '../utils/z'
import { classerSalons, quantite } from '../utils/bilan'
import { periode } from '../utils/periode'

const CRITERES = [
  { key: 'ca', label: 'CA total' },
  { key: 'ca_jour', label: 'CA par jour' },
  { key: 'ticket_moyen', label: 'Ticket moyen' },
]

const pluriel = (n, mot) => `${quantite(n)} ${mot}${n >= 2 ? 's' : ''}`

/** Comparaison des salons : lesquels refaire, au vu de leurs ventes. */
export default function ComparaisonSalons({ salonId }) {
  const [salons, setSalons] = useState(null)
  const [erreur, setErreur] = useState('')
  const [critere, setCritere] = useState('ca')

  useEffect(() => { api.comparerSalons().then(setSalons).catch(e => setErreur(e.message)) }, [])

  if (erreur) return <div role="alert" className="text-sm text-red-700">{erreur}</div>
  if (!salons) return <div className="text-center py-12 text-gray-500">Chargement…</div>
  if (salons.length === 0) return <div className="text-center py-10 text-gray-500">Aucune vente dans vos salons</div>

  const classes = classerSalons(salons, critere)
  const max = Math.max(...classes.map(s => s[critere] ?? 0), 0)

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 bg-gray-100 rounded-xl p-0.5" role="group" aria-label="Comparer sur">
        {CRITERES.map(({ key, label }) => (
          <button key={key} onClick={() => setCritere(key)} aria-pressed={critere === key}
            className={`px-1 py-2 rounded-lg text-xs font-semibold ${critere === key ? 'bg-white text-forest-700 shadow-sm' : 'text-gray-500'}`}>
            {label}
          </button>
        ))}
      </div>

      {salons.length === 1 && (
        <p className="text-sm text-gray-600 px-1">
          Un seul salon a des ventes : la comparaison commencera au deuxième.
        </p>
      )}

      <ol className="space-y-2" aria-label="Salons classés">
        {classes.map((s, i) => (
          <li key={s.id} className={`card space-y-2 ${s.id === salonId ? '!border-forest-300' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-semibold text-sm text-gray-900 leading-snug">
                  <span className="text-gray-500 tabular-nums">{i + 1}.</span> {s.nom}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {s.lieu && `${s.lieu} · `}{periode(s.premier_jour, s.dernier_jour)}
                </p>
              </div>
              <div className="text-right shrink-0">
                <div className="font-bold text-lg leading-tight text-forest-600 tabular-nums whitespace-nowrap">
                  {s[critere] === null ? '—' : euros(s[critere])}
                </div>
                {s.id === salonId && <span className="badge bg-forest-100 text-forest-800 mt-1">Salon ouvert</span>}
              </div>
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
              <div className="h-full bg-forest-400 rounded-full"
                style={{ width: `${max > 0 ? (s[critere] ?? 0) / max * 100 : 0}%` }} />
            </div>
            <dl className="grid grid-cols-3 gap-2 text-center">
              {[
                // Le critère choisi est déjà en grand : on montre les deux autres
                ...CRITERES.filter(c => c.key !== critere)
                  .map(c => ({ label: c.label, val: s[c.key] === null ? '—' : euros(s[c.key]) })),
                { label: 'Tickets', val: s.nb_tickets || '—' },
              ].map(({ label, val }) => (
                <div key={label} className="bg-gray-50 rounded-lg py-1.5 px-1">
                  <dt className="text-[11px] text-gray-500">{label}</dt>
                  <dd className="text-sm font-semibold text-gray-800 tabular-nums whitespace-nowrap">{val}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-gray-500">
              {pluriel(s.nb_jours, 'jour')} de vente · {pluriel(s.unites, 'article')} · n°1 : {s.meilleur_article}
              {s.valeur_gratuits > 0 && ` · dégustations et offerts : ${euros(s.valeur_gratuits)}`}
            </p>
          </li>
        ))}
      </ol>

      <p className="text-xs text-gray-500 px-1">
        Le CA par jour compte les jours avec au moins une vente. Le prix du stand et des
        bouteilles n'est pas déduit. Les salons supprimés n'apparaissent pas.
      </p>
    </div>
  )
}
