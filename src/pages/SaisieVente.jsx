import { useState, useEffect, useContext, useRef } from 'react'
import { SalonCtx } from '../App'
import { api } from '../api'
import { round2, calculerRemises, normaliserRemise } from '../db/operations'
import { suggestionsEspeces } from '../utils/especes'
import { lireBrouillon, ecrireBrouillon, reconcilierPanier, BROUILLON_VIDE } from '../utils/panier'
import { Sheet } from '../components/Modal'
import RemiseInput, { remiseSaisie, evaluerRemise } from '../components/RemiseInput'
import Recu from '../components/Recu'
import { libelleRemise } from '../utils/recu'
import {
  niveauStock, categoriesDe, filtrerProduits, alertesFranchies, messageAlertes,
  SANS_CATEGORIE, STOCK_BAS,
} from '../utils/stock'
import RappelExport from '../components/RappelExport'
import { preparerSon, signalerVente, signalerRefus } from '../retour'
import {
  IconSearch, IconCart, IconBox, IconTag, IconCheck, IconX, IconPlus, IconMinus,
  IconCash, IconCard, IconCheque, IconSplit, IconReceipt, IconAlert, IconMore, IconChevronDown,
} from '../components/Icons'

const TYPES = [
  { key: 'normal', label: 'Vente', color: 'bg-forest-500 text-white' },
  { key: 'degustation', label: 'Dégustation', color: 'bg-amber-500 text-white' },
  { key: 'offert', label: 'Offert', color: 'bg-purple-500 text-white' },
]

const PAYS = [
  { key: 'Especes', label: 'Espèces', Icon: IconCash },
  { key: 'CB', label: 'CB', Icon: IconCard },
  { key: 'Cheque', label: 'Chèque', Icon: IconCheque },
]
const MIXTE_FIELDS = [
  { key: 'especes', label: 'Espèces', Icon: IconCash },
  { key: 'cb', label: 'CB', Icon: IconCard },
  { key: 'cheque', label: 'Chèque', Icon: IconCheque },
]

const hasCarton = p => p.carton_taille && p.carton_prix != null

const itemPrix = item => item.unite === 'carton' ? item.produit.carton_prix : item.produit.prix
const itemTotal = item => item.type === 'normal' ? round2(itemPrix(item) * item.quantite) : 0
// Unités décomptées du stock (même règle que validateItem côté métier)
const itemUnites = item => item.unite === 'carton' ? item.quantite * item.produit.carton_taille : item.quantite
const pas = item => item.type === 'degustation' ? 0.5 : 1
// Quantité modifiable dans le panier, sauf si une remise en € ou un prix a été
// fixé pour cette quantité (la remise n'aurait plus de sens)
const quantiteModifiable = item => !['eur', 'prix'].includes(remiseSaisie(item.remise)?.type)
const APPUI_LONG_MS = 450

export default function SaisieVente() {
  const { salon } = useContext(SalonCtx)
  const [produits, setProduits] = useState([])
  // Panier et paiement en cours repris du brouillon (changement d'onglet, rechargement)
  const [brouillon] = useState(() => lireBrouillon(salon.id))
  const [panier, setPanier] = useState(brouillon.panier)
  const panierRef = useRef(null)
  const [panierVisible, setPanierVisible] = useState(true)
  const [modal, setModal] = useState(null)
  const [modePaiement, setModePaiement] = useState(brouillon.modePaiement)
  const [espClient, setEspClient] = useState(brouillon.espClient)
  const [mixte, setMixte] = useState(brouillon.mixte)
  const [remiseTicket, setRemiseTicket] = useState(brouillon.remiseTicket)
  const [dernierTicket, setDernierTicket] = useState(null) // { id, numero } du ticket validé
  const [recu, setRecu] = useState(null)                  // id du ticket affiché
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [flash, setFlash] = useState('')
  const [flashError, setFlashError] = useState('')
  const [search, setSearch] = useState('')
  // Filtre de la grille (catégorie / stock bas), mémorisé par salon sur l'appareil
  const [filtre, setFiltre] = useState(() => {
    try { return localStorage.getItem(`filtre:${salon.id}`) || '' } catch { return '' }
  })
  const [alerteStock, setAlerteStock] = useState('') // articles passés sous leur seuil
  const [annonce, setAnnonce] = useState('')          // lecteur d'écran : article ajouté
  // Appui long sur une carte : minuterie, position de départ, déclenché ?
  const appui = useRef({ timer: null, x: 0, y: 0, long: false })

  useEffect(() => { loadProduits() }, [salon.id])

  useEffect(() => {
    ecrireBrouillon(salon.id, { panier, modePaiement, espClient, mixte, remiseTicket })
  }, [salon.id, panier, modePaiement, espClient, mixte, remiseTicket])

  const loadProduits = async () => {
    try {
      const data = await api.getSalonProduits(salon.id)
      const selection = data.filter(p => p.selectionne)
      setProduits(selection)
      // Prix et stocks à jour pour les lignes reprises du brouillon
      setPanier(p => reconcilierPanier(p, selection))
    } catch {
      setFlashError('Erreur de chargement des produits.')
    } finally {
      setLoading(false)
    }
  }

  const showError = msg => {
    setFlashError(msg)
    setTimeout(() => setFlashError(''), 4000)
  }

  // Stock encore disponible pour un article, déduction faite de ce qui est déjà au panier
  const disponible = p => p.stock_restant - panier
    .filter(i => i.produit.produit_id === p.produit_id)
    .reduce((s, i) => s + itemUnites(i), 0)

  const { categories, sansCategorie } = categoriesDe(produits)
  const nbStockBas = produits.filter(p => niveauStock(disponible(p), p.seuil_alerte) !== 'ok').length
  // Chips proposés : catégories, « Sans catégorie » s'il y en a d'autres, « Stock bas » s'il y en a
  const chips = [
    ...categories.map(c => ({ key: c, label: c })),
    ...(sansCategorie && categories.length > 0 ? [{ key: SANS_CATEGORIE, label: 'Sans catégorie' }] : []),
    ...(nbStockBas > 0 ? [{ key: STOCK_BAS, label: `Stock bas (${nbStockBas})`, alerte: true }] : []),
  ]
  // Filtre mémorisé devenu sans objet (catégorie supprimée, plus de stock bas) : tout afficher
  const filtreActif = chips.some(c => c.key === filtre) ? filtre : ''
  const choisirFiltre = key => {
    setFiltre(key)
    try { localStorage.setItem(`filtre:${salon.id}`, key) } catch { /* non bloquant */ }
  }

  const filtered = filtrerProduits(produits, filtreActif, disponible).filter(p =>
    p.nom.toLowerCase().includes(search.toLowerCase())
  )

  const openModal = p => setModal({ produit: p, type: 'normal', unite: 'bouteille', quantite: 1, remise: null })

  // Remise uniquement sur une vente : changer de type la retire
  const setType = type => setModal(m => ({ ...m, type, unite: 'bouteille', quantite: type === 'degustation' ? 0.5 : 1, remise: null }))
  const setUnite = unite => setModal(m => ({ ...m, unite, quantite: 1 }))

  const step = m => m.type === 'degustation' ? 0.5 : 1
  const stepQuantite = dir => setModal(m => {
    const s = step(m)
    const q = parseFloat((m.quantite + dir * s).toFixed(1))
    return { ...m, quantite: Math.max(s, q) }
  })

  const addToPanier = () => {
    if (!modal || modalTrop || modalRemise.erreur) return
    setPanier(p => [...p, { ...modal, remise: remiseSaisie(modal.remise) ? modal.remise : null, key: Date.now() }])
    setModal(null)
    setDernierTicket(null)
  }

  const removeFromPanier = key => setPanier(p => p.filter(i => i.key !== key))

  // Ajout en un geste : un appui = +1 unité vendue au prix normal. S'ajoute à
  // la ligne simple déjà au panier (vente à l'unité, sans remise) s'il y en a une.
  const ajouterUn = p => {
    if (disponible(p) < 1 - 1e-9) {
      showError(`Stock insuffisant : plus aucune unité de « ${p.nom} » disponible.`)
      return
    }
    const simple = l => l.produit.produit_id === p.produit_id && l.type === 'normal' &&
      l.unite === 'bouteille' && !remiseSaisie(l.remise)
    setPanier(pan => pan.some(simple)
      ? pan.map(l => simple(l) ? { ...l, quantite: l.quantite + 1 } : l)
      : [...pan, { produit: p, type: 'normal', unite: 'bouteille', quantite: 1, remise: null, key: `${Date.now()}-${Math.random()}` }])
    setDernierTicket(null)
    setAnnonce(`${p.nom} ajouté au panier`)
  }

  // Appui long (ou clic droit) : fenêtre complète (type, carton, quantité, remise)
  const debutAppui = (e, p) => {
    const a = appui.current
    a.long = false
    clearTimeout(a.timer)
    if (e.button !== 0) return
    a.x = e.clientX
    a.y = e.clientY
    a.timer = setTimeout(() => { a.long = true; openModal(p) }, APPUI_LONG_MS)
  }
  const bougeAppui = e => {
    const a = appui.current
    if (Math.hypot(e.clientX - a.x, e.clientY - a.y) > 10) clearTimeout(a.timer) // on fait défiler
  }
  const finAppui = () => clearTimeout(appui.current.timer)
  const clicCarte = p => {
    if (appui.current.long) { appui.current.long = false; return } // l'appui long a déjà ouvert la fenêtre
    ajouterUn(p)
  }
  const menuCarte = (e, p) => {
    e.preventDefault()
    clearTimeout(appui.current.timer)
    if (!appui.current.long) { appui.current.long = true; openModal(p) }
  }

  // Quantité modifiée depuis le panier (+ / −), dans la limite du stock
  const changerQuantite = (key, sens) => setPanier(pan => pan.map(l => {
    if (l.key !== key) return l
    const q = parseFloat((l.quantite + sens * pas(l)).toFixed(1))
    return q < pas(l) ? l : { ...l, quantite: q }
  }))
  const plusBloque = item =>
    itemUnites({ ...item, quantite: item.quantite + pas(item) }) - itemUnites(item) > disponible(item.produit) + 1e-9

  // Barre « voir le panier » : affichée tant que le panier est sous l'écran
  const panierVide = panier.length === 0
  useEffect(() => {
    if (loading || panierVide || !panierRef.current) return
    const obs = new IntersectionObserver(([e]) => setPanierVisible(e.isIntersecting),
      { rootMargin: '0px 0px -130px 0px' }) // barre d'onglets + barre du panier
    obs.observe(panierRef.current)
    return () => { obs.disconnect(); setPanierVisible(true) }
  }, [loading, panierVide])

  const viderPanier = () => {
    setPanier(BROUILLON_VIDE.panier)
    setEspClient(BROUILLON_VIDE.espClient)
    setMixte(BROUILLON_VIDE.mixte)
    setRemiseTicket(BROUILLON_VIDE.remiseTicket)
  }

  // Sans ligne payante, ni paiement ni remise sur le ticket (même saisie avant)
  const showPayment = panier.some(i => i.type === 'normal')

  // Remises : même calcul que l'enregistrement (operations.calculerRemises).
  // Arrondi au centime : 3 × 9.90 donnerait 29.700000000000003 et refuserait 29.70 €
  let calc = null
  let calcErreur = ''
  try {
    calc = calculerRemises(panier.map(i => ({
      type_quantite: i.type, prix_unitaire: itemPrix(i), quantite: i.quantite,
      remise: normaliserRemise(remiseSaisie(i.remise)),
    })), showPayment ? normaliserRemise(remiseSaisie(remiseTicket)) : null)
  } catch (e) {
    calcErreur = e.message
  }
  const totalPanier = calc ? calc.total : round2(panier.reduce((s, i) => s + itemTotal(i), 0))
  const sousTotal = calc ? calc.sous_total : totalPanier
  const unites = panier.reduce((s, i) => s + itemUnites(i), 0)
  const nbArticles = `${String(unites).replace('.', ',')} article${unites >= 2 ? 's' : ''}`

  const totalMixte = round2((parseFloat(mixte.especes) || 0) + (parseFloat(mixte.cb) || 0) + (parseFloat(mixte.cheque) || 0))
  // > 0 : reste à répartir, < 0 : trop-perçu
  const ecartMixte = round2(totalPanier - totalMixte)

  const espRemis = round2(parseFloat(espClient) || 0)
  const renduMonnaie = modePaiement === 'Especes' && espClient !== ''
    ? Math.max(0, round2(espRemis - totalPanier))
    : null

  const modalRemise = modal ? evaluerRemise(modal.remise, itemTotal(modal)) : { montant: 0, erreur: '' }
  const modalDispo = modal ? disponible(modal.produit) : 0
  const modalTrop = modal ? itemUnites(modal) > modalDispo + 1e-9 : false
  const modalPlusBloque = modal
    ? itemUnites({ ...modal, quantite: modal.quantite + step(modal) }) > modalDispo + 1e-9
    : false

  const valider = async () => {
    if (panier.length === 0 || sending) return
    preparerSon() // pendant l'appui : sinon le navigateur bloque le son qui suit
    // Vente refusée : message + son et vibration de refus
    const refuser = msg => { showError(msg); signalerRefus() }
    if (calcErreur) {
      refuser(calcErreur)
      return
    }

    if (showPayment) {
      if (modePaiement === 'Especes') {
        if (espClient === '') {
          refuser('Veuillez saisir le montant remis par le client.')
          return
        }
        if (espRemis < totalPanier) {
          refuser(`Montant insuffisant. Il manque ${(totalPanier - espRemis).toFixed(2)} €`)
          return
        }
      }
      if (modePaiement === 'Mixte' && Math.abs(ecartMixte) > 0.01) {
        refuser(`Le total des paiements (${totalMixte.toFixed(2)} €) ne correspond pas au total (${totalPanier.toFixed(2)} €)`)
        return
      }
    }

    // Unités vendues par article, pour signaler les seuils franchis après la vente
    const vendus = {}
    for (const i of panier) vendus[i.produit.produit_id] = (vendus[i.produit.produit_id] || 0) + itemUnites(i)

    setSending(true)
    setAlerteStock('')
    try {
      const res = await api.validerPanier(salon.id, {
        items: panier.map(i => ({
          produit_id: i.produit.produit_id,
          type_quantite: i.type,
          unite: i.unite,
          quantite: i.quantite,
          remise: remiseSaisie(i.remise),
          sync_id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        })),
        remise: showPayment ? remiseSaisie(remiseTicket) : null,
        mode_paiement: showPayment ? modePaiement : null,
        ...(modePaiement === 'Especes' && espClient !== '' ? { montant_remis: parseFloat(espClient) } : {}),
        ...(modePaiement === 'Mixte' ? {
          montant_especes: parseFloat(mixte.especes) || 0,
          montant_cb: parseFloat(mixte.cb) || 0,
          montant_cheque: parseFloat(mixte.cheque) || 0,
        } : {}),
      })
      viderPanier()
      signalerVente()
      setFlash(res.ticket ? `Ticket n°${res.ticket.numero} enregistré` : 'Vente enregistrée')
      setTimeout(() => setFlash(''), 2500)
      if (res.ticket) setDernierTicket(res.ticket)
      setAlerteStock(messageAlertes(alertesFranchies(produits, vendus)))
      await loadProduits()
    } catch (e) {
      refuser(e.message || 'Erreur lors de l\'enregistrement.')
    } finally {
      setSending(false)
    }
  }

  if (loading) return <div className="text-center py-12 text-gray-500">Chargement…</div>

  return (
    <div className="p-3 space-y-3">
      <RappelExport salonId={salon.id} mode="ouverture" />

      {/* Recherche article */}
      <div className="relative">
        <IconSearch size={18}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
        <input
          className="input pl-10"
          type="search"
          aria-label="Rechercher un article"
          placeholder="Rechercher un article…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      {/* Filtres : catégories et stock bas */}
      {chips.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto -mx-3 px-3 pb-0.5 [scrollbar-width:none]"
          role="group" aria-label="Filtrer les articles">
          {[{ key: '', label: 'Tous' }, ...chips].map(c => (
            <button key={c.key || 'tous'} onClick={() => choisirFiltre(c.key)} aria-pressed={filtreActif === c.key}
              className={`shrink-0 px-3 py-1.5 rounded-full text-sm font-medium border transition-colors whitespace-nowrap
                ${filtreActif === c.key
                  ? (c.alerte ? 'bg-orange-500 text-white border-orange-500' : 'bg-forest-500 text-white border-forest-500')
                  : (c.alerte ? 'bg-orange-50 text-orange-700 border-orange-200' : 'bg-white text-gray-600 border-gray-200')}`}>
              {c.label}
            </button>
          ))}
        </div>
      )}

      {/* Seuil d'alerte franchi par la dernière vente */}
      {alerteStock && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5 text-sm text-orange-800">
          <IconAlert size={18} className="shrink-0 mt-0.5 text-orange-500" />
          <span className="flex-1">{alerteStock}</span>
          <button onClick={() => setAlerteStock('')} aria-label="Fermer l'alerte" className="text-orange-400 p-0.5">
            <IconX size={16} />
          </button>
        </div>
      )}

      {/* Dernier ticket validé : accès au reçu jusqu'au prochain ajout */}
      {dernierTicket && panier.length === 0 && (
        <div className="card py-2.5 flex items-center justify-between gap-2 bg-forest-50 border-forest-100">
          <span className="text-sm font-medium text-forest-800">Ticket n°{dernierTicket.numero} enregistré</span>
          <button onClick={() => setRecu(dernierTicket.id)}
            className="btn-secondary py-1.5 px-3 text-sm inline-flex items-center gap-1.5">
            <IconReceipt size={16} />Reçu
          </button>
        </div>
      )}

      <p className="sr-only" aria-live="polite">{annonce}</p>
      {filtered.length > 0 && (
        <p className="text-[11px] text-gray-500 -mt-1">Un appui ajoute 1 · appui long ou ⋯ : quantité, remise, dégustation</p>
      )}

      {/* Grille produits */}
      {filtered.length === 0 ? (
        <div className="text-center py-10 text-gray-500">
          <IconBox size={40} className="mx-auto mb-2 text-gray-400" />
          {produits.length === 0 ? (
            <>
              <p className="font-medium">Aucun article sélectionné</p>
              <p className="text-xs mt-1 text-gray-500">Admin → Salon pour configurer</p>
            </>
          ) : (
            <p className="font-medium">Aucun article ne correspond</p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {filtered.map(p => {
            const dispo = disponible(p)
            const ratio = p.stock_initial > 0 ? dispo / p.stock_initial : 1
            const niveau = niveauStock(dispo, p.seuil_alerte)
            const stockWarn = niveau === 'bas'
            const stockOut = niveau === 'epuise'
            const auPanier = p.stock_restant - dispo
            return (
              <div key={p.produit_id} className="relative">
              <button onClick={() => clicCarte(p)} disabled={stockOut}
                onPointerDown={e => debutAppui(e, p)} onPointerMove={bougeAppui}
                onPointerUp={finAppui} onPointerLeave={finAppui} onPointerCancel={finAppui}
                onContextMenu={e => menuCarte(e, p)}
                aria-label={stockOut ? `${p.nom} — épuisé` : undefined}
                className="w-full h-full flex flex-col bg-white rounded-2xl border border-gray-100 shadow-card p-3 text-left
                           select-none [-webkit-touch-callout:none]
                           active:scale-[0.97] active:shadow-none transition-all duration-150
                           hover:border-forest-200 hover:shadow-card-hover
                           disabled:opacity-50 disabled:active:scale-100 disabled:hover:border-gray-100">
                {!!p.has_photo && (
                  <img src={api.photoUrl('produits', p.produit_id, p.photo_updated)} alt="" draggable={false}
                    className="w-full h-24 object-cover rounded-xl mb-2" loading="lazy" />
                )}
                <div className="font-semibold text-sm text-gray-900 leading-snug mb-2 pr-6">{p.nom}</div>
                <div className="w-full mt-auto flex items-end justify-between">
                  <div>
                    <div className="text-forest-600 font-bold text-base">{p.prix.toFixed(2)} €</div>
                    {hasCarton(p) && (
                      <div className="text-[11px] text-gray-500 font-medium flex items-center gap-1">
                        <IconBox size={12} className="text-gray-500" />
                        ×{p.carton_taille} : {p.carton_prix.toFixed(2)} €
                      </div>
                    )}
                  </div>
                  <div className={`text-xs font-bold px-1.5 py-0.5 rounded-lg
                    ${stockOut ? 'bg-red-100 text-red-600' : stockWarn ? 'bg-orange-100 text-orange-600' : 'bg-forest-50 text-forest-600'}`}>
                    {stockOut ? 'Épuisé' : dispo}
                  </div>
                </div>
                <div className="w-full mt-2 h-1 bg-gray-100 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full transition-all
                    ${stockOut ? 'bg-red-400' : stockWarn ? 'bg-orange-400' : 'bg-forest-400'}`}
                    style={{ width: `${Math.max(0, Math.min(100, ratio * 100))}%` }} />
                </div>
              </button>
              {auPanier > 0 && (
                <span className="absolute -top-1.5 -left-1.5 min-w-[1.5rem] h-6 px-1.5 rounded-full bg-forest-600 text-white
                                 text-xs font-bold flex items-center justify-center shadow pointer-events-none"
                  title="Au panier">
                  {auPanier}
                </span>
              )}
              <button onClick={() => openModal(p)} disabled={stockOut}
                aria-label={`Options : ${p.nom}`} title="Quantité, remise, dégustation…"
                className="absolute top-1.5 right-1.5 w-8 h-8 rounded-full flex items-center justify-center
                           text-gray-500 bg-white/90 active:bg-gray-100 disabled:opacity-40">
                <IconMore size={18} />
              </button>
              </div>
            )
          })}
        </div>
      )}

      {/* Panier */}
      {panier.length > 0 && (
        <div ref={panierRef} className="card space-y-2 scroll-mt-[calc(env(safe-area-inset-top)+5rem)]">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-gray-800 flex items-center gap-2">
              <IconCart size={18} className="text-forest-500" />
              Panier
            </h3>
            <button onClick={viderPanier}
              className="text-xs text-gray-500 hover:text-red-500 underline py-1 px-1">
              Vider
            </button>
          </div>
          {panier.map((item, k) => (
            <div key={item.key} className="flex items-center justify-between py-1 border-b border-gray-100 last:border-0">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{item.produit.nom}</div>
                <div className="text-xs text-gray-500 flex items-center gap-1 flex-wrap">
                  <span className={`badge ${TYPES.find(t => t.key === item.type)?.color}`}>
                    {TYPES.find(t => t.key === item.type)?.label}
                  </span>
                  {item.unite === 'carton' && <span>carton{item.quantite > 1 ? 's' : ''} de {item.produit.carton_taille}</span>}
                  {quantiteModifiable(item) ? (
                    <span className="inline-flex items-center gap-1">
                      <button onClick={() => changerQuantite(item.key, -1)} disabled={item.quantite <= pas(item)}
                        aria-label={`Diminuer la quantité de ${item.produit.nom}`}
                        className="w-7 h-7 rounded-lg bg-gray-100 text-gray-600 flex items-center justify-center disabled:opacity-30">
                        <IconMinus size={14} strokeWidth={2.4} />
                      </button>
                      <span className="min-w-[1.5rem] text-center text-sm font-semibold text-gray-800">{item.quantite}</span>
                      <button onClick={() => changerQuantite(item.key, 1)} disabled={plusBloque(item)}
                        aria-label={`Augmenter la quantité de ${item.produit.nom}`}
                        className="w-7 h-7 rounded-lg bg-gray-100 text-gray-600 flex items-center justify-center disabled:opacity-30">
                        <IconPlus size={14} strokeWidth={2.4} />
                      </button>
                    </span>
                  ) : <span>× {item.quantite}</span>}
                  {remiseSaisie(item.remise) && (
                    <span className="badge bg-rose-100 text-rose-700">{libelleRemise(remiseSaisie(item.remise))}</span>
                  )}
                </div>
              </div>
              <div className="text-right ml-2 flex items-center gap-2">
                {item.type === 'normal' && (
                  calc && calc.lignes[k].remise_ligne > 0 ? (
                    <div className="text-sm leading-tight">
                      <div className="text-[11px] text-gray-500 line-through">{itemTotal(item).toFixed(2)} €</div>
                      <div className="font-semibold">{(calc.lignes[k].brut - calc.lignes[k].remise_ligne).toFixed(2)} €</div>
                    </div>
                  ) : (
                    <div className="font-semibold text-sm">{itemTotal(item).toFixed(2)} €</div>
                  )
                )}
                <button onClick={() => removeFromPanier(item.key)}
                  aria-label={`Retirer ${item.produit.nom} du panier`}
                  className="text-gray-400 hover:text-red-500 p-2 rounded-lg hover:bg-red-50 transition-colors">
                  <IconX size={16} strokeWidth={2.2} />
                </button>
              </div>
            </div>
          ))}

          {showPayment && (
            <div className="pt-2 space-y-3">
              {/* Mode de paiement */}
              <div>
                <p className="text-xs font-medium text-gray-600 mb-1">Mode de paiement</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {PAYS.map(({ key, label, Icon }) => (
                    <button key={key} onClick={() => { setModePaiement(key); setMixte({ especes: '', cb: '', cheque: '' }) }}
                      className={`flex flex-col items-center gap-1 py-2 text-xs rounded-xl font-medium border transition-colors
                        ${modePaiement === key
                          ? 'bg-forest-500 text-white border-forest-500'
                          : 'border-gray-200 text-gray-600 hover:border-forest-200'}`}>
                      <Icon size={18} />
                      {label}
                    </button>
                  ))}
                  <button onClick={() => { setModePaiement('Mixte'); setEspClient('') }}
                    className={`flex flex-col items-center gap-1 py-2 text-xs rounded-xl font-medium border transition-colors
                      ${modePaiement === 'Mixte'
                        ? 'bg-forest-500 text-white border-forest-500'
                        : 'border-gray-200 text-gray-600 hover:border-forest-200'}`}>
                    <IconSplit size={18} />
                    Mixte
                  </button>
                </div>
              </div>

              {/* Total + paiement */}
              <div className="bg-gray-50 rounded-xl p-3 space-y-2">
                {/* Remise sur tout le ticket */}
                {remiseTicket ? (
                  <div className="space-y-1">
                    <div className="flex justify-between text-sm text-gray-600">
                      <span>Sous-total</span>
                      <span>{sousTotal.toFixed(2)} €</span>
                    </div>
                    <p className="text-xs font-medium text-gray-600">Remise sur le ticket</p>
                    <RemiseInput id="remise-ticket" value={remiseTicket} onChange={setRemiseTicket}
                      base={sousTotal} quoi="du ticket" />
                  </div>
                ) : (
                  <button type="button" onClick={() => setRemiseTicket({ type: 'pct', valeur: '' })}
                    className="text-sm text-rose-600 font-medium inline-flex items-center gap-1 py-1">
                    <IconPlus size={14} strokeWidth={2.4} />
                    Remise sur le ticket
                  </button>
                )}
                <div className="flex justify-between font-bold text-lg">
                  <span>Total</span>
                  <span className="text-forest-600">{totalPanier.toFixed(2)} €</span>
                </div>
                {calc && (calc.remise_lignes > 0 || calc.remise_ticket > 0) && (
                  <p className="text-xs text-rose-600 text-right -mt-1.5">
                    dont {(calc.remise_lignes + calc.remise_ticket).toFixed(2)} € de remises
                  </p>
                )}

                {modePaiement === 'Especes' && (
                  <>
                    <div className="flex items-center gap-2">
                      <label htmlFor="esp-client" className="text-sm text-gray-600 whitespace-nowrap">Espèces client</label>
                      <div className="relative flex-1">
                        <input
                          id="esp-client"
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          className="input text-right pr-8"
                          placeholder="0.00"
                          value={espClient}
                          onChange={e => setEspClient(e.target.value)}
                        />
                        <span className="absolute right-3 top-3 text-gray-500 text-sm">€</span>
                      </div>
                    </div>
                    {/* Montants rapides : exact, puis arrondis / billets supérieurs */}
                    <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Montants rapides">
                      {[{ v: totalPanier, label: 'Exact' }, ...suggestionsEspeces(totalPanier).map(v => ({ v, label: `${v} €` }))]
                        .map(({ v, label }) => {
                          const actif = espClient !== '' && Math.abs(espRemis - v) < 0.005
                          return (
                            <button key={label} type="button" onClick={() => setEspClient(v.toFixed(2))}
                              aria-pressed={actif}
                              className={`py-2 rounded-xl text-sm font-semibold border transition-colors
                                ${actif
                                  ? 'bg-forest-500 text-white border-forest-500'
                                  : 'bg-white border-gray-200 text-gray-700 active:bg-gray-100'}`}>
                              {label}
                            </button>
                          )
                        })}
                    </div>
                    {renduMonnaie !== null && (
                      <div className="flex justify-between font-bold text-base rounded-lg px-2 py-1 bg-green-50 text-green-700">
                        <span>Rendu monnaie</span>
                        <span>{renduMonnaie.toFixed(2)} €</span>
                      </div>
                    )}
                  </>
                )}

                {modePaiement === 'Mixte' && (
                  <div className="space-y-2">
                    {MIXTE_FIELDS.map(({ key, label, Icon }) => (
                      <div key={key} className="flex items-center gap-2">
                        <label htmlFor={`mixte-${key}`}
                          className="text-sm text-gray-600 w-28 shrink-0 flex items-center gap-1.5">
                          <Icon size={15} className="text-gray-500" />
                          {label}
                        </label>
                        <div className="relative flex-1">
                          <input
                            id={`mixte-${key}`}
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            className="input text-right pr-8"
                            placeholder="0.00"
                            value={mixte[key]}
                            onChange={e => setMixte(m => ({ ...m, [key]: e.target.value }))}
                          />
                          <span className="absolute right-3 top-3 text-gray-500 text-sm">€</span>
                        </div>
                      </div>
                    ))}
                    <div className={`flex justify-between text-sm font-semibold rounded-lg px-2 py-1
                      ${Math.abs(ecartMixte) < 0.01 ? 'bg-green-50 text-green-700'
                        : ecartMixte > 0 ? 'bg-orange-50 text-orange-600' : 'bg-red-50 text-red-600'}`}>
                      <span>{ecartMixte < -0.005 ? 'Trop-perçu' : 'Reste à répartir'}</span>
                      <span>{Math.abs(ecartMixte).toFixed(2)} €</span>
                    </div>
                  </div>
                )}
              </div>

              <button onClick={valider} disabled={sending}
                className="btn-primary w-full text-base">
                {sending ? 'Enregistrement…' : 'Valider la vente'}
              </button>
            </div>
          )}

          {!showPayment && (
            <button onClick={valider} disabled={sending}
              className="btn-primary w-full text-base mt-2">
              {sending ? 'Enregistrement…' : 'Valider la vente'}
            </button>
          )}
        </div>
      )}

      {/* Panier hors de l'écran : total et accès au paiement toujours sous la main */}
      {panier.length > 0 && !panierVisible && (
        <div className="fixed inset-x-0 z-20 max-w-lg mx-auto px-3 pointer-events-none
                        bottom-[calc(env(safe-area-inset-bottom)+4.25rem)]">
          <button onClick={() => panierRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            aria-label={`Voir le panier : ${nbArticles}, ${totalPanier.toFixed(2)} €`}
            className="pointer-events-auto w-full flex items-center gap-2.5 rounded-2xl bg-forest-700 text-white
                       px-4 py-3 shadow-lg active:bg-forest-800 transition-colors
                       focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-400">
            <IconCart size={20} className="shrink-0" />
            <span className="text-sm font-medium">{nbArticles}</span>
            <span className="ml-auto font-bold tabular-nums whitespace-nowrap">{totalPanier.toFixed(2)} €</span>
            <IconChevronDown size={18} className="shrink-0" />
          </button>
        </div>
      )}

      {/* Messages brefs, hors du flux */}
      <div aria-live="polite">
        {flash && (
          <div className="fixed top-[calc(env(safe-area-inset-top)+4.5rem)] inset-x-4 max-w-md mx-auto bg-gray-800 text-white py-3 rounded-xl z-50
                          font-medium shadow-lg flex items-center justify-center gap-2">
            <IconCheck size={18} className="text-green-400" />
            {flash}
          </div>
        )}
      </div>
      <div aria-live="assertive">
        {flashError && (
          <div className="fixed top-[calc(env(safe-area-inset-top)+4.5rem)] inset-x-4 max-w-md mx-auto bg-red-600 text-white text-center py-3 rounded-xl z-50 font-medium shadow-lg">
            {flashError}
          </div>
        )}
      </div>

      {/* Modal ajout produit */}
      {modal && (
        <Sheet onClose={() => setModal(null)} className="max-h-[92vh] overflow-y-auto">
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3">
              {!!modal.produit.has_photo && (
                <img src={api.photoUrl('produits', modal.produit.produit_id, modal.produit.photo_updated)} alt=""
                  className="w-14 h-14 rounded-xl object-cover shrink-0" />
              )}
              <div>
                <h3 className="font-bold text-gray-900">{modal.produit.nom}</h3>
                <p className="text-forest-600 font-semibold">
                  {modal.unite === 'carton'
                    ? `${modal.produit.carton_prix.toFixed(2)} € le carton de ${modal.produit.carton_taille}`
                    : `${modal.produit.prix.toFixed(2)} €`}
                </p>
              </div>
            </div>
            <button onClick={() => setModal(null)} aria-label="Fermer"
              className="text-gray-500 p-1"><IconX size={20} /></button>
          </div>

          {/* Type */}
          <div>
            <p className="text-sm font-medium text-gray-600 mb-2">Type</p>
            <div className="flex gap-2">
              {TYPES.map(t => (
                <button key={t.key} onClick={() => setType(t.key)}
                  className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-colors
                    ${modal.type === t.key ? t.color + ' border-transparent' : 'border-gray-200 text-gray-600'}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Unité (si le produit a un carton, vente normale uniquement) */}
          {modal.type === 'normal' && hasCarton(modal.produit) && (
            <div>
              <p className="text-sm font-medium text-gray-600 mb-2">Unité</p>
              <div className="flex gap-2">
                {/* 'bouteille' est la valeur historique en base ; l'étiquette affichée est neutre */}
                <button onClick={() => setUnite('bouteille')}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium border transition-colors
                    ${modal.unite === 'bouteille' ? 'bg-forest-500 text-white border-transparent' : 'border-gray-200 text-gray-600'}`}>
                  <IconTag size={16} className="shrink-0" />
                  <span className="text-left leading-tight">Unité<span className="block font-semibold whitespace-nowrap">{modal.produit.prix.toFixed(2)} €</span></span>
                </button>
                <button onClick={() => setUnite('carton')}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium border transition-colors
                    ${modal.unite === 'carton' ? 'bg-forest-500 text-white border-transparent' : 'border-gray-200 text-gray-600'}`}>
                  <IconBox size={16} className="shrink-0" />
                  <span className="text-left leading-tight">Carton de {modal.produit.carton_taille}<span className="block font-semibold whitespace-nowrap">{modal.produit.carton_prix.toFixed(2)} €</span></span>
                </button>
              </div>
            </div>
          )}

          {/* Quantité */}
          <div>
            <p className="text-sm font-medium text-gray-600 mb-2">
              Quantité{modal.unite === 'carton' ? ' (cartons)' : ''}
            </p>
            <div className="flex items-center gap-4">
              <button onClick={() => stepQuantite(-1)} aria-label="Diminuer la quantité"
                className="w-12 h-12 rounded-xl bg-gray-100 text-gray-600 active:bg-gray-200
                           flex items-center justify-center transition-colors">
                <IconMinus size={22} strokeWidth={2.4} />
              </button>
              <span className="text-3xl font-bold text-gray-900 w-16 text-center">{modal.quantite}</span>
              <button onClick={() => stepQuantite(1)} aria-label="Augmenter la quantité"
                disabled={modalPlusBloque}
                className="w-12 h-12 rounded-xl bg-gray-100 text-gray-600 active:bg-gray-200
                           flex items-center justify-center transition-colors disabled:opacity-40">
                <IconPlus size={22} strokeWidth={2.4} />
              </button>
              {modal.type === 'normal' && (
                <span className="text-lg font-semibold text-forest-600 whitespace-nowrap">
                  = {round2(itemTotal(modal) - modalRemise.montant).toFixed(2)} €
                </span>
              )}
            </div>
            {modal.unite === 'carton' && (
              <p className="text-xs text-gray-500 mt-1">
                Décompte du stock : {modal.quantite * modal.produit.carton_taille} unités
              </p>
            )}
            {modal.type !== 'normal' && (
              <p className="text-xs text-gray-500 mt-1">
                {modal.type === 'degustation' ? 'Nombre d\'unités ouvertes (par 0,5)' : 'Nombre d\'unités offertes'}
              </p>
            )}
          </div>

          {modal.type === 'normal' && (
            <div>
              <p className="text-sm font-medium text-gray-600 mb-2">Remise</p>
              <RemiseInput id="remise-ligne" value={modal.remise}
                onChange={remise => setModal(m => ({ ...m, remise }))} base={itemTotal(modal)} />
            </div>
          )}

          {modalTrop && (
            <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">
              Stock insuffisant : {modalDispo > 0 ? `${modalDispo} unité${modalDispo > 1 ? 's' : ''} disponible${modalDispo > 1 ? 's' : ''}` : 'plus aucune unité disponible'}
              {panier.some(i => i.produit.produit_id === modal.produit.produit_id) ? ' (panier déduit)' : ''}.
            </p>
          )}

          <button onClick={addToPanier} disabled={modalTrop || !!modalRemise.erreur} className="btn-primary w-full text-base">
            Ajouter au panier
          </button>
        </Sheet>
      )}

      {recu && (
        <Recu salonId={salon.id} ticketId={recu} onClose={() => setRecu(null)}
          onAnnule={() => { setDernierTicket(null); loadProduits() }} />
      )}
    </div>
  )
}
