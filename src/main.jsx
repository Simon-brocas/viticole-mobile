import React from 'react'
import ReactDOM from 'react-dom/client'
import { demarrerMisesAJour } from './maj'
import App from './App'
import EcranDemarrage from './components/EcranDemarrage'
import { initDatabase, mettreEnPause, sauvegardeSaine, remplacerBaseIllisible } from './db/database'
import { prendreVerrou, reprendreIci, repriseDemandee } from './verrou'
import { libelleSauvegarde } from './utils/sauvegarde'
import './index.css'

// Service worker PWA : précache l'app entière, mise à jour automatique (voir maj.js)
demarrerMisesAJour()

const root = ReactDOM.createRoot(document.getElementById('root'))
const recharger = () => window.location.reload()

/** L'app vient d'être ouverte dans une autre page : celle-ci ne doit plus rien écrire. */
function surPerte() {
  mettreEnPause()
  root.render(
    <EcranDemarrage titre="Zeste est ouvert ailleurs" action="Utiliser ici" onAction={reprendreIci}>
      L’app a été ouverte dans une autre fenêtre de ce téléphone. Cette page est en pause pour protéger vos ventes.
    </EcranDemarrage>
  )
}

async function demarrer(forcer) {
  if (!await prendreVerrou({ forcer, surPerte })) {
    root.render(
      <EcranDemarrage titre="Zeste est déjà ouvert" action="Utiliser ici" onAction={() => demarrer(true)}>
        L’app est ouverte dans une autre fenêtre de ce téléphone. Une seule peut servir à la fois, pour ne perdre aucune vente.
      </EcranDemarrage>
    )
    return
  }
  try {
    // La base SQLite locale doit être prête avant le premier rendu
    await initDatabase()
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    )
  } catch (err) {
    console.error(err)
    await ecranErreur(err)
  }
}

async function ecranErreur(err) {
  const cle = err.baseIllisible ? await sauvegardeSaine().catch(() => null) : null
  if (cle) {
    const restaurer = () => remplacerBaseIllisible(cle).then(recharger, ecranErreur)
    root.render(
      <EcranDemarrage titre="La base de données est illisible" action={`Restaurer la sauvegarde du ${libelleSauvegarde(cle)}`}
        onAction={restaurer}>
        Une sauvegarde automatique est disponible. Les ventes faites après cette sauvegarde ne s’y trouvent pas.
      </EcranDemarrage>
    )
    return
  }
  root.render(
    <EcranDemarrage titre="Impossible d’ouvrir la base de données" action="Recharger" onAction={recharger}>
      Vérifiez que le navigateur autorise le stockage local
      (la navigation privée peut le bloquer), puis rechargez la page.
    </EcranDemarrage>
  )
}

demarrer(repriseDemandee())
