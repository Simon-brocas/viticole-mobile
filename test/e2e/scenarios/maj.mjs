// Version affichée et recherche de mise à jour (service worker)
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { RACINE, pageAvecBase, connecter } from '../outils.mjs'
import { baseTva } from '../bases.mjs'

export const titre = 'Version et mises à jour'

export default async function ({ browser, url, check }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
  const page = await pageAvecBase(ctx, url, baseTva())
  await page.clock.install() // pour simuler le temps passé en arrière-plan
  await connecter(page, url, 'Salon des vins')
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 })
  await page.goto(url + 'admin')
  await page.getByRole('button', { name: 'Données' }).click()
  const carte = page.locator('.card').filter({ hasText: 'Version de l’app' })
  const texte = await carte.innerText()
  const version = texte.match(/Version du .*/)?.[0]
  check(/Version du \d{1,2} \S+ 20\d\d à \d\d:\d\d · [0-9a-f]{7}/.test(version), `version affichée (${version})`)
  const bouton = carte.getByRole('button', { name: 'Rechercher une mise à jour' })
  const etat = carte.getByRole('status')

  await bouton.click()
  await etat.filter({ hasText: 'L’app est à jour.' }).waitFor()
  check(/Dernière vérification à \d\d:\d\d/.test(await carte.innerText()), 'à jour, heure de vérification affichée')

  await ctx.setOffline(true)
  await bouton.click()
  check((await etat.innerText()).includes('Pas de connexion internet'), 'hors ligne : message clair')
  await ctx.setOffline(false)

  // Nouvelle version publiée : le service worker change, l'app l'installe et se recharge
  const fichierSw = join(RACINE, 'build', 'sw.js')
  const sw = readFileSync(fichierSw, 'utf8')
  try {
    writeFileSync(fichierSw, `${sw}\n// nouvelle version ${Date.now()}\n`)
    await page.evaluate(() => { window.__avantMaj = true })
    const recharge = page.waitForEvent('load', { timeout: 15000 })
    await bouton.click()
    await etat.filter({ hasText: 'Nouvelle version trouvée' }).waitFor()
    check(true, 'nouvelle version détectée')
    await recharge
    check(await page.evaluate(() => window.__avantMaj === undefined), 'l’app s’est rechargée sur la nouvelle version')

    // App laissée en arrière-plan puis ressortie (sans redémarrer) : elle cherche seule
    await page.getByRole('button', { name: 'Données' }).waitFor()
    writeFileSync(fichierSw, `${sw}\n// version suivante ${Date.now()}\n`)
    await page.evaluate(() => { window.__avantMaj = true })
    const recharge2 = page.waitForEvent('load', { timeout: 15000 })
    const retour = etatVisible => page.evaluate(v => {
      Object.defineProperty(document, 'visibilityState', { value: v, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }, etatVisible)
    await retour('hidden')
    await page.clock.fastForward('02:00')
    await retour('visible')
    await recharge2
    check(await page.evaluate(() => window.__avantMaj === undefined), 'retour au premier plan : nouvelle version trouvée seule, app rechargée')
  } finally {
    writeFileSync(fichierSw, sw)
  }
  await ctx.close()
}
