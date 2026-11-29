// Rappel d'export de la base : ventes d'hier jamais exportées, dernier jour du salon
import { pageAvecBase, connecter } from '../outils.mjs'
import { baseExport } from '../bases.mjs'

export const titre = 'Rappel d’export en fin de salon'

export default async function ({ browser, url, check }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR', acceptDownloads: true })
  const page = await pageAvecBase(ctx, url, baseExport())
  await connecter(page, url, 'Salon des vins')
  const rappel = page.getByRole('region', { name: 'Rappel d\'export' })
  const hier = new Date(Date.now() - 864e5)
  const jjmm = `${String(hier.getDate()).padStart(2, '0')}/${String(hier.getMonth() + 1).padStart(2, '0')}`

  // Écran de vente : ventes d'hier jamais exportées
  await rappel.waitFor()
  check((await rappel.innerText()).includes(`Les ventes du ${jjmm} ne sont enregistrées que sur ce téléphone.`),
    `vente : rappel des ventes du ${jjmm}`)
  await rappel.getByRole('button', { name: 'Plus tard' }).click()
  check(await rappel.count() === 0, '« Plus tard » : rappel masqué')
  await page.reload()
  await page.getByLabel('Rechercher un article').waitFor()
  await page.waitForTimeout(300)
  check(await rappel.count() === 0, 'rappel reporté jusqu’à demain (après rechargement)')

  // Récap : dernier jour du salon
  await page.getByRole('link', { name: 'Récap' }).click()
  await rappel.waitFor()
  check((await rappel.innerText()).includes('Dernier jour du salon : exportez la base avant de partir (1 ligne de vente'),
    'Récap : « Dernier jour du salon »')

  // Feuille de partage annulée : rien n'est compté comme exporté
  await page.evaluate(() => {
    navigator.canShare = () => true
    navigator.share = () => Promise.reject(new DOMException('annulé', 'AbortError'))
  })
  await rappel.getByRole('button', { name: 'Exporter la base' }).click()
  await page.waitForTimeout(300)
  check(await rappel.isVisible() && await page.getByText('Base exportée').count() === 0, 'partage annulé : rappel toujours là')

  // Export réussi (téléchargement)
  await page.evaluate(() => { navigator.canShare = () => false })
  const [dl] = await Promise.all([page.waitForEvent('download'), rappel.getByRole('button', { name: 'Exporter la base' }).click()])
  check(/^zeste-\d{8}-\d{4}\.db$/.test(dl.suggestedFilename()), `fichier exporté (${dl.suggestedFilename()})`)
  await page.getByText('Base exportée : gardez le fichier hors du téléphone').waitFor()
  check(await rappel.count() === 0, 'après l’export : plus de rappel')

  // Plus de rappel à l'ouverture, même sans report
  await page.evaluate(() => localStorage.removeItem('rappelExport:reporte'))
  await page.getByRole('link', { name: 'Vente' }).click()
  await page.getByLabel('Rechercher un article').waitFor()
  await page.waitForTimeout(300)
  check(await rappel.count() === 0, 'vente : plus de rappel une fois exporté')
  await page.goto(url + 'admin')
  await page.getByRole('button', { name: 'Données' }).click()
  check(/Dernier export : le \d\d\/\d\d à \d\d:\d\d/.test(await page.locator('.card').filter({ hasText: 'Échange avec le PC' }).innerText()),
    'Admin → Données : date du dernier export')

  // Nouvelle vente après l'export : le Récap la signale
  await page.getByRole('link', { name: 'Vente' }).click()
  await page.getByRole('button', { name: /^Chinon rouge/ }).click()
  await page.getByRole('dialog').last().getByRole('button', { name: 'Ajouter au panier' }).click()
  await page.getByRole('button', { name: 'CB' }).click()
  await page.getByRole('button', { name: 'Valider la vente' }).click()
  await page.getByText('Ticket n°2 enregistré').first().waitFor()
  check(await rappel.count() === 0, 'vente du jour : pas de rappel pendant le salon')
  await page.getByRole('link', { name: 'Récap' }).click()
  await rappel.waitFor()
  check((await rappel.innerText()).includes('1 ligne de vente pas encore exportée'), 'Récap : la nouvelle vente est à exporter')
  await page.getByRole('button', { name: 'Z du jour' }).click()
  const z = page.getByRole('dialog', { name: 'Z de caisse' })
  await z.getByText("Chiffre d'affaires").waitFor()
  check(await z.getByRole('region', { name: 'Rappel d\'export' }).isVisible(), 'Z du jour : rappel d’export')
  await ctx.close()
}
