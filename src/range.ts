import { rad, wrap, along, bearing, distance, type Plan, type Geo } from './route.ts'

// Solve the spherical law of cosines for longitude at each latitude.
// The edge can cross either pole, or enclose both on ultra-long flights.
export function rangeBands(origin: Geo, nm: number) {
  const angular = nm / 3440.065
  const degrees = angular / rad
  const south = origin.lat - degrees
  const north = origin.lat + degrees
  const low = -90 + Math.abs(90 + south)
  const high = 90 - Math.abs(90 - north)
  const bands = []
  const phi = origin.lat * rad
  for (let i = 0; i <= 720; i++) {
    const lat = low + ((high - low) * (1 - Math.cos((i * Math.PI) / 720))) / 2
    const c =
      (Math.cos(angular) - Math.sin(phi) * Math.sin(lat * rad)) / (Math.cos(phi) * Math.cos(lat * rad))
    const span =
      i === 0
        ? south < -90
          ? 180
          : 0
        : i === 720
          ? north > 90
            ? 180
            : 0
          : Math.acos(Math.max(-1, Math.min(1, c))) / rad
    bands.push({ lat, span })
  }
  return {
    bands,
    south: Math.max(-90, south),
    north: Math.min(90, north),
  }
}

// Inverse azimuthal equidistant projection. Every radial distance is to scale.
export function radialPoint(origin: Geo, east: number, north: number) {
  const rho = Math.hypot(east, north)
  if (!rho) return origin
  const a = rho / 3440.065
  const phi = origin.lat * rad
  const sin = Math.sin(a),
    cos = Math.cos(a)
  const lat = Math.asin(
    Math.min(1, Math.max(-1, Math.sin(phi) * cos + (Math.cos(phi) * sin * north) / rho)),
  )
  const lon =
    origin.lon + Math.atan2(east * sin, rho * Math.cos(phi) * cos - north * Math.sin(phi) * sin) / rad
  return { lat: lat / rad, lon: wrap(lon) }
}

export function drawDisk(
  canvas: HTMLCanvasElement,
  terrain: HTMLImageElement,
  leg: Plan,
  range: number,
) {
  const origin = leg.stops[0],
    end = leg.stops.at(-1)!
  const half = canvas.width / 2
  const extent = Math.min(Math.PI * 3440.065, Math.max(range * 1.21, distance(origin, end) * 1.16))
  const scale = half / extent
  const ctx = canvas.getContext('2d')!
  const source = document.createElement('canvas')
  source.width = terrain.naturalWidth
  source.height = terrain.naturalHeight
  const base = source.getContext('2d')!
  base.drawImage(terrain, 0, 0)
  const raster = base.getImageData(0, 0, source.width, source.height).data
  const pixels = ctx.createImageData(canvas.width, canvas.height)
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const east = (x - half) / scale,
        north = (half - y) / scale
      const d = Math.hypot(east, north)
      if (d > extent) continue
      const p = radialPoint(origin, east, north)
      const u = Math.floor(((p.lon + 180) / 360) * source.width) % source.width
      const v = Math.min(source.height - 1, Math.floor(((90 - p.lat) / 180) * source.height))
      const src = 4 * (v * source.width + u),
        dst = 4 * (y * canvas.width + x)
      const light = d <= range ? 1.46 : 0.83
      for (let i = 0; i < 3; i++) pixels.data[dst + i] = raster[src + i] * light
      pixels.data[dst + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  ctx.save()
  ctx.translate(half, half)
  const project = (p: Geo) => {
    const theta = bearing(origin, p) * rad
    const radius = distance(origin, p) * scale
    return { x: Math.sin(theta) * radius, y: -Math.cos(theta) * radius }
  }
  for (const r of [0.5, 1]) {
    ctx.beginPath()
    ctx.arc(0, 0, scale * range * r, 0, Math.PI * 2)
    ctx.strokeStyle = r === 1 ? '#9fe1ff' : '#9fe1ff65'
    ctx.lineWidth = r === 1 ? 3 : 1.5
    ctx.setLineDash([10, 8])
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.beginPath()
  ctx.moveTo(0, 0)
  for (let i = 1; i < leg.stops.length; i++) {
    const a = leg.stops[i - 1],
      b = leg.stops[i]
    const steps = Math.max(1, Math.ceil((b.nm - a.nm) / 12))
    for (let j = 1; j <= steps; j++) {
      const p = project(along(a, b, j / steps))
      ctx.lineTo(p.x, p.y)
    }
  }
  const color = leg.nm > range ? '#ffb178' : '#51e7d8'
  ctx.strokeStyle = color
  ctx.lineWidth = 5
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.font = 'bold 26px sans-serif'
  ctx.lineWidth = 7
  ctx.strokeStyle = '#081726'
  for (const point of [origin, end]) {
    const { x, y } = project(point)
    ctx.beginPath()
    ctx.arc(x, y, 9, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.stroke()
    ctx.fill()
    const labelY = y + (point === origin ? (project(end).y < 0 ? 43 : -22) : y < 0 ? -22 : 43)
    const labelX = Math.max(-half + 42, Math.min(half - 42, x))
    ctx.fillStyle = 'white'
    const baseline = Math.max(-half + 27, Math.min(half - 5, labelY))
    ctx.strokeText(point.code, labelX, baseline)
    ctx.fillText(point.code, labelX, baseline)
  }
  ctx.restore()
}
