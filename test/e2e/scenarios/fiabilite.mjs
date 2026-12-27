// Données : enregistrement impossible, app ouverte deux fois, base abîmée, import, remise orpheline, fond manquant
import { writeFileSync } from 'fs'
import { join } from 'path'
import { baseFiabilite, baseUnGeste } from '../bases.mjs'
import { pageAvecBase, connecter, lireIdb } from '../outils.mjs'

export const titre = 'Fiabilité des données'

const vu = (loc, timeout = 5000) => loc.first().waitFor({ timeout }).then(() => true, () => false)

export default async function ({ browser, url, check, dossier }) {
  const options = { viewport: { width: 390, height: 844 }, locale: 'fr-FR', serviceWorkers: 'block' }

  // ── Stockage plein pendant une vente ──────────────────────────────────────
  let ctx = await browser.newContext(options)
  let page = await pageAvecBase(ctx, url, baseFiabilite())
  await connecter(page, url, 'Foire')
  // Comme un quota dépassé : la transaction est abandonnée au moment d'écrire la base
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    window.__plein = true
    IDBObjectStore.prototype.put = function (...a) {
      const r = put.apply(this, a)
      if (window.__plein && this.name === 'sqlite') this.transaction.abort()
      return r
    }
  })
  await page.getByRole('button', { name: /^Rouge/ }).click()
  await page.getByRole('button', { name: 'Exact' }).click()
  await page.getByRole('button', { name: 'Valider la vente' }).click()
  check(await vu(page.getByText(/Enregistrement impossible/)), 'stockage plein : vente refusée avec un message, sans rester bloquée')
  check(await page.getByText('Panier', { exact: true }).isVisible(), 'stockage plein : panier conservé')
  await page.evaluate(() => { window.__plein = false })
  await page.getByRole('button', { name: 'Valider la vente' }).click({ timeout: 5000 }).catch(() => {})
  check(await vu(page.getByText(/Ticket n°1 enregistré/)), 'nouvel essai : ticket n°1 (la vente refusée n’a pas compté)')
  await page.getByRole('link', { name: 'Récap' }).click()
  check(await vu(page.getByText(/Total des ventes • 1 article$/)), 'une seule vente enregistrée')

  // ── Remise sur le ticket, puis plus aucune ligne payante ──────────────────
  await page.getByRole('link', { name: 'Vente' }).click()
  await page.getByRole('button', { name: /^Rouge/ }).click()
  await page.getByRole('button', { name: 'Options : Blanc' }).click()
  await page.getByRole('button', { name: 'Dégustation', exact: true }).click()
  await page.getByRole('button', { name: 'Ajouter au panier' }).click()
  await page.getByRole('button', { name: 'Remise sur le ticket' }).click()
  await page.fill('#remise-ticket', '10')
  await page.getByRole('button', { name: 'Retirer Rouge du panier' }).click()
  await page.getByRole('button', { name: 'Valider la vente' }).click()
  check(await vu(page.getByText(/Ticket n°2 enregistré/)), 'dégustation seule validée malgré une remise ticket saisie avant')

  // ── Espèces encaissées un jour sans fond de caisse ────────────────────────
  await page.getByRole('link', { name: 'Caisse' }).click()
  check(await vu(page.getByText(/sans fond de caisse/)), 'jour avec espèces mais sans fond : signalé')
  await page.getByRole('button', { name: /Saisir le fond du/ }).first().click({ timeout: 3000 }).catch(() => {})
  await page.getByRole('button', { name: 'Enregistrer' }).click({ timeout: 3000 }).catch(() => {})
  check(await vu(page.getByRole('button', { name: 'Compter la caisse' })), 'fond saisi : la caisse du jour peut être comptée')
  check(await page.getByText(/sans fond de caisse/).count() === 0, 'signalement retiré')

  // ── Import : fichier inutilisable, puis import réel ───────────────────────
  await page.getByRole('link', { name: 'Vente' }).click()
  await page.getByRole('button', { name: /^Rouge/ }).click()
  const importer = async (nom, bytes) => {
    const f = join(dossier, nom)
    writeFileSync(f, bytes)
    await page.getByRole('link', { name: 'Administration' }).click()
    await page.getByRole('button', { name: 'Données' }).click()
    await page.setInputFiles('input[type=file]', f)
    await page.getByRole('button', { name: 'Importer', exact: true }).click()
  }
  await importer('incompatible.db', baseFiabilite({ incompatible: true }))
  check(await vu(page.getByRole('alert')), 'base incompatible : import refusé')
  await page.getByRole('link', { name: 'Récap' }).click()
  check(await vu(page.getByText(/Total des ventes • 1 article$/)), 'import refusé : les données actuelles sont intactes')
  await importer('autre.db', baseUnGeste())
  await vu(page.getByText('Choisir un salon'))
  check(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('panier:')).length) === 0,
    'import : panier en cours de l’ancienne base effacé')

  // ── App ouverte deux fois sur le même téléphone ───────────────────────────
  const page2 = await ctx.newPage()
  await page2.goto(url)
  check(await vu(page2.getByText('Zeste est déjà ouvert')), 'deuxième onglet : prévenu, la base n’est pas ouverte deux fois')
  await page2.getByRole('button', { name: 'Utiliser ici' }).click({ timeout: 3000 }).catch(() => {})
  check(await vu(page2.getByText('Choisir un salon')), '« Utiliser ici » ouvre l’app dans cet onglet')
  check(await vu(page.getByText('Zeste est ouvert ailleurs')), 'le premier onglet se met en pause')
  await page2.close()
  await page.getByRole('button', { name: 'Utiliser ici' }).click({ timeout: 3000 }).catch(() => {})
  check(await vu(page.getByText('Choisir un salon')), 'retour au premier onglet possible')
  await ctx.close()

  // ── Base abîmée à l'ouverture ─────────────────────────────────────────────
  ctx = await browser.newContext(options)
  page = await pageAvecBase(ctx, url, baseFiabilite())
  await connecter(page, url, 'Foire') // crée une sauvegarde saine
  await page.evaluate(async () => {
    const d = await new Promise(res => { const r = indexedDB.open('viticole'); r.onsuccess = () => res(r.result) })
    await new Promise(res => {
      const tx = d.transaction('sqlite', 'readwrite')
      tx.objectStore('sqlite').put(new Uint8Array(4096).fill(7), 'main')
      tx.oncomplete = res
    })
    d.close()
  })
  await page.reload()
  check(await vu(page.getByRole('button', { name: /Restaurer la sauvegarde/ })), 'base abîmée : restauration proposée')
  await page.getByRole('button', { name: /Restaurer la sauvegarde/ }).click({ timeout: 3000 }).catch(() => {})
  check(await vu(page.getByText('Rouge')), 'sauvegarde restaurée : l’app s’ouvre avec les articles')
  check((await lireIdb(page)).main.length > 4096, 'base saine réenregistrée')
  await ctx.close()
}
