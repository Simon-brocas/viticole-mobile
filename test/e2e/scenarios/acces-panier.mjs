// Barre « voir le panier » quand le panier est sous l'écran ; chaque onglet s'ouvre en haut
import { pageAvecBase, connecter } from '../outils.mjs'
import { baseCategories } from '../bases.mjs'

export const titre = 'Accès au panier et position des écrans'

export default async function ({ browser, url, check }) {
  // Écran court : cinq articles suffisent à pousser le panier hors de la vue
  const ctx = await browser.newContext({ viewport: { width: 360, height: 480 }, locale: 'fr-FR' })
  const page = await pageAvecBase(ctx, url, baseCategories())
  await connecter(page, url, 'Salon des vins')
  const barre = page.getByRole('button', { name: /^Voir le panier/ })
  const valider = page.getByRole('button', { name: 'Valider la vente' })
  const chinon = page.getByRole('button', { name: /^Chinon rouge/ })

  await chinon.waitFor()
  check(await barre.count() === 0, 'panier vide : pas de barre')
  await chinon.click()
  await barre.waitFor()
  check(await barre.getAttribute('aria-label') === 'Voir le panier : 1 article, 9.90 €', 'un article : barre avec le nombre et le total')
  await chinon.click()
  check(await barre.getAttribute('aria-label') === 'Voir le panier : 2 articles, 19.80 €', 'deuxième article : total à jour')

  await barre.click()
  await barre.waitFor({ state: 'detached' })
  const titrePanier = page.getByRole('heading', { name: 'Panier' })
  const enTete = await page.locator('header').boundingBox()
  await page.waitForFunction(() => new Promise(r => { const y = scrollY; setTimeout(() => r(scrollY === y), 150) }))
  const y = (await titrePanier.boundingBox()).y
  check(y >= enTete.height && y < 480, 'appui sur la barre : panier affiché sous l’en-tête, barre retirée')

  // Changer d'onglet depuis le bas de la page : l'écran suivant s'ouvre en haut
  await valider.scrollIntoViewIfNeeded()
  check(await page.evaluate(() => scrollY) > 0, 'écran de vente défilé vers le bas')
  await page.getByRole('link', { name: 'Stocks' }).click()
  await page.getByText('Stocks — Salon des vins').waitFor()
  check(await page.evaluate(() => scrollY) === 0, 'onglet Stocks ouvert en haut')

  // Retour à la vente : panier conservé, la barre revient puis disparaît une fois le panier vidé
  await page.getByRole('link', { name: 'Vente' }).click()
  await barre.waitFor()
  check(true, 'retour à la vente : barre de nouveau visible')
  await barre.click()
  await page.getByRole('button', { name: 'Vider' }).click()
  await page.evaluate(() => scrollTo(0, 0))
  check(await barre.count() === 0, 'panier vidé : plus de barre')
  await ctx.close()
}
