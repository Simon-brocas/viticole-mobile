// Tableau de bord : chiffres clés, meilleures ventes, heures et jours, dégustations et offerts
import { pageAvecBase, connecter } from '../outils.mjs'
import { baseBilan } from '../bases.mjs'

export const titre = 'Tableau de bord'

export default async function ({ browser, url, check }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
  const page = await pageAvecBase(ctx, url, baseBilan())
  await connecter(page, url, 'Salon des vins')
  await page.getByRole('link', { name: 'Bilan' }).click()
  const cles = page.getByRole('list', { name: 'Chiffres clés' }).or(page.locator('dl[aria-label="Chiffres clés"]'))
  await cles.waitFor()
  const k = (await cles.innerText()).replace(/\s+/g, ' ')
  // CA : 20 + (30 + 6) + 15 + 15 = 86 ; 4 tickets ; ticket moyen 21.50 ; (2 + 4 + 1 + 5) / 4 = 3
  check(k.includes("Chiffre d'affaires 86.00 €") && k.includes('Tickets 4') && k.includes('Ticket moyen 21.50 €') &&
    k.includes('Articles par ticket 3'), `chiffres clés (${k})`)

  const meilleures = page.getByRole('region', { name: 'Meilleures ventes' })
  const noms = async () => (await meilleures.locator('ol > li').allInnerTexts()).map(t => t.split('\n')[0].replace(/^\d+\.\s*/, '').trim()).join()
  check(await noms() === 'Crémant de Loire,Jus de raisin,Chinon rouge', `classées par CA : Crémant 45, Jus 21, Chinon 20 (${await noms()})`)
  await meilleures.getByRole('button', { name: 'Quantité' }).click()
  check(await noms() === 'Jus de raisin,Crémant de Loire,Chinon rouge', 'classées par quantité : Jus 7, Crémant 3, Chinon 2')

  const heures = page.getByRole('region', { name: 'Ventes par heure' })
  check((await heures.innerText()).includes('Heure la plus forte : 16h–17h · 51.00 € · 2 tickets'), 'heure la plus forte : 16h–17h, 51.00 €')
  check((await heures.getByRole('img').getAttribute('aria-label')).startsWith('10h–11h : 20.00 €, 11h–12h : 15.00 €, 12h–13h : 0.00 €'),
    'graphique décrit pour les lecteurs d’écran, creux compris')
  const jours = await page.getByRole('region', { name: 'Par jour' }).innerText()
  check(jours.includes('56.00 €') && jours.includes('30.00 €'), 'par jour : 56.00 hier, 30.00 aujourd’hui')
  const gratuits = await page.getByRole('region', { name: 'Dégustations et offerts' }).innerText()
  check(gratuits.includes('10.00 €') && gratuits.includes('6.00 €') && gratuits.includes('Valeur au prix de vente : 16.00 €, soit 18,6 %'),
    'dégustations 10.00 + offerts 6.00 = 16.00, soit 18,6 % du CA')

  // Une seule journée : aujourd'hui
  await page.getByLabel('Période').selectOption({ index: 1 })
  await page.waitForFunction(() => document.querySelector('dl[aria-label="Chiffres clés"]')?.innerText.includes('30.00'))
  check(await page.getByRole('region', { name: 'Par jour' }).count() === 0 &&
    (await page.getByRole('region', { name: 'Ventes par heure' }).innerText()).includes('11h–12h · 15.00 €'),
    'aujourd’hui : 30.00 €, pas de « par jour », ex-aequo 11h et 16h → la plus tôt')

  // Salon sans vente
  await page.goto(url + 'salons')
  await page.getByText('Salon vide', { exact: true }).click()
  await page.getByRole('link', { name: 'Bilan' }).click()
  await page.getByText('Aucune vente pour ce salon').waitFor()
  check(true, 'salon sans vente : message')
  await ctx.close()
}
