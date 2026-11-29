// Son et vibration à la validation : vente enregistrée, vente refusée, réglages
import { pageAvecBase, connecter } from '../outils.mjs'
import { baseUnGeste } from '../bases.mjs'

export const titre = 'Son et vibration à la validation'

// Faux haut-parleur et faux vibreur : on enregistre ce que l'app joue
const ESPION = `
  window.__sons = []; window.__vibrations = []
  window.AudioContext = class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {} }
    resume() {}
    createOscillator() {
      const o = { type: '', frequency: { value: 0 }, connect() {}, stop() {}, start() { window.__sons.push(o.frequency.value) } }
      return o
    }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} } }
  }
`

export default async function ({ browser, url, check }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
  await ctx.addInitScript(ESPION + `navigator.vibrate = m => { window.__vibrations.push(JSON.stringify(m)); return true }`)
  const page = await pageAvecBase(ctx, url, baseUnGeste())
  await connecter(page, url, 'Salon des vins')
  const espion = () => page.evaluate(() => ({ sons: window.__sons.join(), vibrations: window.__vibrations.join(' ') }))
  const raz = () => page.evaluate(() => { window.__sons = []; window.__vibrations = [] })
  const vendre = async () => {
    await page.getByRole('button', { name: /^Jus de raisin/ }).click()
    await page.getByRole('button', { name: 'CB' }).click()
    await page.getByRole('button', { name: 'Valider la vente' }).click()
    await page.getByText(/Ticket n°\d+ enregistré/).first().waitFor()
  }

  await vendre()
  let e = await espion()
  check(e.sons === '880,1320' && e.vibrations === '[40]', `vente enregistrée : ding-ding et vibration brève (${e.sons} / ${e.vibrations})`)

  // Vente refusée : espèces sans montant remis
  await raz()
  await page.getByRole('button', { name: /^Jus de raisin/ }).click()
  await page.getByRole('button', { name: 'Espèces' }).click()
  await page.getByRole('button', { name: 'Valider la vente' }).click()
  await page.getByText('Veuillez saisir le montant remis par le client.').waitFor()
  e = await espion()
  check(e.sons === '330,247' && e.vibrations === '[80,60,80]', `vente refusée : notes graves et trois secousses (${e.sons} / ${e.vibrations})`)
  await page.getByRole('button', { name: 'Vider' }).click()

  // Réglages : son coupé
  await page.goto(url + 'admin')
  await page.getByRole('button', { name: 'Données' }).click()
  const carte = page.locator('.card').filter({ hasText: 'À la validation d’une vente' })
  const son = carte.getByRole('checkbox', { name: /^Son/ })
  const vibration = carte.getByRole('checkbox', { name: /^Vibration/ })
  check(await son.isChecked() && await vibration.isChecked(), 'réglages : son et vibration activés par défaut')
  await son.uncheck()
  await raz()
  await carte.getByRole('button', { name: 'Tester' }).click()
  e = await espion()
  check(e.sons === '' && e.vibrations === '[40]', 'son coupé : « Tester » ne fait que vibrer')
  await page.getByRole('link', { name: 'Vente' }).click()
  await raz()
  await vendre()
  e = await espion()
  check(e.sons === '' && e.vibrations === '[40]', 'son coupé : la vente vibre sans son (réglage gardé)')

  await page.goto(url + 'admin')
  await page.getByRole('button', { name: 'Données' }).click()
  await vibration.uncheck()
  await son.check()
  await raz()
  await carte.getByRole('button', { name: 'Tester' }).click()
  e = await espion()
  check(e.sons === '880,1320' && e.vibrations === '', 'vibration coupée : « Tester » ne fait que sonner')
  await ctx.close()

  // Téléphone sans vibreur pour le web (iPhone) : option grisée, expliquée
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
  await ctx2.addInitScript(ESPION + 'delete Navigator.prototype.vibrate')
  const page2 = await pageAvecBase(ctx2, url, baseUnGeste())
  await connecter(page2, url, 'Salon des vins')
  await page2.goto(url + 'admin')
  await page2.getByRole('button', { name: 'Données' }).click()
  const carte2 = page2.locator('.card').filter({ hasText: 'À la validation d’une vente' })
  check(await carte2.getByRole('checkbox', { name: /^Vibration/ }).isDisabled() &&
    (await carte2.innerText()).includes('l’iPhone ne le permet pas'), 'sans vibreur : option grisée et expliquée')
  await ctx2.close()
}
