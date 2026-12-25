import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 1366, height: 768 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.setDefaultTimeout(3500)
  await page.goto(process.env.APP_URL || 'http://127.0.0.1:5173/')
  const click = (id) => page.locator('#' + id).click()
  const fill = async (id, value) => {
    const field = page.locator('#' + id)
    await field.focus()
    await field.fill(value)
    await field.press('Tab')
  }
  const read = (id) => page.locator('#' + id).textContent()
  const snap = async (name) => {
    if (process.env.SCREENSHOTS) {
      await page.waitForTimeout(360)
      await page.screenshot({ path: '.cache/' + name + '.png' })
    }
  }
  await page.locator('#summary').waitFor()
  await snap('home')
  const drag = async (selector, dx, dy) => {
    const rect = await page.locator(selector).boundingBox()
    const x = rect.x + rect.width * 0.4,
      y = rect.y + rect.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 10 })
    await page.mouse.up()
  }
  assert.match(await read('chip-call'), /Chicago Center/)
  // The airport review opens in its own tab, at the origin.
  const [review] = await Promise.all([page.waitForEvent('popup'), click('review')])
  review.on('pageerror', (error) => errors.push(error))
  await review.locator('#airport h2').waitFor({ timeout: 10000 })
  assert.match(await review.locator('#airport h2').textContent(), /^SFO/)
  await review.locator('#find').fill('LHR')
  await review.locator('#list button').click()
  assert.match(await review.locator('#airport h2').textContent(), /^LHR/)
  assert.match(review.url(), /#LHR$/)
  assert.equal(await review.locator('.home').getAttribute('href'), '/')
  await review.close()
  // The help dialog links to the About page.
  await click('info')
  const [aboutPage] = await Promise.all([page.waitForEvent('popup'), click('about-page')])
  aboutPage.on('pageerror', (error) => errors.push(error))
  await aboutPage.locator('h1').waitFor({ timeout: 10000 })
  assert.equal(await aboutPage.locator('h1').textContent(), 'About Airpath')
  await aboutPage.close()
  await click('close')
  await drag('#collapse', 95, 8)
  assert.ok((await page.locator('#planner').boundingBox()).x > 100)
  assert.ok(await page.isVisible('#body'))
  await click('reset-layout')
  await click('info')
  const before = await page.locator('#dialog').boundingBox()
  await drag('.modal-head', 170, 15)
  assert.ok((await page.locator('#dialog').boundingBox()).x > before.x + 150)
  await snap('moved')
  await click('close')
  await drag('#expand-aircraft', -130, 50)
  assert.ok(await page.isHidden('#aircraft-specs'))
  await click('reset-layout')
  await click('layers')
  await page.selectOption('#slice', '230')
  assert.match(await read('atc-caption'), /FL230/)
  await snap('layers-atc')
  await page.selectOption('#slice', 'auto')
  await click('layers')
  assert.equal(await read('model'), 'Boeing 787-9')
  assert.equal(await read('range-nm'), '8,300 NM')
  assert.equal(await page.locator('#aircraft option').count(), 72)
  await click('expand-aircraft')
  assert.ok(await page.isVisible('#aircraft-specs'))
  await snap('expanded')
  await click('hide-aircraft')
  assert.ok(await page.isHidden('#aircraft-card'))
  await click('show-aircraft')
  await click('expand-aircraft')
  await click('view-range')
  await snap('world')
  await click('close')
  await click('show-radio')
  await snap('radio')
  assert.match(await read('controller'), /Chicago Center/)
  assert.equal(await read('channel'), '126.475')
  // The written calls can be hidden, and the choice is kept.
  await click('show-dialog')
  assert.ok(await page.isHidden('#calls'))
  assert.equal(await page.getAttribute('#show-dialog', 'aria-pressed'), 'false')
  assert.equal(await page.evaluate(() => localStorage.getItem('airpath-dialog')), 'off')
  assert.match(await read('controller'), /Chicago Center/)
  await click('show-dialog')
  assert.ok(await page.isVisible('#calls'))
  assert.match(await read('position'), /^\d+\.\d+°N\s+\d+\.\d+°W$/)
  assert.match(await read('waypoint-count'), /^\d+ \/ \d+$/)
  assert.match(await read('waypoint-nm'), /^[\d.]+ NM$/)
  await click('handoffs')
  await snap('sectors')
  assert.match(await read('airspace-list'), /Oakland Center/)
  await click('close')
  await click('sound')
  await page.waitForSelector('#calls .pilot.transmitting')
  await page.waitForSelector('#calls .controller.transmitting', { timeout: 15000 })
  assert.match(await page.locator('#calls button').first().textContent(), /runway \d+[LCR]?, cleared for takeoff/)
  assert.ok(
    await page.evaluate(() =>
      performance.getEntriesByType('resource').some((r) => /\/radio\/pilot\/.*\.mp3$/.test(r.name)),
    ),
  )
  for (const voice of [true, false]) {
    if (!voice) await click('sound')
    for (const speed of [20, 30]) {
      await page.selectOption('#rate', speed + '×')
      await page.locator('#progress').fill('7000')
      const measured = await page.evaluate(async () => {
        const toggle = document.querySelector('#play')
        const progress = document.querySelector('#progress')
        const [h, m] = document.querySelector('#total').textContent.split(':').map(Number)
        const start = performance.now()
        toggle.click()
        await new Promise((resolve) => setTimeout(resolve, 800))
        toggle.click()
        return (
          ((+progress.value - 7000) * (h * 60 + m) * 60) / 10000 / ((performance.now() - start) / 1000)
        )
      })
      assert.ok(Math.abs(measured - speed) < 5, 'measured ' + measured + ' at ' + speed + '×')
    }
  }
  await page.selectOption('#rate', '300×')
  await click('handoffs')
  await page.locator('#airspace-list button').filter({ hasText: '133.450' }).first().click()
  assert.equal(await read('channel'), '133.450')
  await page.locator('#progress').fill('7000')
  await click('show-aircraft')
  const layer = async (name) => {
    await click('layers')
    await page.locator('input[value=' + name + ']').click()
    await click('layers')
    await page.evaluate(
      () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  }
  const settle = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
  const scalePixels = () =>
    page.locator('#scale').evaluate((s) => s.getBoundingClientRect().width / parseInt(s.textContent))
  const planeCenter = () =>
    page.locator('#flight').evaluate((c) => {
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
      let best = 0,
        pos
      for (let y = 2; y < c.height - 2; y += 2)
        for (let x = 2; x < c.width - 2; x += 2) {
          const i = 4 * (y * c.width + x)
          if (data[i] < 245 || data[i + 3] < 220) continue
          let score = 0
          for (let dy = -18; dy <= 18; dy++)
            for (let dx = -18; dx <= 18; dx++) {
              const j = i + (dy * c.width + dx) * 4
              if (data[j] > 245 && data[j + 3] > 220) score++
            }
          if (score > best) {
            best = score
            pos = [x, y]
          }
        }
      return pos
    })
  for (let i = 0; i < 4; i++) await click('plus')
  await settle()
  const zoomed = await scalePixels()
  await click('follow')
  await settle()
  assert.ok(Math.abs((await scalePixels()) / zoomed - 1) < 0.15)
  const center = await planeCenter()
  assert.ok(center)
  await snap('follow')
  await page.locator('#progress').fill('3000')
  await settle()
  const target = await planeCenter()
  assert.ok(Math.hypot(center[0] - target[0], center[1] - target[1]) < 12)
  await click('plus')
  await settle()
  assert.ok((await scalePixels()) > zoomed * 1.18)
  assert.equal(await page.getAttribute('#follow', 'aria-pressed'), 'true')
  await click('play')
  await page.waitForTimeout(600)
  await click('play')
  const inMotion = await planeCenter()
  assert.ok(Math.hypot(center[0] - inMotion[0], center[1] - inMotion[1]) < 12)
  await drag('#flight', -50, 20)
  assert.equal(await page.getAttribute('#follow', 'aria-pressed'), 'false')
  await page.locator('#progress').fill('7000')
  await click('fit')
  await layer('sectors')
  assert.ok(await page.isHidden('#sector-chip'))
  await layer('sectors')
  assert.ok(await page.isVisible('#sector-chip'))
  await page.mouse.move(740, 265)
  await page.waitForSelector('#sector-tip')
  await layer('airports')
  await snap('airports')
  // Airport labels share the marker color, so try separate points until one opens a tooltip.
  const airportPoints = () =>
    page.locator('#terrain').evaluate((canvas) => {
      const rect = canvas.getBoundingClientRect()
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      const points = []
      for (let y = 190; y < 430; y++)
        for (let x = canvas.width < 760 ? 55 : 500; x < canvas.width - 85; x++) {
          const i = (y * canvas.width + x) * 4
          if (pixels[i] > 155 && pixels[i] > pixels[i + 1] + 13 && pixels[i + 2] > pixels[i] + 20) {
            const point = [x + rect.left, y + rect.top]
            if (points.every(([a, b]) => Math.hypot(a - point[0], b - point[1]) > 12)) points.push(point)
            if (points.length === 12) return points
          }
        }
      return points
    })
  const openAirport = async (point) => {
    for (const [x, y] of await airportPoints()) {
      await point(x, y)
      await settle()
      if (await page.isVisible('#fix-info.airfield')) return
    }
    throw Error('Missing airport markers')
  }
  await openAirport((x, y) => page.mouse.move(x, y))
  assert.match(await read('fix-info'), /runway/i)
  await snap('airport-tip')
  await layer('airports')
  const toggleNetwork = async () => {
    await click('layers')
    await click('network')
    await click('layers')
  }
  await toggleNetwork()
  await page.waitForFunction(() => document.querySelector('#network-hint').textContent.includes('2013'))
  assert.ok(await page.isChecked('input[value=airways]'))
  assert.ok(await page.isChecked('input[value=fixes]'))
  await snap('full')
  await click('layers')
  await page.locator('input[value=airways]').uncheck()
  assert.ok(await page.locator('#network').evaluate((input) => input.indeterminate))
  await snap('fixes-only')
  await click('layers')
  // Find a gold marker in the map area, excluding flight controls.
  const marker = async () =>
    page.locator('#terrain').evaluate((canvas) => {
      const rect = canvas.getBoundingClientRect()
      const context = canvas.getContext('2d')
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
      const compact = canvas.width < 761
      for (let y = compact ? 140 : 96; y < canvas.height - 210; y++) {
        for (let x = compact ? 40 : 500; x < canvas.width - 80; x++) {
          const i = (y * canvas.width + x) * 4
          if (data[i] > 110 && data[i] > data[i + 2] * 1.35) return [x + rect.left, y + rect.top]
        }
      }
      throw Error('No waypoint markers')
    })
  const [mx, my] = await marker()
  await page.mouse.move(mx, my)
  await page.waitForSelector('#fix-info')
  assert.match(await read('fix-info'), /°[NS]/)
  await snap('hover')
  await page.mouse.move(10, 10)
  await click('layers')
  await page.locator('input[value=fixes]').uncheck()
  await click('layers')
  await click('play')
  await page.waitForTimeout(260)
  await click('play')
  assert.ok(Number(await page.inputValue('#progress')) > 4300)
  await click('reset')
  assert.equal(await read('current'), '00:00')
  await fill('from', 'vtbs')
  await page.locator('#to').fill('Narita')
  await snap('options')
  await page.locator('#suggestions button').first().click()
  await click('plot')
  assert.equal(await read('pair'), 'BKK→NRT')
  await snap('bkk')
  await click('details')
  assert.ok((await read('content')).includes('KRT'))
  await snap('details')
  await page.getByRole('button', { name: 'KRT', exact: true }).click()
  assert.ok(await page.isHidden('#dialog'))
  await click('layers')
  await click('network')
  await click('layers')
  await snap('inspect')
  await toggleNetwork()
  await click('fit')
  await click('swap')
  await click('plot')
  assert.equal(await read('pair'), 'NRT→BKK')
  await click('recent')
  await page.locator('.history').last().click()
  assert.equal(await read('pair'), 'BKK→NRT')
  for (const [city, code] of [
    ['London', 'LHR'],
    ['Los Angeles', 'LAX'],
    ['Sydney', 'SYD'],
  ]) {
    await page.locator('#to').fill(city)
    assert.equal(await page.locator('#suggestions button b').first().textContent(), code)
  }
  await page.locator('#to').press('Escape')
  await fill('to', 'NRT')
  await fill('from', 'Z9Z9')
  await click('plot')
  assert.ok(await page.isVisible('#error'))
  await fill('from', 'RJAA')
  await click('plot')
  assert.match(await read('error'), /different/)
  await fill('from', 'KJFK')
  await fill('to', 'egll')
  await click('plot')
  assert.match(await read('source'), /NAT/)
  await snap('nat')
  const etops = (value) => page.selectOption('#etops', value)
  const type = (value) => page.selectOption('#aircraft', value)
  const note = () => page.textContent('#etops-note')
  // Changing aircraft sets its usual limit. Going above the highest one warns.
  await type('ATR 72-600')
  assert.equal(await page.inputValue('#etops'), '120')
  await etops('180')
  assert.match(await note(), /Above this aircraft/)
  await type('Airbus A380-800')
  assert.match(await note(), /Four engines/)
  await type('CRJ900')
  assert.equal(await page.inputValue('#etops'), '60')
  assert.match(await note(), /No ETOPS approval confirmed/)
  await type('Boeing 787-9')
  assert.equal(await page.inputValue('#etops'), '180')
  assert.match(await note(), /up to 330/)
  const baseNm = await read('distance')
  await etops('90')
  assert.match(await read('result'), /Rerouted for ETOPS/)
  assert.notEqual(await read('distance'), baseNm)
  await layer('diversions')
  await snap('etops90')
  await click('assessment')
  await snap('assessment')
  await click('close')
  await etops('60')
  await snap('etops60')
  await layer('diversions')
  await etops('180')
  assert.equal(await read('distance'), baseNm)
  await fill('from', 'SFO')
  await fill('to', 'HNL')
  await click('plot')
  await etops('120')
  assert.match(await read('result'), /ETOPS exceeded/)
  await layer('diversions')
  await snap('etopsfail')
  await layer('diversions')
  await etops('180')
  assert.equal(await read('result'), '')
  await fill('from', 'NRT')
  await fill('to', 'LAX')
  await click('plot')
  await snap('pacific')
  await type('Airbus A320neo')
  assert.match(await read('result'), /Range exceeded/)
  await snap('range')
  assert.equal(await read('range-nm'), '3,400 NM')
  await click('view-range')
  await snap('short-range')
  await click('close')
  await click('fit')
  await page.waitForFunction(() => document.querySelector('#stop-label').textContent.includes('CDB'))
  await click('stop')
  assert.equal(await read('pair'), 'NRT→CDB→LAX')
  await snap('via')
  await click('view-range')
  await page.locator('#sectors button').last().click()
  assert.match(await read('range-note'), /CDB → LAX/)
  await click('close')
  await click('assessment')
  assert.match(await read('content'), /Refuel at Cold Bay/)
  assert.match(await read('content'), /NRT → CDB/)
  await click('close')
  await click('show-radio')
  await page.locator('#progress').fill('8500')
  assert.match(await page.locator('#calls button:visible').last().textContent(), /CDB–LAX/)
  await snap('radio-two')
  await click('layers')
  await click('layer-range')
  assert.match(await read('range-note'), /CDB → LAX/)
  await click('close')
  await click('reset')
  assert.equal(await page.locator('#calls button:visible').count(), 1)
  await click('sound')
  await click('play')
  await page.waitForSelector('#calls .transmitting')
  await click('play')
  assert.match(await read('radio-status'), /Paused/)
  await click('play')
  await page.waitForSelector('#calls .transmitting')
  await click('reset')
  await click('sound')
  await page.locator('#calls button').first().click()
  await page.waitForSelector('#calls .transmitting')
  await click('show-aircraft')
  await click('stop')
  assert.equal(await read('pair'), 'NRT→LAX')
  await type('Boeing 787-9')
  await click('layers')
  await page.locator('input[value=grid]').check()
  await click('layers')
  await click('plus')
  await click('minus')
  await click('fit')
  await fill('from', 'SFO')
  await fill('to', 'OAK')
  await click('plot')
  assert.match(await read('source'), /Direct fallback/)
  await snap('short')
  await click('play')
  await page.waitForFunction(() => document.getElementById('progress').value === '10000')
  assert.equal(await read('remaining'), '0 NM')
  assert.equal(await read('current'), await read('total'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.waitForSelector('#playback')
  await click('collapse')
  await fill('from', 'bkk')
  await fill('to', 'SIN')
  await click('plot')
  await snap('mobile')
  await click('plus')
  await click('follow')
  await page.locator('#progress').fill('4700')
  await snap('mobile-follow')
  assert.equal(await page.getAttribute('#follow', 'aria-pressed'), 'true')
  await click('fit')
  await click('reset')
  assert.equal(await page.getAttribute('#follow', 'aria-pressed'), 'false')
  await layer('airports')
  await openAirport((x, y) => page.touchscreen.tap(x, y))
  const box = await page.locator('#fix-info').boundingBox()
  const tools = await page.locator('.tools').boundingBox()
  assert.ok(box.x + box.width <= tools.x || box.y >= tools.y + tools.height)
  await snap('mobile-airports')
  await layer('airports')
  await toggleNetwork()
  await page.waitForFunction(() => document.querySelector('#network-hint').textContent.includes('2013'))
  await snap('mobile-network')
  await page.touchscreen.tap(...(await marker()))
  await page.waitForSelector('#fix-info')
  await snap('touch')
  await toggleNetwork()
  assert.ok(await page.isHidden('#body'))
  assert.equal(await read('compact'), 'BKK → SIN')
  await click('collapse')
  await snap('mobileform')
  await click('details')
  await page.keyboard.press('Escape')
  await click('show-aircraft')
  await click('expand-aircraft')
  await snap('mobile-card')
  await click('show-radio')
  await snap('mobile-radio')
  await click('hide-radio')
  // Damaged saved routes are ignored, and usable pairs are kept.
  for (const [saved, count] of [
    ['null', 0],
    ['{}', 0],
    ['[1,null,["SFO"],["SFO","JFK"]]', 1],
  ]) {
    await page.evaluate((v) => localStorage.setItem('airpath-recent', v), saved)
    await page.reload()
    await page.waitForSelector('#playback')
    await click('recent')
    assert.equal(await page.locator('.history').count(), count)
    await click('close')
    await click('collapse')
    await fill('from', 'LHR')
    await click('plot')
    await click('recent')
    assert.equal(await page.locator('.history').count(), count + 1)
    await click('close')
  }
  assert.deepEqual(errors, [])
  console.log('Desktop and mobile browser checks passed')
} finally {
  await browser.close()
}
