// Where a plane is sent from. Everything is worked out on this device with files from this site.
const region = new Intl.DisplayNames(['en'], { type: 'region' })
const country = code => { try { return region.of(code) } catch { return code } }

let world, cities
export const loadWorld = () => world ??= fetch('/world.json').then(r => r.json())

// 34,000 cities, fetched only when someone uses their location or types a city.
const loadCities = () => cities ??= fetch('/cities.txt').then(r => r.text()).then(text => {
  let code
  return text.split('\n').flatMap(line => {
    if (line[0] === '#') { code = line.slice(1); return [] }
    const [city, lat, lon, people] = line.split('|')
    return [{ city, code, lat: +lat, lon: +lon, people: +people }]
  })
})

export async function guessPlace() {
  const found = (await loadWorld()).zones[Intl.DateTimeFormat().resolvedOptions().timeZone]
  return found ? { city: found[0], country: country(found[1]), lat: found[2], lon: found[3] } : null
}

// The choice remembered on this device: a place, "none" for no stamp, or null.
export function savedPlace() {
  try { return JSON.parse(localStorage.getItem('place')) } catch { return null }
}

// Where this device is, for drawing only: the saved city if it has a position, else the time zone guess.
export const herePlace = async () => Number.isFinite(savedPlace()?.lat) ? savedPlace() : guessPlace()

export function distance(a, b) { // kilometres
  const rad = Math.PI / 180, h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)))
}

// The closest city. Within 25 km the biggest one wins, so a suburb shows the city people know.
export function nearestCity(list, here) {
  let best, score = Infinity
  for (const city of list) {
    if (Math.abs(city.lat - here.lat) > 6) continue
    const km = distance(here, city), points = km < 25 ? -city.people : km
    if (points < score) { score = points; best = city }
  }
  return best
}

const tidy = ({ city, code, lat, lon }) => ({ city, country: country(code), lat, lon })

// Asks the browser for the position. Only the city's name and coordinates are kept, never the position itself.
export async function locatePlace() {
  const { coords } = await new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, { maximumAge: 3_600_000, timeout: 15_000 }))
  const found = nearestCity(await loadCities(), { lat: coords.latitude, lon: coords.longitude })
  if (!found) throw new Error('No city nearby')
  return tidy(found)
}

// Turns "Paris" or "Paris, France" into a place. Unknown names are kept as typed, just without a pin on the globe.
export async function findPlace(text) {
  const [city, ...rest] = text.split(',').map(part => part.trim()), land = rest.join(', ')
  const plain = name => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const matches = (await loadCities()).filter(c => plain(c.city) === plain(city) && (!land || plain(country(c.code)) === plain(land) || plain(c.code) === plain(land)))
  return matches.length ? tidy(matches.reduce((a, b) => b.people > a.people ? b : a)) : { city, country: land }
}
