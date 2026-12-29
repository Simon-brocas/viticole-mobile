import { useState, useEffect, useContext } from 'react'
import { SalonCtx } from '../App'
import { api } from '../api'
import { dateCourte, euros } from '../utils/z'
import ComparaisonSalons from '../components/ComparaisonSalons'
import { libelleHeure, plageHeure, heureForte, classerArticles, pourcent, quantite } from '../utils/bilan'

/** Onglet Bilan : le salon ouvert, ou la comparaison de tous les salons. */
export default function TableauDeBord() {
  const { salon } = useContext(SalonCtx)
  const [vue, setVue] = useState('salon')
  return (
    <div className="p-3 space-y-3">
      <div className="grid grid-cols-2 bg-gray-100 rounded-xl p-1" role="group" aria-label="Vue du bilan">
        {[['salon', 'Ce salon'], ['tous', 'Comparer les salons']].map(([k, l]) => (
          <button key={k} onClick={() => setVue(k)} aria-pressed={vue === k}
            className={`py-2 rounded-lg text-sm font-semibold transition-colors
              ${vue === k ? 'bg-forest-500 text-white' : 'text-gray-600'}`}>
            {l}
          </button>
        ))}
      </div>
      {vue === 'salon' ? <BilanSalon /> : <ComparaisonSalons salonId={salon.id} />}
    </div>
  )
}

/**
 * Tableau de bord du salon : pour savoir quoi emporter et quand renforcer le
 * stand. Meilleures ventes, heures et jours forts, ticket moyen, valeur des
 * dégustations et des offerts. Toutes les dates ou une journée.
 */
function BilanSalon() {
  const { salon } = useContext(SalonCtx)
  const [dates, setDates] = useState([])
  const [date, setDate] = useState('')
  const [bilan, setBilan] = useState(null)
  const [erreur, setErreur] = useState('')
  const [critere, setCritere] = useState('ca')
  const [tout, setTout] = useState(false)

  useEffect(() => { api.getDatesActivite(salon.id).then(setDates).catch(() => {}) }, [salon.id])
  useEffect(() => {
    setErreur('')
    api.getTableauDeBord(salon.id, date || null).then(setBilan).catch(e => setErreur(e.message))
  }, [salon.id, date])

  if (erreur) return <div role="alert" className="text-sm text-red-700">{erreur}</div>
  if (!bilan) return <div className="text-center py-12 text-gray-500">Chargement…</div>

  const { kpi, articles, heures, jours, gratuits } = bilan
  const vide = kpi.ca === 0 && gratuits.valeur === 0
  const classes = classerArticles(articles, critere)
  const visibles = tout ? classes : classes.slice(0, 8)
  const maxArticle = Math.max(...classes.map(a => a[critere]), 0)
  const forte = heureForte(heures)
  const maxHeure = Math.max(...heures.map(h => h.ca), 0)
  const maxJour = Math.max(...jours.map(j => j.ca), 0)

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="font-bold text-gray-900 flex-1">Tableau de bord</h2>
        <select className="input w-auto py-2" aria-label="Période" value={date} onChange={e => setDate(e.target.value)}>
          <option value="">Toutes les dates</option>
          {dates.map(d => <option key={d} value={d}>{dateCourte(d)}</option>)}
        </select>
      </div>

      {vide ? (
        <div className="text-center py-10 text-gray-500">Aucune vente {date ? `le ${dateCourte(date)}` : 'pour ce salon'}</div>
      ) : (
        <>
          {/* Chiffres clés */}
          <dl className="grid grid-cols-2 gap-2" aria-label="Chiffres clés">
            {[
              { label: "Chiffre d'affaires", val: euros(kpi.ca) },
              { label: 'Tickets', val: kpi.nb_tickets },
              { label: 'Ticket moyen', val: kpi.ticket_moyen === null ? '—' : euros(kpi.ticket_moyen) },
              { label: 'Articles par ticket', val: kpi.unites_par_ticket === null ? '—' : quantite(kpi.unites_par_ticket) },
            ].map(({ label, val }) => (
              <div key={label} className="card py-3 text-center">
                <dt className="text-[11px] text-gray-500 font-medium">{label}</dt>
                <dd className="text-lg font-bold text-gray-900 tabular-nums">{val}</dd>
              </div>
            ))}
          </dl>
          {kpi.remises > 0 && (
            <p className="text-xs text-gray-500 -mt-1 px-1">
              Remises accordées : {euros(kpi.remises)} ({pourcent(kpi.taux_remise)} du montant avant remise)
            </p>
          )}

          {/* Meilleures ventes */}
          {classes.length > 0 && (
            <section className="card space-y-2" aria-labelledby="titre-meilleures">
              <div className="flex items-center justify-between gap-2">
                <h3 id="titre-meilleures" className="font-semibold text-gray-800">Meilleures ventes</h3>
                <div className="flex bg-gray-100 rounded-xl p-0.5" role="group" aria-label="Classer par">
                  {[['ca', 'CA'], ['unites', 'Quantité']].map(([k, l]) => (
                    <button key={k} onClick={() => setCritere(k)} aria-pressed={critere === k}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${critere === k ? 'bg-white text-forest-700 shadow-sm' : 'text-gray-500'}`}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <ol className="space-y-2">
                {visibles.map((a, i) => (
                  <li key={a.produit_id}>
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="truncate"><span className="text-gray-500 tabular-nums mr-1.5">{i + 1}.</span>{a.nom}</span>
                      <span className="whitespace-nowrap tabular-nums font-semibold">
                        {critere === 'ca' ? euros(a.ca) : `${quantite(a.unites)} u.`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-forest-400 rounded-full"
                          style={{ width: `${maxArticle > 0 ? a[critere] / maxArticle * 100 : 0}%` }} />
                      </div>
                      <span className="text-[11px] text-gray-500 tabular-nums w-28 text-right">
                        {critere === 'ca' ? `${quantite(a.unites)} u.` : euros(a.ca)} · {pourcent(a.part)}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
              {classes.length > 8 && (
                <button onClick={() => setTout(t => !t)} className="text-sm text-forest-600 underline">
                  {tout ? 'Afficher les 8 premiers' : `Afficher les ${classes.length} articles`}
                </button>
              )}
            </section>
          )}

          {/* Heures */}
          {heures.length > 0 && (
            <section className="card space-y-2" aria-labelledby="titre-heures">
              <h3 id="titre-heures" className="font-semibold text-gray-800">Ventes par heure</h3>
              {forte && (
                <p className="text-sm text-gray-700">
                  Heure la plus forte : <b>{plageHeure(forte.heure)}</b> · {euros(forte.ca)} · {forte.tickets} ticket{forte.tickets > 1 ? 's' : ''}
                  {!date && jours.length > 1 && <span className="text-gray-500"> (tous jours cumulés)</span>}
                </p>
              )}
              <div className="flex items-end gap-1 h-32 pt-2" role="img"
                aria-label={heures.map(h => `${plageHeure(h.heure)} : ${euros(h.ca)}`).join(', ')}>
                {heures.map(h => (
                  <div key={h.heure} className="flex-1 flex flex-col items-center justify-end h-full min-w-0">
                    <div className={`w-full rounded-t ${h === forte ? 'bg-forest-600' : 'bg-forest-300'}`}
                      style={{ height: `${maxHeure > 0 ? Math.max(h.ca > 0 ? 3 : 0, h.ca / maxHeure * 100) : 0}%` }}
                      title={`${plageHeure(h.heure)} : ${euros(h.ca)}, ${h.tickets} ticket(s)`} />
                  </div>
                ))}
              </div>
              <div className="flex gap-1">
                {heures.map(h => (
                  <div key={h.heure} className="flex-1 text-center text-[10px] text-gray-500 tabular-nums min-w-0">
                    {heures.length > 12 && h.heure % 2 ? '' : libelleHeure(h.heure)}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Jours */}
          {jours.length > 1 && (
            <section className="card space-y-2" aria-labelledby="titre-jours">
              <h3 id="titre-jours" className="font-semibold text-gray-800">Par jour</h3>
              <ul className="space-y-1.5">
                {jours.map(j => (
                  <li key={j.date} className="flex items-center gap-2 text-sm">
                    <span className="w-12 text-gray-600 tabular-nums">{dateCourte(j.date).slice(0, 5)}</span>
                    <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full bg-forest-400 rounded-full" style={{ width: `${maxJour > 0 ? j.ca / maxJour * 100 : 0}%` }} />
                    </div>
                    <span className="w-20 text-right font-semibold tabular-nums">{euros(j.ca)}</span>
                    <span className="w-16 text-right text-xs text-gray-500 tabular-nums">{j.tickets} ticket{j.tickets > 1 ? 's' : ''}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Dégustations et offerts */}
          <section className="card space-y-2" aria-labelledby="titre-gratuits">
            <h3 id="titre-gratuits" className="font-semibold text-gray-800">Dégustations et offerts</h3>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="bg-amber-50 rounded-xl p-2.5">
                <div className="font-bold text-amber-700 tabular-nums">{euros(gratuits.valeur_degustations)}</div>
                <div className="text-[11px] text-gray-600">{quantite(gratuits.degustations)} unité{gratuits.degustations > 1 ? 's' : ''} ouverte{gratuits.degustations > 1 ? 's' : ''}</div>
              </div>
              <div className="bg-purple-50 rounded-xl p-2.5">
                <div className="font-bold text-purple-700 tabular-nums">{euros(gratuits.valeur_offerts)}</div>
                <div className="text-[11px] text-gray-600">{quantite(gratuits.offerts)} offert{gratuits.offerts > 1 ? 's' : ''}</div>
              </div>
            </div>
            <p className="text-xs text-gray-500">
              Valeur au prix de vente : {euros(gratuits.valeur)}
              {gratuits.part_ca !== null && gratuits.valeur > 0 && `, soit ${pourcent(gratuits.part_ca)} du chiffre d'affaires`}.
              Le prix d'achat n'étant pas connu de l'app, ce n'est pas le coût réel.
            </p>
            {gratuits.articles.length > 0 && (
              <ul className="divide-y divide-gray-100 text-sm">
                {gratuits.articles.map(a => (
                  <li key={a.produit_id} className="flex justify-between gap-2 py-1.5">
                    <span className="truncate">{a.nom}</span>
                    <span className="text-xs text-gray-500 whitespace-nowrap tabular-nums">
                      {a.degustations > 0 && `${quantite(a.degustations)} dégust.`}
                      {a.degustations > 0 && a.offerts > 0 && ' · '}
                      {a.offerts > 0 && `${quantite(a.offerts)} offert${a.offerts > 1 ? 's' : ''}`}
                      {' · '}<b className="text-gray-800">{euros(a.valeur)}</b>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}
