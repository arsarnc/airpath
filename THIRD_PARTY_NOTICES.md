# Third-party notices

Airpath includes work by others. Each item below keeps its own license. The [MIT License](LICENSE) covers only Airpath's own code.

## Data

| Files | Source | Terms |
| --- | --- | --- |
| `public/data/awy.dat.gz`, `fix.dat.gz` | [FlightGear](https://gitlab.com/flightgear/fgdata/-/tree/next/Navaids) and X-Plane, cycle 2013.10, © 2013 Robin A. Peel. Unmodified. | [GPL-2.0-or-later](public/data/COPYING.txt) |
| `public/data/runways.json.gz` | Adapted from OurAirports, FAA procedures and FlightGear `nav.dat.gz`, © 2013 Robin A. Peel | [GPL-2.0-or-later](public/data/COPYING.txt), because of the FlightGear part |
| `public/data/sectors.json.gz` | Adapted from the [VATGlasses Data Project](https://github.com/vatglasses-project/vatglasses-data/tree/310f29e7630fce8e0fb369034c9880cc3443242e) and its contributors. Coordinates were converted, default owners selected, and some blocks left out. | [CC BY-NC-SA 4.0](public/data/SECTORS-LICENSE.txt), **noncommercial** |
| `public/data/airports.json.gz`, `frequencies.json.gz` | Adapted from [OurAirports](https://ourairports.com/data/) | Public domain |
| `public/data/procedures.json.gz` | Adapted from FAA [Coded Instrument Flight Procedures](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/) | US government data. See the [FAA disclaimer](public/data/FAA-CIFP-Disclaimer.pdf). |
| `public/data/labels.json.gz`, `lines.json.gz`, `public/terrain/` | Adapted from [Natural Earth](https://www.naturalearthdata.com/) | Public domain |

Two generated files repeat some of this data:

- `public/review/index.html` includes runway data, FAA paths, and unit names and frequencies from the sector data.
- `docs/review/phrases.csv` and `docs/review/airports.csv` include names and frequencies from the sector data.

Treat both as noncommercial, and credit the sources above. The scripts that made every adapted file are in `scripts/`.

Aircraft figures in `src/fleet.ts` are individual facts from manufacturer pages and [OpenAP](https://github.com/junzis/openap) (LGPL-3.0). No OpenAP code is included.

## Voice clips

The files in `public/radio/` were generated with [Soniox](https://soniox.com/) text to speech. They are synthetic voices, not recordings of real people or real radio traffic. They are included for use in this app. Soniox's [terms](https://soniox.com/policies/terms-of-service) prohibit using generated speech to build datasets for developing or testing models or competing services.

## Libraries in the built site

| Library | License |
| --- | --- |
| [Lucide](https://lucide.dev/) icons, partly from Feather | [ISC and MIT](public/licenses/lucide.txt) |
| [Inter](https://github.com/rsms/inter) font, from Fontsource | [SIL OFL 1.1](public/licenses/inter.txt) |
| [IBM Plex Mono](https://github.com/IBM/plex) font, from Fontsource | [SIL OFL 1.1](public/licenses/ibm-plex-mono.txt) |

## Development tools

These are installed by npm and are not part of the built site: Vite, Prettier (MIT), TypeScript, Playwright, sharp (Apache-2.0, with libvips under LGPL-3.0-or-later), and their dependencies.
