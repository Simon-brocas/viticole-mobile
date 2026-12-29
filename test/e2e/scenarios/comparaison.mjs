// Comparaison des salons : classement par CA, par jour, par ticket moyen
import { pageAvecBase, connecter } from '../outils.mjs'
import { baseComparaison } from '../bases.mjs'

export const titre = 'Comparaison des salons'

export default async function ({ browser, url, check }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
  const page = await pageAvecBase(ctx, url, baseComparaison())
  await connecter(page, url, 'Marché de Tours')
  await page.getByRole('link', { name: 'Bilan' }).click()
  await page.getByRole('button', { name: 'Comparer les salons' }).click()
  const cartes = page.getByRole('list', { name: 'Salons classés' }).getByRole('listitem')
  await cartes.first().waitFor()
  const textes = async () => (await cartes.allInnerTexts()).map(t => t.replace(/\s+/g, ' '))
  const choisir = nom => page.getByRole('button', { name: nom, exact: true }).click()

  let [a, b, ...reste] = await textes()
  check(reste.length === 0, 'deux salons : ni le salon vide, ni le salon supprimé')
  check(a.startsWith('1. Salon de Paris') && a.includes('200.00 €') && a.includes('CA par jour 100.00 €') &&
    a.includes('Ticket moyen 50.00 €') && a.includes('Tickets 4') && a.includes('2 jours de vente · 20 articles · n°1 : Chinon rouge'),
  `CA total : Paris premier (${a})`)
  check(b.includes('150.00 €') && b.includes('Salon ouvert') && b.includes('1 jour de vente') &&
    b.includes('dégustations et offerts : 10.00 €'), `Tours : un jour de vente, l’offert du lendemain ne compte pas comme jour (${b})`)

  await choisir('CA par jour')
  ;[a, b] = await textes()
  check(a.startsWith('1. Marché de Tours') && b.includes('100.00 €'), 'CA par jour : Tours (150) devant Paris (100)')
  await choisir('Ticket moyen')
  ;[a] = await textes()
  check(a.startsWith('1. Marché de Tours') && a.includes('150.00 €'), 'ticket moyen : Tours (150) devant Paris (50)')

  await choisir('Ce salon')
  await page.getByText('Tableau de bord').waitFor()
  check(true, 'retour au bilan du salon ouvert')
  await ctx.close()
}
