// Prepare the offline basemap from Natural Earth. Source URLs in docs/guide.md.
import sharp from 'sharp'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const features = (name) => JSON.parse(readFileSync('.cache/' + name + '.json')).features
const save = (name, obj) =>
  writeFileSync('public/data/' + name + '.json.gz', gzipSync(JSON.stringify(obj)))
const places = features('10m_populated_places_simple').map(({ properties: p }) => [
  p.name,
  p.longitude,
  p.latitude,
  p.pop_max,
  p.min_zoom,
  p.adm0cap,
])
const countries = features('50m_admin_0_countries').map(({ properties: p }) => [
  p.NAME === 'United States of America' ? 'United States' : p.NAME,
  p.LABEL_X,
  p.LABEL_Y,
  p.MIN_LABEL,
])
save('labels', {
  places: places.sort((a, b) => b[3] - a[3]),
  countries: countries.sort((a, b) => a[3] - b[3]),
})
function lines(name) {
  const paths = []
  for (const { geometry: g } of features(name)) {
    if (!g) continue
    for (const coords of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
      let x0,
        y0,
        points = []
      for (const [lon, lat] of coords) {
        const x = Math.round(lon * 100),
          y = Math.round(lat * 100)
        if (x === x0 && y === y0) continue
        points.push(x, y)
        x0 = x
        y0 = y
      }
      if (points.length > 2) paths.push(points)
    }
  }
  return paths
}
save('lines', [
  lines('50m_rivers_lake_centerlines'),
  lines('10m_admin_1_states_provinces_lines'),
  lines('10m_admin_0_boundary_lines_land'),
])
const width = 14400,
  height = 7200
function polygons(name, color) {
  let svg = ''
  for (const { geometry: g } of features(name)) {
    if (!g) continue
    for (const polygon of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      const path = polygon
        .map(
          (ring) =>
            'M' +
            ring
              .map(([x, y]) => Math.round((x + 180) * 400) / 10 + ',' + Math.round((90 - y) * 400) / 10)
              .join(' ') +
            'Z',
        )
        .join('')
      svg +=
        '<path fill="' +
        color +
        '" fill-rule="evenodd" stroke="#828282" stroke-width="1.1" d="' +
        path +
        '"/>'
    }
  }
  return svg
}
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14400" height="7200"><rect width="100%" height="100%" fill="black"/>' +
  polygons('10m_land', 'white') +
  polygons('10m_lakes', 'black') +
  '</svg>'
const mask = await sharp(Buffer.from(svg), { unlimited: true })
  .removeAlpha()
  .greyscale()
  .raw()
  .toBuffer()
const shade = await sharp('.cache/SR_HR.tif').greyscale().resize(width).raw().toBuffer()
const rgb = Buffer.alloc(width * height * 3)
for (let i = 0; i < mask.length; i++) {
  const v = mask[i] / 255
  const d = Math.max(-23, Math.min(32, (shade[i] - 205) * 0.88)) * v
  const outline = (0.5 - Math.abs(v - 0.5)) * 45
  rgb[i * 3] = 10 + v * 21 + d * 0.84 + outline
  rgb[i * 3 + 1] = 23 + v * 29 + d + outline * 1.5
  rgb[i * 3 + 2] = 40 + v * 29 + d + outline * 1.65
}
mkdirSync('public/terrain', { recursive: true })
const world = sharp(rgb, { raw: { width, height, channels: 3 } })
await world.clone().resize(2160).webp({ quality: 86 }).toFile('public/terrain/world.webp')
for (let y = 0; y < 6; y++)
  for (let x = 0; x < 12; x++) {
    await world
      .clone()
      .extract({ left: x * 1200, top: y * 1200, width: 1200, height: 1200 })
      .webp({ quality: 88 })
      .toFile('public/terrain/' + x + '-' + y + '.webp')
  }
