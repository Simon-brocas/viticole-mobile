// Ajout en un geste : appui = +1, appui long = fenêtre complète, quantité modifiable dans le panier
import { pageAvecBase, connecter } from '../outils.mjs'
import { baseUnGeste } from '../bases.mjs'

export const titre = 'Ajout en un geste'

export default async function ({ browser, url, check }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
  const page = await pageAvecBase(ctx, url, baseUnGeste())
  await connecter(page, url, 'Salon des vins')
  const chinon = page.getByRole('button', { name: /^Chinon rouge/ })
  const jus = page.getByRole('button', { name: /^Jus de raisin/ })
  const panier = page.locator('.card').filter({ hasText: 'Panier' })
  const moins = nom => page.getByRole('button', { name: `Diminuer la quantité de ${nom}` })
  const plus = nom => page.getByRole('button', { name: `Augmenter la quantité de ${nom}` })
  const total = async () => (await panier.innerText()).match(/Total\s+([\d.]+) €/)?.[1]

  // Un appui = 1 unité, un deuxième appui s'ajoute à la même ligne
  await chinon.click()
  await panier.waitFor()
  check(await page.getByRole('dialog').count() === 0 && await total() === '9.90', 'un appui : 1 au panier, sans fenêtre')
  await chinon.click()
  check(await moins('Chinon rouge').count() === 1 && await total() === '19.80', 'deuxième appui : même ligne, 2 × 9.90')
  check(await page.locator('.grid > div').filter({ hasText: 'Chinon rouge' }).locator('[title="Au panier"]').innerText() === '2',
    'pastille « 2 » sur la carte')
  check((await page.locator('[aria-live="polite"].sr-only').innerText()) === 'Chinon rouge ajouté au panier', 'ajout annoncé au lecteur d’écran')

  // Quantité dans le panier, dans la limite du stock (3)
  await plus('Chinon rouge').click()
  check(await total() === '29.70' && await plus('Chinon rouge').isDisabled(), 'panier : + jusqu’au stock (3), puis bloqué')
  check(await page.getByRole('button', { name: /Chinon rouge — épuisé/ }).isDisabled(), 'carte épuisée (panier déduit)')
  await moins('Chinon rouge').click()
  await moins('Chinon rouge').click()
  check(await total() === '9.90' && await moins('Chinon rouge').isDisabled(), 'panier : − jusqu’à 1, puis bloqué')

  // Appui long : fenêtre complète, rien d'ajouté
  const boite = await jus.boundingBox()
  await page.mouse.move(boite.x + boite.width / 2, boite.y + boite.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(700)
  await page.mouse.up()
  const sheet = page.getByRole('dialog').last()
  await sheet.getByRole('button', { name: 'Ajouter au panier' }).waitFor()
  check((await sheet.innerText()).includes('Jus de raisin') && await moins('Jus de raisin').count() === 0,
    'appui long : fenêtre du jus ouverte, rien ajouté')
  await sheet.getByRole('button', { name: '€', exact: true }).click()
  await sheet.getByLabel('Remise en euros').fill('0,50')
  await sheet.getByRole('button', { name: 'Ajouter au panier' }).click()
  check(await moins('Jus de raisin').count() === 0 && (await panier.innerText()).includes('× 1'),
    'ligne avec remise en € : quantité figée')
  await jus.click()
  check(await moins('Jus de raisin').count() === 1 && await total() === '16.40',
    'appui sur le jus : nouvelle ligne simple, à côté de la ligne remisée (9.90 + 3.00 + 3.50)')

  // Clic droit (ordinateur) : fenêtre complète aussi
  await chinon.click({ button: 'right' })
  await sheet.getByRole('button', { name: 'Ajouter au panier' }).waitFor()
  check(await total() === '16.40', 'clic droit : fenêtre ouverte, rien ajouté')
  await sheet.getByRole('button', { name: 'Fermer' }).click()

  // Bouton « ⋯ » : même fenêtre, sans appui long
  await page.getByRole('button', { name: 'Options : Chinon rouge' }).click()
  await sheet.getByRole('button', { name: 'Ajouter au panier' }).waitFor()
  check(true, 'bouton « ⋯ » : fenêtre complète')
  await sheet.getByRole('button', { name: 'Fermer' }).click()

  await page.getByRole('button', { name: 'CB' }).click()
  await page.getByRole('button', { name: 'Valider la vente' }).click()
  await page.getByText('Ticket n°1 enregistré').first().waitFor()
  check(true, 'vente validée : ticket n°1')
  await ctx.close()
}
