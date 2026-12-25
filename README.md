# Airpath

A flight simulator that runs in your browser. Pick two airports and an aircraft, then watch the flight follow real airways from runway to runway, with simulated air traffic control calls you can hear.

**[Open Airpath](https://airpath.arsarn.workers.dev)** · [Airport review](https://airpath.arsarn.workers.dev/review/) · [About](https://airpath.arsarn.workers.dev/about/)

![Airpath showing a flight from San Francisco to New York with the ATC radio open](docs/images/airpath.jpg)

> **For simulation only.** Never use Airpath for real navigation or flight planning. Its airways date from 2013, and there is no live traffic, weather or airspace data.

## Features

- **Routes** between 11,532 airports, over historical airways and waypoints
- **72 aircraft** with range limits, diversion (ETOPS) limits and suggested refueling stops
- **Realistic flights** with climb, descent, approach speeds and runway alignment. Many US airports use published FAA paths.
- **ATC radio** with US and international wording, facility names, runways and frequencies, spoken by a controller and a pilot
- **Airspace sectors** that follow the aircraft's altitude
- **Airport review**, a page showing the runways, paths and calls at 4,148 airports
- Works on desktop and phones. It needs no account or API key.

## Run it

You need [Node.js](https://nodejs.org/) 24.2 or newer.

```bash
git clone https://github.com/arsarnc/airpath.git
cd airpath
npm ci
npm run dev
```

Open the address that Vite prints. The first flight, SFO to JFK, is ready to play. For the radio, open **ATC radio** and turn on **Voice**.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start a development server |
| `npm test` | Run the unit tests |
| `npm run test:browser` | Run the browser tests. Needs Google Chrome and a running development server. |
| `npm run build` | Check types and build the site into `dist/` |
| `npm run preview` | Serve the finished build |

To host the site, upload the contents of `dist/` (about 70 MB, mostly voice clips) to the root of a domain. It cannot load its data from a subfolder, so a GitHub Pages project address will not work.

The live site runs on Cloudflare Workers, which builds every push to `main` with `npm run build` and then runs:

```bash
npx wrangler deploy --assets=./dist --name=airpath --compatibility-date=2026-12-01
```

## Project layout

| Folder | Contents |
| --- | --- |
| `src/` | The app: routing, flight model, map, radio script and voice player |
| `public/data/` | Airports, runways, airways, sectors and frequencies |
| `public/radio/` | Voice clips, one for each phrase |
| `public/review/` | The generated airport review page |
| `public/about/` | The About page |
| `scripts/` | Tools that rebuild the data, voices and review page |
| `tests/` | Unit and browser tests |
| `docs/` | [Guide](docs/guide.md), [radio design](docs/radio-rewrite-plan.md) and review tables |

The [guide](docs/guide.md) explains every feature, how the simulation works, its limits, and how to refresh the data. You only need a [Soniox](https://soniox.com/) key to record new voice clips. Copy `.env.example` to `.env.local` and add it there.

## Licenses

Airpath's own code is under the [MIT License](LICENSE). That covers `src/`, `scripts/`, `tests/` and `index.html`.

**The MIT License does not cover** the bundled data, fonts, icons and voice clips. They keep their own terms, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Two matter most:

- **Airspace sectors** come from the VATGlasses Data Project under CC BY-NC-SA 4.0, which **does not allow commercial use**.
- **Airways and waypoints** come from FlightGear and X-Plane under the GNU GPL, version 2 or later.

The complete app is therefore for noncommercial use, unless you replace the sector data and rebuild the files made from it.

## Credits

[OurAirports](https://ourairports.com/), [FlightGear](https://www.flightgear.org/), Robin A. Peel, the [VATGlasses Data Project](https://github.com/vatglasses-project/vatglasses-data), the [FAA](https://www.faa.gov/), [Natural Earth](https://www.naturalearthdata.com/), [Lucide](https://lucide.dev/) and [Soniox](https://soniox.com/).
