import {
  Airspace,
  track,
  descriptor,
  level,
  fl,
  limits,
  findTransfers,
  type Transfer,
  type Visit,
} from './sectors.ts'
import { movablePanels } from './panels.ts'
import { drawDisk } from './range.ts'
import { FlightRadio } from './radio.ts'
import { flightState, waypointProgress } from './flight.ts'
import { parseFrequencies, type Frequencies } from './frequencies.ts'
import { parseRunways, type Runways } from './runways.ts'
import { parseProcedures, type Procedures } from './procedures.ts'
import { radioScript } from './script.ts'
import { rating, ratingNote } from './etops.ts'
import { fleet, recommendStop, simulate, type Simulation } from './performance.ts'
import { collectWaypoints, coordinates } from './waypoints.ts'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import {
  createIcons,
  Plane,
  Radio,
  Volume2,
  MessageSquareText,
  MapPin,
  History,
  Globe,
  CircleHelp,
  TowerControl,
  Route,
  ChevronUp,
  PlaneTakeoff,
  PlaneLanding,
  ArrowDownUp,
  ArrowRight,
  ListTree,
  ChevronRight,
  LocateFixed,
  Layers,
  Plus,
  Minus,
  Scan,
  Mountain,
  Gauge,
  Compass,
  Flag,
  Play,
  Pause,
  RotateCcw,
  ChevronDown,
  X,
} from 'lucide'
import {
  distance,
  parseAirports,
  buildNetwork,
  type Airport,
  type Network,
  type Plan,
} from './route.ts'
import { FlightMap } from './map.ts'
import { readData } from './data.ts'

createIcons({
  icons: {
    Plane,
    Radio,
    Volume2,
    MessageSquareText,
    MapPin,
    History,
    Globe,
    CircleHelp,
    TowerControl,
    Route,
    ChevronUp,
    PlaneTakeoff,
    PlaneLanding,
    ArrowDownUp,
    ArrowRight,
    ListTree,
    ChevronRight,
    LocateFixed,
    Layers,
    Plus,
    Minus,
    Scan,
    Mountain,
    Gauge,
    Compass,
    Flag,
    Play,
    Pause,
    RotateCcw,
    ChevronDown,
    X,
  },
})
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
movablePanels()
const map = new FlightMap()
const from = el<HTMLInputElement>('from'),
  to = el<HTMLInputElement>('to')
const suggest = el('suggestions'),
  form = el<HTMLFormElement>('form')
const dialog = el<HTMLDialogElement>('dialog'),
  content = el('content')
const progress = el<HTMLInputElement>('progress'),
  rate = el<HTMLSelectElement>('rate')
const aircraft = el<HTMLSelectElement>('aircraft'),
  etops = el<HTMLSelectElement>('etops')
for (const family of new Set(fleet.map((f) => f.family))) {
  const group = document.createElement('optgroup')
  group.label = family
  for (const profile of fleet.filter((f) => f.family === family))
    group.append(new Option(profile.name, profile.name))
  aircraft.append(group)
}
const radio = new FlightRadio()
aircraft.value = 'Boeing 787-9'
let simulation: Simulation
const profile = () => fleet.find((f) => f.name === aircraft.value)!
function showRating() {
  const { text, over } = ratingNote(profile(), Number(etops.value))
  el('etops-note').textContent = text
  el('etops-note').classList.toggle('warning', over)
}
etops.onchange = () => {
  showRating()
  if (plan) plot(origin, destination, false, true)
}
// Each aircraft starts at its usual limit. The menu can still change it.
aircraft.onchange = () => {
  etops.value = String(rating(profile()).standard)
  etops.dispatchEvent(new Event('change'))
}
showRating()
const phone = matchMedia('(max-width:760px)')
const clock = () => (el('utc').textContent = new Date().toISOString().slice(11, 19))
clock()
setInterval(clock, 1000)
const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
const time = (minutes: number) =>
  [Math.floor(minutes / 60), Math.floor(minutes) % 60].map((n) => String(n).padStart(2, '0')).join(':')
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const airports = new Map<string, Airport>()
let catalog: Airport[] = [],
  network: Network,
  plan: Plan,
  origin: Airport,
  destination: Airport
let playing = false,
  last = 0,
  frame = 0
let history: string[][] = []
try {
  const saved: unknown = JSON.parse(localStorage.getItem('airpath-recent') || '[]')
  if (Array.isArray(saved))
    history = saved.filter(
      (pair) => Array.isArray(pair) && pair.length === 2 && pair.every((code) => typeof code === 'string'),
    )
} catch {}
function collapse(closed: boolean) {
  if (!closed && phone.matches) showCard(null)
  el('body').hidden = closed
  el('collapse').setAttribute('aria-expanded', String(!closed))
}

type Card = 'aircraft' | 'radio' | null
function showCard(which: Card) {
  if (phone.matches && which) collapse(true)
  el('aircraft-card').hidden = which !== 'aircraft'
  el('radio').hidden = which !== 'radio'
  for (const key of ['aircraft', 'radio'])
    el('show-' + key).setAttribute('aria-expanded', String(which === key))
  if (plan) {
    lastStatus = ''
    refreshSector()
  }
  if (which === 'radio') el('calls').scrollTop = el('calls').scrollHeight
  if (plan && !phone.matches && map.fitted) map.fit()
}
for (const key of ['aircraft', 'radio'] as const) {
  el('show-' + key).onclick = () =>
    showCard(el('show-' + key).getAttribute('aria-expanded') === 'true' ? null : key)
  el('hide-' + key).onclick = () => showCard(null)
}
showCard(window.innerWidth >= 1024 ? 'aircraft' : null)
// Hide the written calls but keep the station details and voice.
function showDialog(on: boolean) {
  const button = el('show-dialog')
  el('calls').hidden = !on
  button.setAttribute('aria-pressed', String(on))
  button.title = on ? 'Hide dialog' : 'Show dialog'
  if (on) el('calls').scrollTop = el('calls').scrollHeight
  try {
    localStorage.setItem('airpath-dialog', on ? 'on' : 'off')
  } catch {}
}
let dialogOn = true
try {
  dialogOn = localStorage.getItem('airpath-dialog') !== 'off'
} catch {}
showDialog(dialogOn)
el('show-dialog').onclick = () => showDialog(!!el('calls').hidden)
el('expand-aircraft').onclick = () => {
  const specs = el('aircraft-specs')
  specs.hidden = !specs.hidden
  el('expand-aircraft').setAttribute('aria-expanded', String(!specs.hidden))
  if (plan && !phone.matches && map.fitted) map.fit()
  el('expand-aircraft').title = (specs.hidden ? 'Expand' : 'Collapse') + ' aircraft information'
}
function viewRange() {
  if (!plan) return
  showLayers(false)
  const legs = plan.legs ?? [plan]
  const { range, name } = simulation.aircraft
  modal(
    'Aircraft range',
    `<div id="disk">
    <div><strong>${escape(name)}</strong><b>${fmt(range)} NM</b></div>
    <div id="sectors"></div>
    <canvas width="760" height="760" aria-label="Aircraft range centered on departure"></canvas>
    <p id="range-note"></p>
    <span>North up · Dashed rings show 50% and 100% of modeled range. Route distance follows the plotted path.</span>
  </div>`,
  )
  const canvas = content.querySelector('canvas')!
  const terrain = map.tile('world')
  let current = 0
  function draw(index: number) {
    current = index
    const leg = legs[index]
    Array.from(el('sectors').children).forEach((button, j) =>
      button.setAttribute('aria-pressed', String(j === index)),
    )
    el('range-note').textContent =
      leg.stops[0].code +
      ' → ' +
      leg.stops.at(-1)!.code +
      ' · ' +
      fmt(leg.nm) +
      ' NM · ' +
      (leg.nm > range ? 'Exceeds range' : 'Within range')
    if (terrain.naturalWidth) drawDisk(canvas, terrain, leg, range)
  }
  if (legs.length > 1)
    legs.forEach((leg, i) => {
      const button = document.createElement('button')
      button.textContent = leg.stops[0].code + ' → ' + leg.stops.at(-1)!.code
      button.onclick = () => draw(i)
      el('sectors').append(button)
    })
  if (!terrain.naturalWidth)
    terrain.addEventListener(
      'load',
      () => {
        if (canvas.isConnected) draw(current)
      },
      { once: true },
    )
  draw(map.activeLeg)
}
el('view-range').onclick = el('layer-range').onclick = viewRange
function updateCard() {
  const { aircraft: a, plan, limit, radius } = simulation
  const data = {
    model: a.name,
    'range-nm': fmt(a.range) + ' NM',
    cruise: a.cruise + ' kt',
    family: a.family,
    engines: String(a.engines),
    ceiling: fmt(a.ceiling) + ' ft',
    'divert-speed': a.diversion + ' kt',
    'divert-time': limit + ' min',
    'divert-range': fmt(radius) + ' NM',
    runway: '≥ ' + fmt(a.runway) + ' ft',
  }
  for (const [id, value] of Object.entries(data)) el(id).textContent = value
  el('range-use').innerHTML = (plan.legs ?? [plan])
    .map((leg) => {
      const ratio = (100 * leg.nm) / a.range
      return (
        '<div>' +
        escape(leg.stops[0].code) +
        ' → ' +
        escape(leg.stops.at(-1)!.code) +
        '<b>' +
        fmt(leg.nm) +
        ' NM · ' +
        Math.ceil(ratio) +
        '%</b></div><meter min="0" max="100" high="99.99" optimum="0" value="' +
        ratio +
        '"></meter>'
      )
    })
    .join('')
}
collapse(phone.matches)
phone.onchange = () => collapse(phone.matches)
el('collapse').onclick = () => collapse(!el('body').hidden)
el('plus').onclick = () => map.zoom(1.4)
el('minus').onclick = () => map.zoom(1 / 1.4)
el('fit').onclick = () => map.fit()
el('follow').onclick = () => {
  if (phone.matches) collapse(true)
  map.setFollow(!map.following)
}
function showLayers(open: boolean) {
  el('layer-menu').hidden = !open
  el('layers').setAttribute('aria-expanded', String(open))
}
el('layers').onclick = () => showLayers(Boolean(el('layer-menu').hidden))
const networkToggle = el<HTMLInputElement>('network')
const airwayToggle = document.querySelector<HTMLInputElement>('input[value=airways]')!
const fixToggle = document.querySelector<HTMLInputElement>('input[value=fixes]')!
let loadingFixes = false
async function loadFixes() {
  if (!network || !map.layers.fixes || map.waypoints.length || loadingFixes) return
  loadingFixes = true
  const hint = el('network-hint')
  hint.textContent = 'Loading waypoints…'
  try {
    map.waypoints = collectWaypoints(network, await readData('fix.dat'))
    hint.textContent = '2013 data · Zoom in for names'
    map.refresh()
  } catch (e) {
    console.error(e)
    hint.textContent = 'Could not load waypoints. Toggle to retry.'
  } finally {
    loadingFixes = false
  }
}
const slice = el<HTMLSelectElement>('slice')
let visits: Visit[] = []
let transfers: Transfer[] = []
let runways: Runways = new Map()
let procedures: Procedures = new Map()
let frequencies: Frequencies = new Map()
let lastStatus = ''
function radioClock(minutes: number) {
  const t = Math.max(0, Math.round(minutes * 60))
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}
function sectorInfo(state: ReturnType<typeof flightState>, elapsed: number) {
  const current = map.airspace?.at(state.point, state.altitude)
  const h = slice.value === 'auto' ? level(state.altitude) : +slice.value
  const visible = slice.value === 'auto' ? current : map.airspace?.at(state.point, h * 100)
  if (map.sectorLevel !== h || map.currentSector !== visible) {
    map.sectorLevel = h
    map.currentSector = visible
    if (map.layers.sectors) map.refresh()
    map.sectorTip.hidden = true
  }
  const next = transfers.find((t) => t.minute > elapsed && t.leg === map.activeLeg)
  const label = next
    ? 'Next · ' +
      next.visit.sector.name +
      ' ' +
      next.visit.sector.frequency +
      ' · ' +
      Math.ceil(next.minute - elapsed) +
      'm'
    : 'View sector timeline'
  const key = [
    map.layers.sectors,
    current?.id,
    current?.label,
    current?.min,
    h,
    label,
    slice.value,
  ].join('|')
  if (key === lastStatus) return
  lastStatus = key
  el('sector-chip').hidden = !current || !map.layers.sectors || !el('radio').hidden
  el('chip-call').textContent = current?.name ?? ''
  el('chip-channel').textContent = current?.type === 'FIR' ? 'Region' : current?.frequency || '—'
  el('controller').textContent =
    current?.name ?? (map.airspace ? 'No sector coverage' : 'Sector data unavailable')
  el('channel').textContent = (current?.type !== 'FIR' && current?.frequency) || '—'
  el('area').textContent = current
    ? descriptor(current) + ' · ' + limits(current)
    : 'No matching block at this altitude'
  el('upcoming').textContent = label
  el('handoffs').title = 'View all sector changes and jump to a crossing'
  el('atc-caption').textContent = map.airspace
    ? (h < 180 ? (h * 100).toLocaleString('en-US') + ' ft' : fl(h)) +
      ' · Dashed lines show regions only. Hover or tap for details.'
    : 'Sector data unavailable'
}
function refreshSector() {
  if (plan) sectorInfo(flightState(plan, map.progress), plan.minutes * map.progress)
}
slice.onchange = refreshSector
el('sector-chip').onclick = () => showCard('radio')
el('handoffs').onclick = () => {
  if (!plan) return
  play(false)
  modal(
    'Sector timeline',
    '<p>Simulated coverage by elapsed flight time. Select a row to jump to that position. A region alone does not identify an active sector.</p><div id="airspace-list"></div>',
  )
  let lastLeg = -1
  for (const v of visits) {
    if (v.end - v.start < 0.5) continue
    const leg = plan.legs?.[v.leg] ?? plan
    if (lastLeg !== v.leg) {
      lastLeg = v.leg
      const title = document.createElement('h3')
      title.textContent = leg.stops[0].code + ' → ' + leg.stops.at(-1)!.code
      el('airspace-list').append(title)
    }
    const s = v.sector
    const row = document.createElement('button')
    row.innerHTML =
      '<time>' +
      radioClock(v.start) +
      '</time><span>' +
      escape(s?.name ?? 'Coverage gap') +
      '<small>' +
      escape(s ? descriptor(s) : 'No assigned frequency') +
      (transfers.some((t) => t.visit === v) ? ' · Handoff' : '') +
      '</small></span><b>' +
      escape(s?.type === 'FIR' ? '—' : s?.frequency || '—') +
      '</b>'
    row.classList.toggle(
      'current',
      v.start <= plan.minutes * map.progress && v.end > plan.minutes * map.progress,
    )
    row.onclick = () => {
      dialog.close()
      radio.stop()
      update(Math.min(v.start + 0.02, v.end) / plan.minutes)
      if (!map.fitted && !map.following) map.fit()
    }
    el('airspace-list').append(row)
  }
}
function applyLayers() {
  for (const control of document.querySelectorAll<HTMLInputElement>('#layer-menu input[value]')) {
    map.layers[control.value as keyof typeof map.layers] = control.checked
  }
  el('sector-options').hidden = !map.layers.sectors
  refreshSector()
  networkToggle.checked = airwayToggle.checked && fixToggle.checked
  networkToggle.indeterminate = airwayToggle.checked !== fixToggle.checked
  map.hover = -1
  map.hideFix()
  map.refresh()
  loadFixes()
}
networkToggle.onchange = () => {
  airwayToggle.checked = fixToggle.checked = networkToggle.checked
  applyLayers()
}
for (const control of document.querySelectorAll<HTMLInputElement>('#layer-menu input[value]'))
  control.onchange = applyLayers
document.addEventListener('pointerdown', (e) => {
  if (!(e.target as Element).closest('.tools')) showLayers(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') showLayers(false)
  if (e.code === 'Space' && document.activeElement === document.body && plan && !dialog.open) {
    e.preventDefault()
    play(!playing)
  }
})

function airportFor(field: HTMLInputElement) {
  return airports.get(field.value.toUpperCase().trim())
}
function showAirport(field: HTMLInputElement, a?: Airport) {
  field.value = a?.code || ''
  field.style.width = (a?.code.length || 3) * 0.84 + 'em'
  field.nextElementSibling!.textContent = a?.city || a?.name || ''
  field.title = a ? [a.icao, a.name, a.country].filter(Boolean).join(' · ') : ''
}
let matches: Airport[] = [],
  active = -1
function dismiss() {
  suggest.hidden = true
  for (const f of [from, to]) {
    f.setAttribute('aria-expanded', 'false')
    f.removeAttribute('aria-activedescendant')
  }
}
function options(field: HTMLInputElement) {
  const q = field.value.trim().toUpperCase()
  const codes = (a: Airport) => a.iata.startsWith(q) || a.icao.startsWith(q)
  const hit = airportFor(field)
  const suggestions = q
    ? catalog.filter(
        (a) => codes(a) || a.city.toUpperCase().includes(q) || a.name.toUpperCase().includes(q),
      )
    : []
  const score = (a: Airport) =>
    a === hit ? 0 : codes(a) ? 1 : a.city.toUpperCase().startsWith(q) ? 2 : 3
  matches = q
    ? suggestions.sort((a, b) => score(a) - score(b)).slice(0, 6)
    : ['JFK', 'LHR', 'BKK', 'SIN', 'SFO', 'NRT'].map((c) => airports.get(c)!)
  active = matches.length ? 0 : -1
  suggest.replaceChildren()
  if (!matches.length) suggest.innerHTML = '<p style="padding:14px">No airports found</p>'
  for (const [i, a] of matches.entries()) {
    const button = document.createElement('button')
    button.type = 'button'
    button.role = 'option'
    button.id = 'option-' + i
    button.tabIndex = -1
    button.setAttribute('aria-selected', String(i === active))
    button.innerHTML =
      '<b>' +
      escape(a.code) +
      '</b><span>' +
      escape(a.city || a.country) +
      ' · ' +
      escape(a.icao || a.country) +
      '<small>' +
      escape(a.name) +
      '</small></span>'
    button.onpointerdown = (e) => e.preventDefault()
    button.onclick = () => {
      showAirport(field, a)
      field.blur()
      dismiss()
    }
    suggest.append(button)
  }
  suggest.style.top = field.closest('label')!.offsetTop + field.closest('label')!.offsetHeight + 3 + 'px'
  suggest.hidden = false
  suggest.scrollTop = 0
  field.setAttribute('aria-expanded', 'true')
  field.setAttribute('aria-activedescendant', 'option-' + active)
}
for (const f of [from, to]) {
  f.onfocus = () => {
    f.select()
    if (catalog.length) options(f)
  }
  f.oninput = () => {
    if (!catalog.length) return
    el('error').hidden = true
    f.nextElementSibling!.textContent = ''
    options(f)
  }
  f.onblur = () => {
    dismiss()
    const a = airportFor(f)
    if (a) showAirport(f, a)
    else if (f.value) {
      f.style.width = '100%'
      f.nextElementSibling!.textContent = ''
    }
  }
  f.onkeydown = (e) => {
    if (e.key === 'Escape') {
      dismiss()
      return
    }
    if (suggest.hidden || !matches.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      active = (active + matches.length + (e.key === 'ArrowDown' ? 1 : -1)) % matches.length
      for (const [i, b] of Array.from(suggest.children).entries())
        b.setAttribute('aria-selected', String(i === active))
      f.setAttribute('aria-activedescendant', 'option-' + active)
      suggest.children[active].scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      e.preventDefault()
      showAirport(f, matches[active])
      f.blur()
      if (f === from) to.focus()
      else form.requestSubmit()
    }
  }
}
el('swap').onclick = () => {
  const a = from.value,
    b = to.value
  from.value = b
  to.value = a
  for (const field of [from, to]) {
    const selected = airportFor(field)
    if (selected) showAirport(field, selected)
    else {
      field.nextElementSibling!.textContent = ''
      field.style.width = '100%'
    }
  }
  el('error').hidden = true
}
function error(text: string) {
  el('error').hidden = false
  el('error').textContent = text
}
form.onsubmit = (e) => {
  e.preventDefault()
  const a = airportFor(from),
    b = airportFor(to)
  if (!a || !b)
    return error(
      'Choose a valid ' + (!a ? 'departure' : 'destination') + ' airport. Try an IATA or ICAO code.',
    )
  if (a === b) return error('Choose two different airports.')
  if (network) plot(a, b)
}
let nonstop: Simulation
let stopover: Awaited<ReturnType<typeof recommendStop>> = null
let revision = 0
const stop = el<HTMLButtonElement>('stop')
async function searchStop() {
  const version = ++revision
  stop.disabled = true
  el('stop-label').textContent = 'Checking stopovers…'
  const result =
    stopover ??
    (await recommendStop(
      network,
      catalog,
      origin,
      destination,
      nonstop,
      () => version !== revision,
      { runways, procedures },
    ))
  if (version !== revision) return
  stopover = result
  stop.disabled = !result
  if (!result) {
    el('stop-label').textContent =
      distance(origin, destination) > 2 * nonstop.aircraft.range
        ? 'At least two stops needed'
        : 'No match in nearby stopovers'
    return
  }
  const { airport, simulation } = result
  el('stop-label').textContent = 'Fly via ' + airport.code + ' · ' + (airport.city || airport.name)
  stop.title = airport.name + ' · ' + simulation.plan.legs!.map((p) => fmt(p.nm) + ' NM').join(' + ')
}
stop.onclick = () => {
  if (!stopover) {
    void searchStop()
    return
  }
  plot(origin, destination, false, true, plan.legs ? nonstop : stopover.simulation)
}
function plot(a: Airport, b: Airport, initial = false, replan = false, selected?: Simulation) {
  play(false)
  origin = a
  // The review covers airports with scheduled flights.
  el<HTMLAnchorElement>('review').href = '/review/index.html' + (a.scheduled ? '#' + a.code : '')
  destination = b
  if (!replan) {
    showAirport(from, a)
    showAirport(to, b)
    el('error').hidden = true
  }
  ++revision
  if (!selected) {
    nonstop = simulate(
      network,
      catalog,
      a,
      b,
      profile(),
      Number(etops.value),
      { runways, procedures },
    )
    stopover = null
  }
  simulation = selected ?? nonstop
  stop.disabled = false
  stop.title = simulation.plan.legs
    ? 'Remove the refueling stop'
    : 'Search up to 24 nearby scheduled airports for a single refueling stop'
  el('stop-label').textContent = simulation.plan.legs ? 'Return to nonstop' : 'Find a stopover'
  if (!simulation.plan.legs && (!simulation.withinLimits || stopover)) void searchStop()
  updateCard()
  plan = simulation.plan
  visits = map.airspace ? track(plan, map.airspace) : []
  transfers = findTransfers(plan, visits)
  lastStatus = ''
  const ends = plan.legs ? [a, stopover!.airport, b] : [a, b]
  radio.load(radioScript(plan, visits, map.airspace, ends, runways, simulation.aircraft.runway, frequencies))
  map.simulation = simulation
  const { overRange, withinLimits, rerouted, worstMinutes, limit, gaps } = simulation
  const assessment = el('assessment')
  assessment.classList.toggle('warning', !withinLimits)
  const issue = [overRange ? 'Range exceeded' : '', gaps.length ? 'ETOPS exceeded' : '']
    .filter(Boolean)
    .join(' · ')
  const difference = Math.round(plan.nm) - Math.round(simulation.original.nm)
  const change = (difference > 0 ? '+' : '') + fmt(difference) + ' NM'
  el('result').textContent = !withinLimits
    ? issue + ' · Reference only'
    : plan.legs
      ? 'Via ' + stopover!.airport.code + ' · ' + plan.legs.map((l) => fmt(l.nm)).join(' + ') + ' NM'
      : rerouted
        ? 'Rerouted for ' + simulation.trigger + ' · ' + change
        : ''
  el('max-time').textContent = 'Max diversion · ' + worstMinutes + ' / ' + limit + ' min'
  assessment.title = 'View aircraft range and diversion assumptions'

  el('summary').hidden = el('playback').hidden = false
  map.setPlan(plan)
  if (phone.matches && (!replan || selected)) collapse(true)
  const codes = ends.map((airport) => airport.code)
  const pair = codes.join(' → ')
  el('compact').textContent = pair
  el('compact').classList.toggle('direct', plan.direct && withinLimits)
  el('compact').classList.toggle('warning', !withinLimits)
  el('compact').classList.toggle('rerouted', rerouted)
  el('pair').innerHTML = codes.map(escape).join('<span>→</span>')
  el('pair').classList.toggle('via', Boolean(plan.legs))
  el('source').textContent = plan.direct
    ? 'Direct fallback'
    : plan.nat
      ? 'Airways + NAT · 2013'
      : 'Airways · 2013'
  el('source').classList.toggle('direct', plan.direct)
  el('source').title = 'How this route was calculated'
  el('distance').innerHTML = fmt(plan.nm) + ' <small>NM</small>'
  el('duration').innerHTML =
    Math.floor(Math.round(plan.minutes) / 60) + '<small>h</small> ' + (Math.round(plan.minutes) % 60) + '<small>m</small>'
  el('count').textContent = plan.stops.length - (plan.legs ? 3 : 2) + ' waypoints'
  el('total').textContent = time(Math.round(plan.minutes))
  update(initial ? 0.7 : 0)
  if (!initial && !replan) {
    history = [[a.code, b.code], ...history.filter(([x, y]) => x !== a.code || y !== b.code)].slice(
      0,
      10,
    )
    try {
      localStorage.setItem('airpath-recent', JSON.stringify(history))
    } catch {}
  }
}
function waypointValues(fraction: number) {
  const { previous, next, done, total, nm, fraction: part } = waypointProgress(plan, fraction)
  const arrived = done === total
  const bar = el('waypoint-bar'),
    percent = Math.round(part * 100)
  bar.style.setProperty('--played', part * 100 + '%')
  bar.setAttribute('aria-valuenow', String(percent))
  return {
    'waypoint-label': arrived ? 'Arrived' : done === total - 1 ? 'Destination' : 'Next waypoint',
    'waypoint-count': done + ' / ' + total,
    'waypoint-next': arrived ? escape(next) : escape(previous) + ' → ' + escape(next),
    'waypoint-nm': arrived ? '' : (nm < 10 ? nm.toFixed(1) : fmt(nm)) + ' NM',
  }
}
function update(fraction: number) {
  radio.sync(fraction * plan.minutes, playing)
  const leg = map.activeLeg
  map.progress = fraction
  if (map.activeLeg !== leg && map.layers.range) map.refresh()
  const state = flightState(plan, fraction)
  sectorInfo(state, fraction * plan.minutes)
  progress.value = String(Math.round(fraction * 10000))
  progress.style.setProperty('--played', fraction * 100 + '%')
  el('current').textContent = time(fraction * plan.minutes)
  progress.setAttribute('aria-valuetext', time(fraction * plan.minutes) + ' of ' + time(plan.minutes))
  const values = {
    alt: fmt(state.altitude) + ' <small>ft</small>',
    speed: fmt(state.speed) + ' <small>kt</small>',
    heading: String(Math.round(state.heading) % 360).padStart(3, '0') + '°',
    remaining: fmt(state.remaining) + ' <small>NM</small>',
    position: coordinates(state.point, 3),
    ...waypointValues(fraction),
  }
  for (const [id, v] of Object.entries(values)) if (el(id).innerHTML !== v) el(id).innerHTML = v
  if (map.following) map.refresh()
  else map.drawFlight()
}
function tick(now: number) {
  const step =
    (Math.max(0, now - last) * (radio.pacing ? 1 : parseInt(rate.value))) / (plan.minutes * 60000)
  last = now
  update(Math.min(1, map.progress + step))
  if (map.progress >= 1) play(false, true)
  else frame = requestAnimationFrame(tick)
}
function play(on: boolean, finished = false) {
  if (!on && !finished) radio.pause()
  cancelAnimationFrame(frame)
  playing = on
  const btn = el('play')
  btn.classList.toggle('playing', on)
  btn.title = on ? 'Pause simulation' : 'Play simulation'
  btn.setAttribute('aria-label', btn.title)
  if (on) {
    if (map.progress >= 1) {
      radio.stop()
      update(0)
    } else radio.resume(map.progress === 0)
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }
}
el('play').onclick = () => play(!playing)
el('reset').onclick = () => {
  play(false)
  radio.stop()
  update(0)
}
progress.oninput = () => {
  radio.stop()
  update(+progress.value / 10000)
}

function modal(title: string, html: string) {
  dialog.querySelector('h2')!.textContent = title
  content.innerHTML = html
  dialog.showModal()
  dialog.scrollTop = 0
}
el('close').onclick = () => dialog.close()
dialog.onclick = (e) => {
  const box = dialog.getBoundingClientRect()
  if (
    e.target === dialog &&
    (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
  )
    dialog.close()
}
function assessmentText() {
  const {
    aircraft: a,
    limit,
    plan,
    original,
    rerouted,
    trigger,
    radius,
    worstMinutes,
    peak,
    withinLimits,
    overRange,
    gaps,
  } = simulation
  const reason = [
    overRange ? 'The route exceeds the aircraft’s example range.' : '',
    gaps.length ? 'Red segments exceed the diversion limit.' : '',
  ]
    .filter(Boolean)
    .join(' ')
  const result = !withinLimits
    ? 'Reference only. ' + reason + ' No airway route within both limits was found.'
    : plan.legs
      ? 'Refuel at ' +
        escape(stopover!.airport.name) +
        ' (' +
        escape(stopover!.airport.code) +
        '). Both legs fit the selected limits. Flight time excludes time on the ground.'
      : rerouted
        ? 'Rerouted for ' +
          trigger +
          '. The dashed gray line shows the original path of ' +
          fmt(original.nm) +
          ' NM.'
        : 'The simulated route fits both limits.'
  return `<p><b>${escape(a.name)} · ${limit} min</b><br>${result}</p>
  <p>ETOPS for this aircraft: <b>${ratingNote(a, limit).text}</b>.</p>
  <p>Route distance <b>${fmt(plan.nm)} NM</b> · Modeled range per leg <b>${fmt(a.range)} NM</b><br>${plan.legs ? plan.legs.map((l) => escape(l.stops[0].code) + ' → ' + escape(l.stops.at(-1)!.code) + ' · ' + fmt(l.nm) + ' NM<br>').join('') : ''}Assumed cruise speed <b>${a.cruise} kt</b></p>
  <p>At the most remote sample, the nearest candidate is <b>${escape(peak.airport.code)}</b> (${escape(peak.airport.name)}), ${fmt(peak.nm)} NM away. Estimated diversion time is <b>${worstMinutes} min</b>. The modeled radius is ${fmt(radius)} NM at an assumed diversion speed of ${a.diversion} kt.</p>
  <p>The model checks the route at intervals up to 5 NM. It counts medium and large airports with scheduled service and a listed open paved runway of at least ${fmt(a.runway)} ft. Turn on <b>Diversion airports</b> to see the nearest candidates along the route.</p>
  <p><b>Simulation only.</b> Each aircraft starts at its usual published ETOPS limit, or 60 min if no approval is confirmed, and you can change it. The same diversion filter applies to all models, including four-engine aircraft. An airline also needs its own approval, which can be lower. Actual approvals, airport availability, weather, payload, fuel and reserves are not verified.</p>`
}
el('assessment').onclick = () => modal('Aircraft & ETOPS', assessmentText())
function about() {
  modal(
    'How Airpath works',
    `
    <p><a id="about-page" href="/about/index.html" target="_blank">About Airpath and who made it</a></p>
    <p>Enter a three-letter IATA code or four-letter ICAO code and choose <b>Plot route</b>. Use <b>Follow aircraft</b> below the zoom buttons to track the plane at the current zoom. Pan or choose Fit route to exit tracking. Drag to pan, scroll or pinch to zoom, and hover over a waypoint to see its inbound airway. Open Map layers and select Airways &amp; waypoints to see high and low airways and the full waypoint catalog. Zoom in for names. Hover over or tap a gold marker for its coordinates and connecting airways. Press Space to play or pause.</p>
    <p>Change the aircraft or ETOPS limit to recalculate the plotted flight. Select <b>Max diversion</b> for model assumptions. The airport layer uses purple markers. Green markers identify the closest candidate airports along the flight, and a dotted line connects the most remote sample to its nearest candidate.</p>
    <p>Open <b>Aircraft</b> to see the profile. Select its name to expand it. <b>View range</b> shows the blue dashed boundary around the origin at a constant radial scale. The map distorts circles near the poles. A refueling stop resets the range for the second leg. Stop suggestions check up to 24 scheduled airports by detour, leg balance and airport size. Services and fuel availability are unverified.</p>
    <p>Drag a panel by its heading to move it. Use the header reset button to restore the layout. With a heading focused, Alt + arrow keys move it and Alt + Home restores it.</p>
    <p>The <b>ATC sectors</b> layer follows your altitude. Choose a fixed altitude in Map layers to browse. Dashed borders mark approximate regional coverage. Open ATC radio and select the next controller to inspect the sector timeline. Frequencies and boundaries come from a local <a href="https://github.com/vatglasses-project/vatglasses-data/tree/310f29e7630fce8e0fb369034c9880cc3443242e" target="_blank" rel="noopener">VATGlasses Data Project</a> snapshot, adapted for simulated sector selection under <a href="/data/SECTORS-LICENSE.txt" target="_blank">CC BY-NC-SA 4.0</a>. Live sector assignments and actual radio frequencies are unknown.</p>
    <p><b>ATC radio</b> simulates fictional Airpath 42 calls. Enable Voice for automatic controller and pilot playback or select a line to hear it. When Voice is on, playback slows to real time while each transmission plays. Turn off radio pacing to keep your chosen speed. Use Dialog to hide or show the written calls. The log retains calls skipped at high speeds. Runways are chosen by direction, length and available ILS data, not wind. The voices are generated, and clearances have no operational meaning.</p>
    <p><b>Simulation only.</b> Routes are computed from historical data. They do not represent actual flights, current clearances or safe navigation instructions.</p>
    <p>Airports come from <a href="https://ourairports.com/data/" target="_blank" rel="noopener">OurAirports</a>. The network uses <a href="https://gitlab.com/flightgear/fgdata/-/tree/next/Navaids" target="_blank" rel="noopener">FlightGear airway and waypoint data</a> from cycle 2013.10, © Robin A. Peel, <a href="/data/COPYING.txt" target="_blank">GPL v2 or later</a> (<a href="/data/awy.dat.gz" download>airways</a>, <a href="/data/fix.dat.gz" download>waypoints</a>).</p>
    <p>Routing favors high airways, treats ordinary segments as bidirectional, and connects airports directly to nearby fixes. Atlantic crossings may include portions of ICAO <a href="https://www.icao.int/sites/default/files/EURNAT/Documents/EUR%20and%20Nat%20Docs/NAT%20Documents/NAT%20SPG%20Reports/NAT-SPG_49-2013-Report.pdf" target="_blank" rel="noopener">NAT SPG/49</a> example tracks. When a suitable path is unavailable, a direct great-circle fallback is labeled.</p>
    <p>Playback uses approximate aircraft profiles. Flights follow the runway at both ends. Within the US, paths near airports use published <a href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/" target="_blank" rel="noopener">FAA procedures</a> where one fits. Elsewhere they are estimates. The simulator omits weather, live ATC and airspace restrictions. Map terrain and boundaries by <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a>. Voices by <a href="https://soniox.com/" target="_blank" rel="noopener">Soniox</a>. Icons by <a href="/licenses/lucide.txt" target="_blank">Lucide</a>. Fonts: <a href="/licenses/inter.txt" target="_blank">Inter</a> and <a href="/licenses/ibm-plex-mono.txt" target="_blank">IBM Plex Mono</a>.</p>`,
  )
}
el('info').onclick = el('credit').onclick = el('source').onclick = about
el('recent').onclick = () => {
  modal('Recent routes', history.length ? '' : '<p>Routes you plot will appear here on this device.</p>')
  for (const [x, y] of history) {
    const a = airports.get(x),
      b = airports.get(y)
    if (!a || !b) continue
    const btn = document.createElement('button')
    btn.className = 'history'
    btn.innerHTML =
      '<span>' +
      escape(a.code) +
      ' → ' +
      escape(b.code) +
      '<small>' +
      escape(a.city) +
      ' → ' +
      escape(b.city) +
      '</small></span>'
    btn.onclick = () => {
      dialog.close()
      plot(a, b)
    }
    content.append(btn)
  }
}
el('details').onclick = () => {
  const notes = plan.direct
    ? 'No suitable airway path was found. This is a direct great-circle simulation.'
    : 'Simulated using historical airways from 2013.10. Direct legs link airports to the network. Select a point to locate it on the map.' +
      (plan.nat ? ' Oceanic legs use an ICAO example track, not today’s NAT tracks.' : '')
  modal(
    'Route details',
    `<p><b>${escape(origin.name)} → ${escape(destination.name)}</b></p><p>${notes}</p>
    ${assessmentText()}
    <table><thead><tr><th>Point</th><th>Via</th><th>Leg NM</th><th>Total NM</th></tr></thead><tbody>` +
      plan.stops
        .map((p, i) => {
          const point =
            i === 0
              ? origin.icao || origin.code
              : i === plan.stops.length - 1
                ? destination.icao || destination.code
                : p.code
          return (
            '<tr><td><button class="inspect" data-index="' +
            i +
            '" title="Locate on map">' +
            escape(point) +
            '</button></td><td>' +
            escape(p.via || 'Origin') +
            '</td><td>' +
            (i ? fmt(p.nm - plan.stops[i - 1].nm) : '–') +
            '</td><td>' +
            fmt(p.nm) +
            '</td></tr>'
          )
        })
        .join('') +
      '</tbody></table>',
  )
  for (const button of content.querySelectorAll<HTMLButtonElement>('.inspect')) {
    button.onclick = () => {
      dialog.close()
      play(false)
      if (phone.matches) collapse(true)
      document.querySelector<HTMLInputElement>('input[value=waypoints]')!.checked = true
      map.inspect(Number(button.dataset.index))
    }
  }
}
async function start() {
  const [data, airways, sectors, fields, paths, published] = await Promise.all([
    readData('airports.json'),
    readData('awy.dat'),
    readData('sectors.json')
      .then((text) => new Airspace(text))
      .catch(() => undefined),
    // Without these, flights go straight between airports and the radio leaves out runways.
    readData('runways.json')
      .then(parseRunways)
      .catch((): Runways => new Map()),
    readData('procedures.json')
      .then(parseProcedures)
      .catch((): Procedures => new Map()),
    // Without these, calls to tower and departure leave out the frequency.
    readData('frequencies.json')
      .then(parseFrequencies)
      .catch((): Frequencies => new Map()),
  ])
  map.airspace = sectors
  runways = fields
  procedures = paths
  frequencies = published
  if (!sectors) {
    const toggle = document.querySelector<HTMLInputElement>('input[value=sectors]')!
    toggle.disabled = true
    toggle.checked = false
    el('handoffs').hidden = true
    el('controller').textContent = 'Sector data unavailable'
  }
  catalog = parseAirports(data)
  for (const a of catalog)
    for (const code of [a.iata, a.icao]) if (code && !airports.has(code)) airports.set(code, a)
  network = buildNetwork(airways)
  map.network = network
  map.airports = catalog
  aircraft.disabled = etops.disabled = false
  applyLayers()
  from.disabled = to.disabled = false
  el<HTMLButtonElement>('plot').disabled = false
  el('plot').querySelector('span')!.textContent = 'Plot route'
  plot(airports.get('SFO')!, airports.get('JFK')!, true)
  document.fonts.ready.then(() => map.refresh())
}
from.disabled = to.disabled = true
start().catch((e) => {
  console.error(e)
  collapse(false)
  error('The local route data could not load. Reload the page to retry.')
})
