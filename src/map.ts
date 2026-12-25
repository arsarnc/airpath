import { Airspace, contains, descriptor, limits, type Sector } from './sectors.ts'
import { rangeBands } from './range.ts'
import type { Simulation } from './performance.ts'
import type { Airport } from './route.ts'
import { waypointDetails, type Waypoint } from './waypoints.ts'
import { along, distance, rad, wrap, type Geo, type Plan, type Network } from './route.ts'
import { flightState, flightTrack, flown } from './flight.ts'
import { readData } from './data.ts'

type XY = { x: number; y: number }
type Label = [string, number, number, number, number, number]
type Line = { left: number; right: number; top: number; bottom: number; path: Path2D }
function prepareLine(data: number[]): Line {
  const path = new Path2D()
  let left = 180,
    right = -180,
    top = -90,
    bottom = 90
  for (let i = 0; i < data.length; i += 2) {
    const x = data[i] / 100,
      y = data[i + 1] / 100
    left = Math.min(x, left)
    right = Math.max(x, right)
    top = Math.max(y, top)
    bottom = Math.min(y, bottom)
    path.lineTo(x, -y)
  }
  return { left, right, top, bottom, path }
}
const plane = new Path2D(
  'M0 -22 C2 -22 3 -18 3 -15 L3 -6 L18 4 L18 8 L3 3 L2 14 L8 18 L8 20 L0 18 L-8 20 L-8 18 L-2 14 L-3 3 L-18 8 L-18 4 L-3 -6 L-3 -15 C-3 -18 -2 -22 0 -22Z',
)
const aqua = '#4eeadf'
const mono = '"IBM Plex Mono",monospace'
const sans = '"Inter Variable",sans-serif'
function dot(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke = '',
  width = 1,
) {
  c.beginPath()
  c.arc(x, y, r, 0, 2 * Math.PI)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = width
    c.stroke()
  }
}
const extent = (xs: number[]) => [Math.min(...xs), Math.max(...xs)]
export class FlightMap {
  base = document.querySelector<HTMLCanvasElement>('#terrain')!
  canvas = document.querySelector<HTMLCanvasElement>('#flight')!
  width = 0
  height = 0
  scale = 12
  aspect = 1
  lon = 0
  lat = 0
  network?: Network
  airports: Airport[] = []
  simulation?: Simulation
  waypoints: Waypoint[] = []
  fixInfo = document.getElementById('fix-info')!
  fixCells = new Map<number, (XY & { point: Waypoint | Airport })[]>()
  activeFix?: XY & { point: Waypoint | Airport }
  airspace?: Airspace
  sectorLevel = 350
  currentSector?: Sector
  sectorTip = document.getElementById('sector-tip')!
  layers = {
    sectors: true,
    range: true,
    airports: false,
    diversions: false,
    borders: true,
    cities: true,
    waypoints: true,
    grid: false,
    airways: false,
    fixes: false,
  }
  labels: { places: Label[]; countries: Label[] } = { places: [], countries: [] }
  lines: Line[][] = []
  tiles = new Map<string, HTMLImageElement>()
  plan!: Plan
  progress = 0
  samples: (Geo & { nm: number })[] = []
  points: XY[] = []
  hover = -1
  following = false
  private followButton = document.querySelector<HTMLButtonElement>('#follow')!
  private panels = document.querySelectorAll<HTMLElement>('#planner,#playback,.overlay')
  fitted = true
  frame = 0
  constructor() {
    this.interactions()
    const recenter = () => {
      if (this.following) this.refresh()
    }
    const observer = new ResizeObserver(recenter)
    for (const panel of this.panels) observer.observe(panel)
    window.addEventListener('pointerup', recenter)
    document.addEventListener('layoutchange', recenter)
    new ResizeObserver(() => this.resize()).observe(this.canvas)
    this.resize()
    this.tile('world')
    this.loadLabels()
  }
  async loadLabels() {
    this.labels = JSON.parse(await readData('labels.json'))
    this.refresh()
    const lines: number[][][] = JSON.parse(await readData('lines.json'))
    this.lines = lines.map((group) => group.map(prepareLine))
    this.refresh()
  }
  resize() {
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    this.width = this.canvas.clientWidth
    this.height = this.canvas.clientHeight
    for (const canvas of [this.base, this.canvas]) {
      canvas.width = this.width * ratio
      canvas.height = this.height * ratio
      canvas.getContext('2d')!.scale(ratio, ratio)
    }
    if (this.following) this.refresh()
    else this.fit()
  }
  setPlan(plan: Plan) {
    this.plan = plan
    this.hover = -1
    const track = flightTrack(plan)
    this.samples = [track[0]]
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1],
        b = track[i],
        n = Math.max(1, Math.ceil(distance(a, b) / 15))
      for (let j = 1; j <= n; j++) {
        const p = along(a, b, j / n),
          last = this.samples.at(-1)!
        this.samples.push({
          lat: p.lat,
          lon: last.lon + wrap(p.lon - last.lon),
          nm: a.nm + ((b.nm - a.nm) * j) / n,
        })
      }
    }
    this.followButton.disabled = false
    if (this.following) this.refresh()
    else this.fit()
  }
  setFollow(on: boolean) {
    this.following = on
    this.followButton.setAttribute('aria-pressed', String(on))
    this.followButton.title = on ? 'Stop following aircraft' : 'Follow aircraft at current zoom'
    if (on) {
      this.fitted = false
      this.hover = -1
      this.hideFix()
      this.refresh()
    }
  }
  // Aim at the largest unobscured rectangle. Moving a panel or opening the radio
  // can change the target pixel, without changing map scale or projection.
  private followPosition() {
    const frame = this.canvas.getBoundingClientRect()
    let spaces = [frame]
    for (const panel of this.panels) {
      if (panel.hidden) continue
      const r = panel.getBoundingClientRect()
      const next: DOMRect[] = []
      for (const a of spaces) {
        if (a.right <= r.left || a.left >= r.right || a.bottom <= r.top || a.top >= r.bottom) {
          next.push(a)
          continue
        }
        if (r.left > a.left) next.push(new DOMRect(a.x, a.y, r.left - a.left, a.height))
        if (r.right < a.right) next.push(new DOMRect(r.right, a.y, a.right - r.right, a.height))
        if (r.top > a.top) next.push(new DOMRect(a.x, a.y, a.width, r.top - a.top))
        if (r.bottom < a.bottom) next.push(new DOMRect(a.x, r.bottom, a.width, a.bottom - r.bottom))
      }
      spaces = next
    }
    const score = (r: DOMRect) => r.width * r.height * Math.min(200, r.width, r.height)
    const best = spaces.sort((a, b) => score(b) - score(a))[0] ?? frame
    const { point, nm } = flightState(this.plan, this.progress)
    const near = this.samples.find((s) => s.nm >= nm) ?? this.samples.at(-1)!
    const x = best.left + best.width / 2 - frame.left
    const y = best.top + best.height / 2 - frame.top
    this.lon = near.lon + wrap(point.lon - near.lon) + (this.width / 2 - x) / this.scale
    this.lat = point.lat + (y - this.height / 2) / (this.scale * this.aspect)
  }
  fit() {
    this.setFollow(false)
    this.fitted = true
    this.hideFix()
    this.hover = -1
    if (!this.samples.length) {
      this.refresh()
      return
    }
    const [west, east] = extent(this.samples.map((p) => p.lon))
    const [south, north] = extent(this.samples.map((p) => p.lat))
    const w = this.width,
      h = this.height,
      phone = w <= 760
    const panel = document.getElementById('planner')!
    const inset = phone ? 0 : panel.offsetLeft + panel.offsetWidth + 8
    const overlay = document.querySelector<HTMLElement>('.overlay:not([hidden])')
    const reserved = overlay && overlay.offsetHeight > 130 && w > 1000 ? w - overlay.offsetLeft : 0
    const left = inset + (phone ? 44 : Math.min(92, w * 0.06)),
      right = w - (phone ? 44 : reserved ? reserved + 50 : Math.min(136, w * 0.09))
    const player = document.getElementById('playback')!
    const room = player.offsetTop
    const top = Math.min(phone ? 128 : 152, Math.max(phone ? 84 : 32, room * 0.25))
    const bottom = Math.max(top + 12, room - 66)
    this.aspect = 1 / Math.max(0.33, Math.cos(((south + north) * rad) / 2))
    this.scale = Math.max(
      0.8,
      Math.min(
        (right - left) / Math.max(east - west, 0.01),
        (bottom - top) / (this.aspect * Math.max(north - south, 0.01)),
        270,
      ),
    )
    this.lon = (east + west) / 2 + (w - left - right) / (2 * this.scale)
    this.lat = (north + south) / 2 - (h - top - bottom) / (2 * this.scale * this.aspect)
    this.refresh()
  }
  xy(lon: number, lat: number): XY {
    return {
      x: this.width / 2 + (lon - this.lon) * this.scale,
      y: this.height / 2 + (this.lat - lat) * this.scale * this.aspect,
    }
  }
  tile(key: string) {
    let img = this.tiles.get(key)
    if (!img) {
      img = new Image()
      img.onload = () => this.refresh()
      img.src = '/terrain/' + key + '.webp'
      this.tiles.set(key, img)
    }
    return img
  }
  refresh() {
    if (!this.frame)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0
        this.drawBase()
        this.drawFlight()
      })
  }
  drawAirways(
    c: CanvasRenderingContext2D,
    reserve: (x: number, y: number, w: number, h: number) => boolean,
  ) {
    if (!this.network) return
    const { fixes, edges } = this.network
    const labels: { x: number; y: number; text: string }[] = []
    const world = 360 * this.scale
    const high = new Path2D(),
      low = new Path2D()
    for (let i = 0; i < fixes.length; i++) {
      const a = fixes[i]
      const p = this.xy(a.lon, a.lat)
      for (const edge of edges[i]) {
        if (edge.to <= i || edge.via.startsWith('NAT ')) continue
        const b = fixes[edge.to]
        const q = this.xy(a.lon + wrap(b.lon - a.lon), b.lat)
        if (Math.max(p.y, q.y) < 0 || Math.min(p.y, q.y) > this.height) continue
        const path = edge.high ? high : low
        // Project the shortest longitude interval into each visible copy of the world.
        const start = Math.ceil(-Math.max(p.x, q.x) / world)
        const end = Math.floor((this.width - Math.min(p.x, q.x)) / world)
        for (let copy = start; copy <= end; copy++) {
          const dx = world * copy
          path.moveTo(p.x + dx, p.y)
          const steps = Math.ceil(edge.cost / (this.scale < 10 ? 100 : 35))
          for (let j = 1; j < steps; j++) {
            const v = along(a, b, j / steps),
              m = this.xy(a.lon + wrap(v.lon - a.lon), v.lat)
            path.lineTo(m.x + dx, m.y)
          }
          path.lineTo(q.x + dx, q.y)
          if (this.scale > 25 && Math.hypot(q.x - p.x, q.y - p.y) > 68) {
            const v = along(a, b, 0.5),
              mid = this.xy(a.lon + wrap(v.lon - a.lon), v.lat)
            mid.x += dx
            if (
              mid.x > 0 &&
              mid.x < this.width &&
              mid.y > 0 &&
              mid.y < this.height &&
              reserve(mid.x, mid.y, edge.via.length * 3 + 10, 12)
            )
              labels.push({ ...mid, text: edge.via })
          }
        }
      }
    }
    c.save()
    c.lineWidth = 0.75
    c.strokeStyle = this.scale < 10 ? '#99b4de25' : this.scale < 30 ? '#99b4de44' : '#99b4de66'
    c.stroke(low)
    c.lineWidth = 0.95
    c.strokeStyle = this.scale < 10 ? '#85c8ff36' : this.scale < 30 ? '#85c8ff66' : '#85c8ff94'
    c.stroke(high)
    c.font = '500 10px ' + mono
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    for (const { x, y, text } of labels) {
      const w = text.length * 6 + 8
      c.fillStyle = '#16283c'
      c.fillRect(x - w / 2, y - 7, w, 14)
      c.fillStyle = '#9cc8ef'
      c.fillText(text, x, y)
    }
    c.restore()
  }

  addMarker(x: number, y: number, point: Waypoint | Airport) {
    // Screen-space cells keep hover and tap checks local even at world zoom.
    const key = Math.floor(x / 32) + Math.floor(y / 32) * 65536
    let cell = this.fixCells.get(key)
    if (!cell) this.fixCells.set(key, (cell = []))
    cell.push({ point, x, y })
  }

  drawAirports(
    c: CanvasRenderingContext2D,
    reserve: (x: number, y: number, w: number, h: number) => boolean,
  ) {
    const sim = this.simulation,
      world = 360 * this.scale
    c.save()
    c.font = '500 11px ' + mono
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    const labels: { x: number; y: number; code: string; color: string }[] = []
    const green = '#74eaa9'
    if (this.layers.diversions && sim) {
      const { airport, point } = sim.peak
      const lon = this.lon + wrap(airport.lon - this.lon)
      const a = this.xy(lon, airport.lat)
      const b = this.xy(lon + wrap(point.lon - airport.lon), point.lat)
      const color = sim.gaps.length ? '#ff7774' : green
      c.beginPath()
      c.moveTo(a.x, a.y)
      for (let i = 1; i <= 32; i++) {
        const v = along(airport, point, i / 32)
        const m = this.xy(lon + wrap(v.lon - airport.lon), v.lat)
        c.lineTo(m.x, m.y)
      }
      c.strokeStyle = color
      c.lineWidth = 2
      c.setLineDash([3, 4])
      c.stroke()
      c.setLineDash([])
      dot(c, b.x, b.y, 8, '#101a2580', color, 2)
    }
    const draw = (a: Airport, alternate: boolean) => {
      const y = this.height / 2 + (this.lat - a.lat) * this.scale * this.aspect
      if (y < 0 || y > this.height) return
      const px = this.width / 2 + (a.lon - this.lon) * this.scale
      const important = alternate || a.size === 0
      const big = this.scale >= 42
      const r = alternate
        ? 5
        : important
          ? big
            ? 5
            : 3.7
          : a.size === 1
            ? big
              ? 3.7
              : 2.1
            : big
              ? 2.3
              : 1.25
      const color = alternate ? green : important ? '#dbc4ff' : '#c39aff'
      for (let x = px - world * Math.floor(px / world); x <= this.width; x += world) {
        this.addMarker(x, y, a)
        if (r < 3) dot(c, x, y, r, a.size === 1 ? '#bb93f1ba' : '#c7a3f588')
        else {
          dot(c, x, y, r, '#141e32', color, 1.5)
          c.lineWidth = 1.6
          c.strokeStyle = color
          c.beginPath()
          c.moveTo(x - r * 0.55, y + r * 0.55)
          c.lineTo(x + r * 0.55, y - r * 0.55)
          c.stroke()
        }
        if (alternate || this.scale >= (a.size === 0 ? 10 : a.size === 1 ? 40 : 105))
          labels.push({ x, y: y - 13, code: a.code, color })
      }
    }
    const candidates = this.layers.diversions ? sim?.candidates : undefined
    if (this.layers.airports) {
      // Draw small fields first so major airport symbols remain distinct.
      for (let i = this.airports.length - 1; i >= 0; i--) {
        const a = this.airports[i]
        if (!candidates?.has(a)) draw(a, false)
      }
    }
    if (candidates) for (const airport of candidates) draw(airport, true)
    // Major and diversion airports are drawn last but get label space first.
    for (const { x, y, code, color } of labels.reverse()) {
      if (!reserve(x, y, 21, 12)) continue
      c.strokeStyle = '#0e1629'
      c.lineWidth = 3
      c.strokeText(code, x, y)
      c.fillStyle = color
      c.fillText(code, x, y)
    }
    c.restore()
  }

  drawWaypoints(
    c: CanvasRenderingContext2D,
    reserve: (x: number, y: number, w: number, h: number) => boolean,
  ) {
    const world = 360 * this.scale
    const size = this.scale < 10 ? 0.9 : this.scale < 26 ? 1.15 : this.scale < 55 ? 2 : 3.4
    const triangles = new Path2D()
    const labels: { x: number; y: number; text: string }[] = []
    c.save()
    c.fillStyle = this.scale < 10 ? '#f6c77a62' : this.scale < 26 ? '#ffcf8496' : '#ffd996bd'
    for (const point of this.waypoints) {
      const y = this.height / 2 + (this.lat - point.lat) * this.scale * this.aspect
      if (y < 0 || y > this.height) continue
      const px = this.width / 2 + (point.lon - this.lon) * this.scale
      for (let x = px - world * Math.floor(px / world); x <= this.width; x += world) {
        this.addMarker(x, y, point)
        if (size < 3) c.fillRect(x - size / 2, y - size / 2, size, size)
        else {
          triangles.moveTo(x, y - size)
          triangles.lineTo(x + size, y + size * 0.75)
          triangles.lineTo(x - size, y + size * 0.75)
          triangles.closePath()
        }
        if (this.scale >= 42 && reserve(x, y - 12, point.code.length * 3.3 + 5, 9)) {
          labels.push({ x, y: y - 12, text: point.code })
        }
      }
    }
    c.fillStyle = '#172636'
    c.fill(triangles)
    c.strokeStyle = '#ffcd7c'
    c.lineWidth = 1.15
    c.stroke(triangles)
    c.font = '500 10px ' + mono
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineWidth = 3
    c.strokeStyle = '#112337'
    c.fillStyle = '#ffda9a'
    for (const { x, y, text } of labels) {
      c.strokeText(text, x, y)
      c.fillText(text, x, y)
    }
    c.restore()
  }
  hideFix() {
    this.sectorTip.hidden = true
    this.activeFix = undefined
    this.fixInfo.hidden = true
  }
  showFix(p: XY, radius: number) {
    let nearest: typeof this.activeFix
    const key = Math.floor(p.x / 32) + Math.floor(p.y / 32) * 65536
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const cell = this.fixCells.get(key + dy * 65536 + dx)
        if (!cell) continue
        for (const marker of cell) {
          const d = Math.hypot(marker.x - p.x, marker.y - p.y)
          if (d < radius) {
            nearest = marker
            radius = d
          }
        }
      }
    if (nearest === this.activeFix || !this.network) return
    if (!nearest) {
      this.hideFix()
      return
    }
    this.activeFix = nearest
    const { point, x, y } = nearest
    const box = this.fixInfo
    const isAirport = 'runway' in point
    const alternate = isAirport && this.layers.diversions && this.simulation?.candidates.has(point)
    box.classList.toggle('airfield', isAirport)
    box.classList.toggle('alternate', !!alternate)
    if (isAirport) {
      box.querySelector('b')!.textContent =
        [point.iata, point.icao].filter(Boolean).join(' · ') + (alternate ? ' · Diversion' : '')
      box.querySelector('span')!.textContent = point.name + ' · ' + point.country
      box.querySelector('div')!.textContent = point.runway
        ? 'Paved runway · ' + point.runway.toLocaleString('en-US') + ' ft'
        : 'No paved runway listed'
    } else {
      const { coordinates, airways } = waypointDetails(point, this.network)
      const onRoute =
        this.layers.waypoints &&
        this.plan?.stops.find(
          (stop) => stop.code === point.code && stop.lat === point.lat && stop.lon === point.lon,
        )
      box.querySelector('b')!.textContent =
        point.code + (onRoute ? ' · ' + Math.round(onRoute.nm) + ' NM' : '')
      box.querySelector('span')!.textContent = coordinates
      box.querySelector('div')!.textContent = airways.join(' · ')
    }
    box.hidden = false
    const topClearance = this.width <= 760 ? 75 : 0
    const top = y < box.offsetHeight + 18 + topClearance ? y + 15 : y - box.offsetHeight - 15
    const tools = document.querySelector<HTMLElement>('.tools')!
    const right = top < tools.offsetTop + tools.offsetHeight ? tools.offsetLeft : this.width
    const planner = document.getElementById('planner')!
    const left =
      this.width > 760 && top < planner.offsetTop + planner.offsetHeight
        ? planner.offsetLeft + planner.offsetWidth
        : 0
    box.style.left =
      Math.max(left + 6, Math.min(right - box.offsetWidth - 6, x - box.offsetWidth / 2)) + 'px'
    box.style.top = top + 'px'
  }
  drawBase() {
    if (this.following) this.followPosition()
    const w = this.width,
      h = this.height,
      s = this.scale,
      sy = s * this.aspect
    const c = this.base.getContext('2d')!
    c.fillStyle = '#0a1728'
    c.fillRect(0, 0, w, h)
    const west = this.lon - w / (2 * s),
      east = this.lon + w / (2 * s)
    const north = this.lat + h / (2 * sy),
      south = this.lat - h / (2 * sy)
    const world = this.tile('world')
    const boxes: number[][] = []
    const reserve = (x: number, y: number, half: number, r: number) => {
      if (boxes.some(([a, b, l, m]) => Math.abs(a - x) < l + half && Math.abs(b - y) < m + r))
        return false
      boxes.push([x, y, half, r])
      return true
    }
    const offset = this.following
      ? 0
      : 360 * Math.round((this.lon - this.samples[Math.floor(this.samples.length / 2)]?.lon) / 360) || 0
    if (this.plan) {
      let prev = this.samples[0].lon
      this.points = this.plan.stops.map((p) => {
        prev += wrap(p.lon - prev)
        return this.xy(prev + offset, p.lat)
      })
      for (const p of this.samples) {
        const { x, y } = this.xy(p.lon + offset, p.lat)
        boxes.push([x, y, 11, 23])
      }
      for (const { x, y } of [this.points[0], this.points.at(-1)!]) boxes.push([x, y, 44, 62])
    }
    for (let k = Math.floor((west + 180) / 360); k <= Math.floor((east + 180) / 360); k++) {
      const l = k * 360 - 180
      const corner = this.xy(l, 90)
      if (world.naturalWidth) c.drawImage(world, corner.x, corner.y, 360 * s, 180 * sy)
      if (s > 4) {
        for (let j = 0; j < 6; j++)
          for (let i = 0; i < 12; i++) {
            const start = l + i * 30,
              lat = 90 - j * 30
            if (start > east || start + 30 < west || lat < south || lat - 30 > north) continue
            const tile = this.tile(i + '-' + j)
            if (!tile.naturalWidth) continue
            const a = this.xy(start, lat),
              b = this.xy(start + 30, lat - 30)
            c.drawImage(tile, a.x, a.y, b.x - a.x + 0.4, b.y - a.y + 0.4)
          }
      }
      c.save()
      const origin = this.xy(k * 360, 0)
      c.translate(origin.x, origin.y)
      c.scale(s, sy)
      if (this.layers.borders)
        this.lines.forEach((lines, i) => {
          c.lineWidth = [0.62, 0.72, 1.05][i] / s
          c.strokeStyle = ['#48729365', '#879eb853', '#a0b7cf91'][i]
          for (const line of lines) {
            if (
              line.left + 360 * k > east ||
              line.right + 360 * k < west ||
              line.top < south ||
              line.bottom > north
            )
              continue
            c.stroke(line.path)
          }
        })
      c.restore()
      if (this.layers.cities)
        for (const [idx, group] of [this.labels.countries, this.labels.places].entries()) {
          const nation = idx === 0
          for (const [name, x, y, rank, minZoom, cap] of group) {
            if (
              nation
                ? rank > Math.log2((s * 360) / 256) + 0.3
                : minZoom > Math.log2((s * 360) / 256) + 0.75 && rank < 1000000 && !cap
            )
              continue
            const p = this.xy(x + k * 360, y)
            if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue
            const big = rank >= 1800000 || cap
            const size = nation ? 13 : big ? 12 : 11
            const half = name.length * (nation ? 6 : 3.25)
            const labelY = p.y + (nation ? 0 : 12)
            if (!reserve(p.x, labelY, half + (nation ? 18 : 12), nation ? 19 : 15)) continue
            c.textAlign = 'center'
            c.textBaseline = 'middle'
            c.font = (nation ? '600 ' : big ? '500 ' : '400 ') + size + 'px ' + sans
            c.letterSpacing = nation ? '3.2px' : '0px'
            if (!nation) dot(c, p.x, p.y, big ? 2.2 : 1.65, '#a2b6c8', '#182d41')
            const label = nation ? name.toUpperCase() : name
            c.lineWidth = 3
            c.strokeStyle = '#16283c99'
            c.strokeText(label, p.x, labelY)
            c.fillStyle = nation ? '#91a8bdcc' : big ? '#c0cddb' : '#a7b9cb'
            c.fillText(label, p.x, labelY)
            c.letterSpacing = '0px'
          }
        }
    }
    if (this.layers.sectors && this.airspace) this.drawSectors(c, west, east, south, north, reserve)
    this.fixCells.clear()
    if (this.layers.range && this.simulation) this.drawRange(c, west, east)
    if (this.layers.airways) this.drawAirways(c, reserve)
    if (this.layers.fixes) this.drawWaypoints(c, reserve)
    if (this.layers.airports || this.layers.diversions) this.drawAirports(c, reserve)
    if (this.layers.grid) {
      c.beginPath()
      const gap = s > 90 ? 1 : s > 15 ? 5 : s > 6 ? 10 : 30
      for (let x = Math.ceil(west / gap) * gap; x < east; x += gap) {
        const p = this.xy(x, 0)
        c.moveTo(p.x, 0)
        c.lineTo(p.x, h)
      }
      for (let y = Math.ceil(south / gap) * gap; y < north; y += gap) {
        const p = this.xy(0, y)
        c.moveTo(0, p.y)
        c.lineTo(w, p.y)
      }
      c.strokeStyle = '#d0f2ff20'
      c.lineWidth = 1
      c.stroke()
    }
    const unit = distance({ lat: this.lat, lon: 0 }, { lat: this.lat, lon: 80 / s })
    const scale =
      [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].filter((x) => x <= unit).at(-1) || 1
    const el = document.getElementById('scale')!
    el.textContent = scale + ' NM'
    el.style.width = Math.min(110, (80 * scale) / unit) + 'px'
  }
  drawSectors(
    c: CanvasRenderingContext2D,
    west: number,
    east: number,
    south: number,
    north: number,
    reserve: (x: number, y: number, half: number, r: number) => boolean,
  ) {
    c.save()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = '500 11px ' + mono
    const labels = new Set<string>()
    // Paint broad regions behind more detailed altitude slices.
    const blocks = this.airspace!.blocks
    for (let i = blocks.length - 1; i >= 0; i--) {
      const s = blocks[i]
      if (s.min > this.sectorLevel || s.max < this.sectorLevel || s.south > north || s.north < south)
        continue
      const active = s === this.currentSector
      const coarse = s.type === 'FIR'
      if (!active && s.area * this.scale * this.scale * this.aspect < 14) continue
      for (let k = Math.ceil((west - s.east) / 360); k <= (east - s.west) / 360; k++) {
        const offset = k * 360
        c.beginPath()
        for (let j = 0; j < s.points.length; j += 2) {
          const p = this.xy(s.points[j] + offset, s.points[j + 1])
          c.lineTo(p.x, p.y)
        }
        c.closePath()
        c.setLineDash(coarse ? [5, 5] : [])
        if (active) {
          c.fillStyle = coarse ? '#9eabc820' : '#559aff40'
          c.fill()
        }
        c.strokeStyle = active ? '#99caff' : coarse ? '#b7c9e28c' : '#86b7ff75'
        c.lineWidth = active ? 2 : 1
        c.stroke()
        if (labels.has(s.id) || s.area * this.scale * this.scale * this.aspect < 7000) continue
        const lon = (s.east + s.west) / 2,
          lat = (s.north + s.south) / 2
        const { x, y } = this.xy(lon + offset, lat)
        if (
          x < 40 ||
          x > this.width - 40 ||
          y < 10 ||
          y > this.height - 10 ||
          !contains(s, { lat, lon })
        )
          continue
        const code = s.id.split('/').at(-1)!
        const label = coarse
          ? code + ' · REG'
          : s.frequency && this.scale >= 26
            ? code + ' · ' + s.frequency
            : code
        if (!reserve(x, y, label.length * 3.5 + 8, 12)) continue
        labels.add(s.id)
        c.setLineDash([])
        c.lineWidth = 3
        c.strokeStyle = '#0c1f36'
        c.strokeText(label, x, y)
        c.fillStyle = active ? '#dff5ff' : '#aaceff'
        c.fillText(label, x, y)
      }
    }
    c.restore()
  }
  identifySector(p: XY) {
    const lon = this.lon + (p.x - this.width / 2) / this.scale
    const lat = this.lat - (p.y - this.height / 2) / (this.scale * this.aspect)
    const s = this.airspace?.at({ lon, lat }, this.sectorLevel * 100)
    if (!s) return
    const box = this.sectorTip
    box.querySelector('b')!.textContent = s.name + (s.frequency ? ' · ' + s.frequency : '')
    box.querySelector('span')!.textContent = descriptor(s)
    box.querySelector('small')!.textContent = limits(s) + ' · Simulation'
    box.hidden = false
    box.style.left = Math.max(6, Math.min(this.width - box.offsetWidth - 6, p.x + 16)) + 'px'
    box.style.top =
      Math.max(5, Math.min(this.height - box.offsetHeight - 5, p.y - box.offsetHeight - 10)) + 'px'
  }
  get activeLeg() {
    return this.plan.legs && this.progress * this.plan.minutes >= this.plan.legs[0].minutes ? 1 : 0
  }
  drawRange(c: CanvasRenderingContext2D, west: number, east: number) {
    const origin = (this.plan.legs?.[this.activeLeg] ?? this.plan).stops[0]
    const { bands, north, south } = rangeBands(origin, this.simulation!.aircraft.range)
    c.save()
    c.strokeStyle = '#8fd8ff'
    c.lineWidth = 1.8
    c.setLineDash([8, 5])
    c.fillStyle = '#62c9ff10'
    for (
      let k = Math.floor((west - origin.lon + 180) / 360);
      k <= Math.floor((east - origin.lon + 180) / 360);
      k++
    ) {
      const center = origin.lon + k * 360
      const line = (lat: number, delta: number) => {
        const { x, y } = this.xy(center + delta, lat)
        c.lineTo(x, y)
      }
      c.beginPath()
      line(south, -bands[0].span)
      for (const b of bands) line(b.lat, -b.span)
      line(north, -bands.at(-1)!.span)
      line(north, bands.at(-1)!.span)
      for (let j = bands.length - 1; j >= 0; j--) line(bands[j].lat, bands[j].span)
      line(south, bands[0].span)
      c.fill()
      for (const sign of [-1, 1]) {
        c.beginPath()
        for (const b of bands) line(b.lat, sign * b.span)
        c.stroke()
      }
    }
    c.restore()
  }
  drawFlight() {
    if (!this.plan || this.points.length !== this.plan.stops.length) return
    const c = this.canvas.getContext('2d')!,
      stops = this.plan.stops
    c.clearRect(0, 0, this.width, this.height)
    const { nm, point, i } = flightState(this.plan, this.progress)
    const first = this.points[0],
      last = this.points.at(-1)!
    const offset = first.x - this.xy(this.samples[0].lon, 0).x
    const nextSample = this.samples.findIndex((p) => p.nm >= nm)
    const idx = nextSample < 0 ? this.samples.length - 1 : nextSample
    const near = this.samples[idx].lon
    const pos = this.xy(0, point.lat)
    pos.x = this.xy(near + wrap(point.lon - near), 0).x + offset
    const pts = this.samples.map((p) => {
      const xy = this.xy(p.lon, p.lat)
      xy.x += offset
      return xy
    })
    c.save()
    c.lineCap = 'round'
    c.lineJoin = 'round'
    function path(points: XY[], color: string, width: number, dash: number[] = []) {
      c.beginPath()
      c.setLineDash(dash)
      for (const p of points) c.lineTo(p.x, p.y)
      c.strokeStyle = color
      c.lineWidth = width
      c.stroke()
      c.setLineDash([])
    }
    if (this.simulation?.rerouted) {
      const original = this.simulation.original.stops
      const baseline = [first]
      let lon = original[0].lon
      for (let j = 1; j < original.length; j++) {
        const a = original[j - 1],
          b = original[j],
          n = Math.ceil((b.nm - a.nm) / 20)
        for (let k = 1; k <= n; k++) {
          const p = along(a, b, k / n)
          lon += wrap(p.lon - lon)
          const xy = this.xy(lon, p.lat)
          baseline.push({ x: xy.x + offset, y: xy.y })
        }
      }
      path(baseline, '#ebeff789', 1.65, [4, 6])
    }
    path(pts, '#03192596', 6)
    path([pos, ...pts.slice(idx)], '#7ef6ed', 2.5, [6, 6])
    c.shadowColor = '#1ceadaaa'
    c.shadowBlur = 10
    path([...pts.slice(0, idx), pos], aqua, 3.5)
    c.shadowBlur = 0
    const gaps = this.simulation?.gaps ?? []
    if (this.simulation?.overRange) path(pts, '#ffb178', 3, [7, 5])
    if (gaps.length) {
      for (let j = 1; j < pts.length; j++) {
        if (gaps.some((g) => g.start < this.samples[j].nm && g.end > this.samples[j - 1].nm))
          path([pts[j - 1], pts[j]], '#ff7474', 4)
      }
    }
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y)
    const via = this.plan.legs ? this.plan.legs[0].stops.length - 1 : -1
    const legs = this.plan.legs ?? [this.plan]
    const passed = new Set(legs.flatMap((leg, k) => flown(leg).map((i) => i + (k && via))))
    if (this.layers.waypoints) {
      let label = first,
        previous = first
      for (let j = 1; j < stops.length - 1; j++) {
        const p = this.points[j]
        // The path skips a few stops, mostly beside an airport.
        if (!passed.has(j)) continue
        if (via >= 0 && dist(p, this.points[via]) < 54) continue
        if (dist(p, previous) < 13 || dist(p, last) < 17 || dist(p, pos) < 20) continue
        previous = p
        dot(c, p.x, p.y, 3.4, '#102532', aqua, 1.7)
        if (dist(p, label) < 82 || dist(p, last) < 76 || dist(p, pos) < 44) continue
        label = p
        c.font = '500 11px ' + mono
        c.fillStyle = '#affff8'
        c.strokeStyle = '#0b2235'
        c.lineWidth = 3
        const before = this.points[j - 1],
          after = this.points[j + 1]
        const steep = Math.abs(after.y - before.y) > 0.6 * Math.abs(after.x - before.x)
        const lx = steep ? p.x + (p.x > this.width - 65 ? -36 : 36) : p.x,
          ly = steep ? p.y : p.y - 16
        c.strokeText(stops[j].code, lx, ly)
        c.fillText(stops[j].code, lx, ly)
      }
    }
    for (const [p, stop] of [
      [first, stops[0]],
      [last, stops.at(-1)!],
      [this.points[via], stops[via]],
    ] as const) {
      if (!p) continue
      dot(c, p.x, p.y, 15, '#3dddd52e', '#6afff388')
      dot(c, p.x, p.y, 7, '#0c2433', aqua, 3)
      dot(c, p.x, p.y, 2.5, 'white')
      const w = stop.code.length * 10 + 22
      const other = p === first ? last : first
      const above = p === this.points[via] || other.y - p.y > Math.abs(p.x - other.x) * 0.5
      const labelY = p.y + (above ? -35 : 35)
      c.beginPath()
      c.roundRect(p.x - w / 2, labelY - 14, w, 28, 6)
      c.fillStyle = '#0a1927'
      c.fill()
      c.strokeStyle = '#59e8df'
      c.lineWidth = 1
      c.stroke()
      c.font = '700 14px ' + sans
      c.fillStyle = 'white'
      c.fillText(stop.code, p.x, labelY)
    }
    c.save()
    c.translate(pos.x, pos.y)
    const start = pts[Math.max(0, idx - 1)],
      end = pts[idx] || this.points[i]
    const next = idx === 0 ? pts[1] : end
    if (next) c.rotate(Math.atan2(next.y - start.y, next.x - start.x) + Math.PI / 2)
    c.shadowColor = '#081223'
    c.shadowBlur = 7
    c.strokeStyle = '#071c2f'
    c.lineWidth = 2.3
    c.stroke(plane)
    c.fillStyle = 'white'
    c.fill(plane)
    c.restore()
    if (this.activeFix) {
      dot(
        c,
        this.activeFix.x,
        this.activeFix.y,
        5,
        'runway' in this.activeFix.point ? '#c6a0ff' : '#ffcd7c',
        '#fff',
        1.5,
      )
    }
    if (this.hover >= 0 && this.layers.waypoints) {
      const p = this.points[this.hover],
        s = stops[this.hover]
      const text = s.code + ' · ' + (s.via || 'Origin') + ' · ' + Math.round(s.nm) + ' NM'
      c.font = '500 12px ' + mono
      const w = c.measureText(text).width + 24
      const x = Math.min(this.width - w / 2 - 6, Math.max(w / 2 + 6, p.x))
      c.beginPath()
      c.roundRect(x - w / 2, p.y - 55, w, 32, 7)
      c.fillStyle = '#081520'
      c.fill()
      c.fillStyle = 'white'
      c.fillText(text, x, p.y - 39)
      dot(c, p.x, p.y, 5, aqua, '#fff', 2)
    }
    c.restore()
  }
  inspect(index: number) {
    this.setFollow(false)
    this.fitted = false
    const target = this.plan.stops[index]
    this.hideFix()
    this.scale = Math.max(65, this.scale)
    const inset =
      this.width > 760 ? document.getElementById('planner')!.getBoundingClientRect().right : 0
    this.lon = target.lon - inset / (2 * this.scale)
    this.lat = target.lat - 36 / (this.scale * this.aspect)
    this.hover = index
    this.layers.waypoints = true
    this.refresh()
  }
  zoom(factor: number, x = this.width / 2, y = this.height / 2) {
    this.hideFix()
    if (!Number.isFinite(factor) || factor <= 0) return
    this.fitted = false
    const next = Math.max(Math.min(this.width / 360, 3), Math.min(460, this.scale * factor))
    if (!this.following) {
      this.lon += (x - this.width / 2) * (1 / this.scale - 1 / next)
      this.lat -= ((y - this.height / 2) * (1 / this.scale - 1 / next)) / this.aspect
    }
    this.scale = next
    this.refresh()
  }
  interactions() {
    const el = this.canvas
    const pointers = new Map<number, XY>()
    const coords = (e: MouseEvent) => ({
      x: e.clientX - el.getBoundingClientRect().left,
      y: e.clientY - el.getBoundingClientRect().top,
    })
    el.onwheel = (e) => {
      e.preventDefault()
      const { x, y } = coords(e)
      this.zoom(Math.exp(-e.deltaY * 0.002), x, y)
    }
    el.ondblclick = (e) => this.zoom(1.7, coords(e).x, coords(e).y)
    const identify = (p: XY, touch: boolean) => {
      const old = this.activeFix
      const radius = touch ? 15 : 8
      let index = -1,
        nearest = radius
      if (this.layers.waypoints) {
        for (let j = 1; j < this.points.length - 1; j++) {
          const q = this.points[j]
          const dist = Math.hypot(q.x - p.x, q.y - p.y)
          if (dist < nearest) {
            index = j
            nearest = dist
          }
        }
      }
      if (this.layers.fixes || this.layers.airports || this.layers.diversions) {
        this.showFix(p, nearest + 0.001)
        if (this.activeFix) index = -1
      } else this.hideFix()
      this.sectorTip.hidden = true
      if (this.layers.sectors && !this.activeFix && index < 0) this.identifySector(p)
      if (index !== this.hover || old !== this.activeFix) {
        this.hover = index
        this.drawFlight()
      }
    }
    let tap: XY | undefined
    el.onpointerdown = (e) => {
      tap = pointers.size ? undefined : coords(e)
      el.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, coords(e))
    }
    el.onpointermove = (e) => {
      const p = coords(e),
        old = pointers.get(e.pointerId)
      if (!old) {
        identify(p, false)
        return
      }
      if (tap && Math.hypot(tap.x - p.x, tap.y - p.y) < 4) return
      tap = undefined
      this.hideFix()
      this.hover = -1
      const other = [...pointers.values()].find((v) => v !== old)
      if (other) {
        this.zoom(
          Math.hypot(p.x - other.x, p.y - other.y) / (Math.hypot(old.x - other.x, old.y - other.y) || 1),
          other.x,
          other.y,
        )
      } else {
        if (this.following) this.setFollow(false)
        this.fitted = false
        this.lon -= (p.x - old.x) / this.scale
        this.lat = Math.max(-89, Math.min(89, this.lat + (p.y - old.y) / this.scale / this.aspect))
        this.refresh()
      }
      pointers.set(e.pointerId, p)
    }
    el.onpointerup = el.onpointercancel = (e) => {
      if (tap && e.type === 'pointerup') identify(tap, e.pointerType === 'touch')
      tap = undefined
      pointers.delete(e.pointerId)
    }
    el.onpointerleave = (e) => {
      if (e.pointerType === 'touch') return
      this.hideFix()
      this.hover = -1
      this.drawFlight()
    }
  }
}
