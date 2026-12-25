# Airpath guide

Airpath is a 2D flight simulator. It runs in a browser with a local airport catalog, a historical airway network and a terrain map. It needs no API key. All map and flight data are served by the same local server.

## Run

Use Node.js 24 or newer and npm. With the dependencies already installed, run `npm run dev` and open the local address Vite prints. On a fresh checkout, run `npm ci` first.

The simulator starts with a paused SFO → JFK example at 70% progress, inside the modeled Chicago Center area. Enter an IATA or ICAO code, or search by city or airport name. Choose **Plot route** to start a new route at the departure airport.

- Use **Route details** to see the inbound airway for each waypoint, leg length and cumulative distance. Select any point to center the map on it. Airport endpoints use ICAO codes where available so they can be distinguished from nearby fixes.
- Open **Map layers** and turn on **Airports**. Purple symbols mark the airport catalog. Zoom in for more codes. Hover over or tap a marker to see the airport name, codes and longest listed paved runway.
- Turn on **Diversion airports** to highlight the nearest candidate fields along the active route in green. A dotted line connects the most remote sample to its nearest candidate.
- Enable **Airways & waypoints**. Blue lines show high and low airways. Gold markers show both airway points and standalone fixes. Use **All airways** or **All waypoints** to toggle them separately. **Route waypoints** controls the highlighted stops on your flight.
- Zoom in for names. Hover over or tap a gold marker to see the fix identifier, coordinates and connected airways. Labels thin out in crowded areas. Oceanic example tracks appear on the selected route only.
- Drag, scroll or pinch to explore. Choose **Follow aircraft** below the zoom buttons to keep the aircraft centered in the visible map at your current zoom. Playback, seeking, restarting and zooming keep tracking active. Drag the map, inspect a waypoint or choose **Fit route** to exit tracking. Select the tracking button again to stop following without zooming out.
- Press Play or Space to start or pause. Drag the timeline to seek. Select 1×, 10×, 20×, 30×, 60×, 300×, 600× or 1200×. At 300×, one second represents five simulated minutes. The clock in the top bar is actual UTC.
- Drag the heading of a dialog, the planner, aircraft card, radio or layers menu to reposition it. Drag the telemetry row to move the player. A reset arrow appears in the header for moved panels. A modal recenters when reopened. With a heading focused, use Alt + arrows to move and Alt + Home to reset.
- Recent routes are stored in this browser only, up to ten airport pairs.

## Aircraft and diversion scenarios

The initial profile is a Boeing 787-9 with a 180-minute diversion limit. Changing either selector recalculates the displayed flight. **Max diversion** opens a breakdown of the range, one-engine speed, limiting sample and runway assumption. Route history stores airport pairs, so reopening a pair applies the current settings.

Try **JFK → LHR** with the 787-9 at 180 and then 90 minutes. The tighter limit moves the simulated route north. Gray dashes show the original route. **SFO → HNL** at 120 minutes demonstrates a gap in the model. When a route cannot meet the selected constraints, the original path stays visible for comparison with a **Reference only** warning. Red shows gaps in diversion coverage and orange indicates an over-range path. Playback remains available for comparison.

### Aircraft information and maximum range

Use **Aircraft** in the header to show or hide the aircraft card. Click the aircraft name to expand or collapse the specifications and per-leg range usage. On phones, use the plane icon. The card and radio share space so opening one hides the other.

**Range radius** in Map layers draws a blue dashed boundary at the selected airplane’s modeled maximum distance from the current leg’s origin. On a one-stop trip the boundary moves to the refueling airport when the second leg begins. The lightly shaded region is within range. The boundary can wrap around the poles or surround an unreachable area on the opposite side of Earth. **View range** opens an azimuthal equidistant map centered on the departure airport, with half-range and maximum-range rings. On a one-stop trip switch legs to recenter on the refueling airport. The status compares the full airway path to the range. A destination inside the ring can still require too long an airway path.

[The fleet](../src/fleet.ts) contains 72 passenger profiles, including regional turboprops, regional jets, narrowbodies and widebodies. It includes legacy and announced variants. It does not track certification, fleet status or every weight, engine and cabin option. Maximum range is a nominal passenger figure in nautical miles. Some variants use rounded estimates. Cruise, altitude, diversion speed and runway cutoffs are illustrative simulation settings. No payload, winds, reserve policy or fuel planning are modeled.

Range references include the following manufacturer pages and aircraft data.

- Airbus [A220](https://www.aircraft.airbus.com/en/aircraft/a220), [A320 family](https://www.aircraft.airbus.com/en/aircraft/a320-family), [A330](https://www.airbus.com/sites/default/files/2025-04/Airbus-A330-Facts-and-Figures-April%202025.pdf), [A350](https://www.aircraft.airbus.com/en/aircraft/a350/a350-900) and [A380](https://www.airbus.com/en/products-services/commercial-aircraft/passenger-aircraft/a380)
- Boeing [737 NG](https://www.boeing.com/commercial/737ng), [737 MAX](https://www.boeing.com/commercial/737max), [777](https://www.boeing.com/Commercial/777), [777X](https://www.boeing.com/Commercial/777X) and [787](https://www.boeing.com/Commercial/787)
- [COMAC](https://english.comac.cc/products/), [Embraer E195-E2](https://www.embraer.com/media/q5sll1p5/e195-e2-spec.pdf), [CRJ series](https://mhirj.com/themes/bca/pdf/Bombardier_CRJ_Series_Brochure.pdf), [ATR](https://www.atr-aircraft.com/regional-mobility/regional-aircraft/atr-72-600/), [Dash 8](https://dehavilland.com/wp-content/uploads/2025/01/DHC_Dash8_SpecSheet_v9_DIGITAL.pdf) and [OpenAP aircraft data](https://github.com/junzis/openap/tree/master/openap/data/aircraft)

### Stopovers

Try **NRT → LAX** with **Airbus A320neo** and **180 min**. The nonstop exceeds modeled range. Select **Fly via CDB** for a landing at Cold Bay and a second departure. **Return to nonstop** restores the comparison. For a route already within the limits, choose **Find a stopover** to request a suggestion. Changing aircraft or ETOPS resets the comparison to nonstop.

When a nonstop exceeds either limit, the planner automatically checks up to 24 nearby scheduled airports, prioritizing low detour, balanced legs and larger airports. It skips stops too close to the endpoints and excludes trips over 1.5 times the original great-circle distance. It verifies both routes with the chosen range and diversion settings. The first match is offered. A failed search can miss viable stops outside the shortlist. Multiple stops are not modeled. Range resets at the stop, and the time estimate skips the turnaround. Confirming fuel availability or airport suitability is outside the simulation.

### ATC sectors and radio

**Map layers → ATC sectors** follows the aircraft altitude. Choose a fixed altitude to explore another slice without affecting radio playback. Blue lines show the sector outlines. The active block is shaded, and dashed borders indicate coarse regional coverage. Hover over or tap a block to inspect its altitude band, controller and available simulation frequency. Aircraft tracking and the radio remain active when the layer is hidden.

Open **ATC radio** and select the next handoff row to view a timeline. Select a row to seek to the corresponding simulated time. Try **BKK → SIN** with the default 787-9 to watch several sector changes within Bangkok Control and the transfer to Kuala Lumpur. You can also see the changes on **SFO → JFK**. Denver and Minneapolis use regional coverage in this snapshot. Missing channels are left blank. The timeline omits brief visits under 30 seconds.

- Each flight leg is sampled every 10 simulated seconds with bisection around changes. The model uses the aircraft's simulated altitude in hundreds of feet. Where polygons overlap it prioritizes terminal areas, then center sectors, radio stations and coarse regions. Among equivalent blocks it prefers the smaller footprint. Very short crossings may be missed.
- Transfers are based on a change in controller channel. Adjacent blocks with a shared controller and frequency stay on the same channel. The model follows one controller at a time, so only the controller in contact gives the next transfer. It suppresses transfers into unconfirmed frequencies, brief corner crossings and oceanic radio areas, and delays changes that are too close to scripted terminal events. After more than 8 minutes without coverage, the pilot checks in with the next controller without an instruction. It uses a 21-second lead for the instruction, followed by the readback, pilot check-in and acknowledgment. Times are simulated. Ordinary waypoint passages are quiet.
- Tower and departure transfers use the airport's published frequency when OurAirports lists one, and leave it out otherwise. Where several towers are listed by runway, the script picks the one for its runway. Many airports list one unit for arrivals and departures, so departure can share the approach frequency. Approach uses the ATC sector's frequency first.
- US frequencies are given to two decimal places. Elsewhere all six digits are used, or four when the last two are zeros.
- **Dialog** hides or shows the written calls. The station details and voice stay on, and the choice is remembered on this device.
- **Voice** is off by default. Enable it for automatic playback, or click any visible line to replay. With Voice on, **Slow to 1× during radio calls** is checked by default. Clear it to keep your chosen speed. At high playback speeds calls may be skipped to avoid overlapping audio. The log retains elapsed transmissions. Hiding the panel leaves the voice setting unchanged.
- The [script](../src/script.ts) follows US wording at US facilities and international wording elsewhere. It names the facility, runway and target altitude. There is no weather, so runways are chosen by direction of flight, length and available ILS data. A large airport without an ILS in the data gets an RNAV (US) or RNP approach, which is an assumption. Where the sector data has no named controller, the call says only Center or Control.
- The voices were generated with [Soniox](https://soniox.com/) text to speech, using Adrian (controller) and Claire (pilot), and frequency-filtered for the fictional Airpath 42 calls. Each phrase, such as "contact Oakland Center", is one clip in `public/radio/`. The app downloads only the clips a call needs and joins them. A frequency without a clip is read digit by digit. The radio does not connect to any live network.
- `node scripts/phrases.ts` lists every phrase the script can say in [phrases.csv](review/phrases.csv). `node scripts/review.ts` builds the site's **Airport review** [page](../public/review/index.html) with the runways, calls and paths at each scheduled airport. It draws paths with the app's own flight code. The site links to it from the header, opening at the flight's origin. Rebuild it after changing airport data or flight code.
- To record new or changed phrases, put `SONIOX_API_KEY` in `.env.local` and run `node --env-file=.env.local scripts/voices.ts`, which needs ffmpeg. It records only what is missing and stops at a spending limit. Finished recordings stay in `.cache/soniox-phrases`. Keep that folder, because recording everything again takes over an hour and costs about $3. Respell words that are read badly in [respell.json](../scripts/respell.json).

### Sector data and limitations

[VATGlasses Data Project contributors](https://github.com/vatglasses-project/vatglasses-data/tree/310f29e7630fce8e0fb369034c9880cc3443242e) provide the simulator airspace source. The bundled [sector adaptation](../public/data/sectors.json.gz) is licensed under [CC BY-NC-SA 4.0](../public/data/SECTORS-LICENSE.txt). The noncommercial and share-alike terms apply to that dataset. Reassess data rights before any commercial use. See [third-party notices](../THIRD_PARTY_NOTICES.md).

To rebuild, extract that repository snapshot and run `node scripts/sectors.mjs /path/to/vatglasses-data`. The importer converts coordinates to arcseconds, selects the primary/default owner of each eligible block and omits runway-specific or scheduled blocks and tower/ground areas. It retains 9,039 blocks for 2,907 distinct position identifiers, including coarse regional fallbacks. Controller combinations, runway configurations, active sector hours, actual airspace boundaries, current channels, traffic, radar coverage and oceanic reporting rules are not verified. Use solely for simulation.

### Diversion scenarios

The diversion radius is the profile’s assumed diversion speed multiplied by the selected hours in still air. The 60-minute option represents a twin-engine baseline without extended operations. Choosing an aircraft sets its usual published limit from the table below, and you can change it. Real ETOPS planning depends on aircraft and operator approval and adequate airports. See [FAA AC 120-42B](https://www.faa.gov/documentLibrary/media/Advisory_Circular/120-42B.pdf). The same hypothetical diversion-time filter applies to all profiles, including four-engine types. It does not certify any combination.

| Aircraft | Standard | Highest | Source |
| --- | --- | --- | --- |
| A220 | 180 | 180 | [EASA](https://www.easa.europa.eu/en/downloads/20964/en) |
| A318, A319, A320, A321 and neo, LR and XLR versions | 180 | 180 | [EASA](https://www.easa.europa.eu/en/downloads/16507/en) |
| A300-600R, A310-300 | 180 | 180 | [EASA](https://www.easa.europa.eu/en/downloads/17110/en) |
| A330-200, -300 | 180 | 240 | EASA lists "beyond 180"; [240](https://en.wikipedia.org/wiki/ETOPS) |
| A330-800, -900 | 180 | 285 | [Airbus](https://www.airbus.com/en/newsroom/press-releases/2019-01-easa-certifies-a330neo-for-beyond-180-minutes-etops), for the -900 |
| A350 | 180 | 370 | [FlightGlobal](https://www.flightglobal.com/a350-secures-etops-capability-up-to-370min/114806.article), for the -900 |
| 737-300, -400, -500 | 120 | 120 | [Boeing](https://boeing.mediaroom.com/1999-09-14-FAA-Extends-Boeing-Next-Generation-737-ETOPS-From-120-To-180-Minutes) |
| 737-600 to -900ER | 180 | 180 | [Boeing](https://boeing.mediaroom.com/1999-09-14-FAA-Extends-Boeing-Next-Generation-737-ETOPS-From-120-To-180-Minutes) |
| 737-8, 737-9 | 180 | 180 | [EASA](https://www.easa.europa.eu/en/downloads/7297/en) |
| 757 | 180 | 180 | [FlightGlobal](https://www.flightglobal.com/757-300-wins-joint-certification/24987.article) for the -300; an industry guide for the -200 |
| 767 | 180 | 180 | [ICAO](https://www.icao.int/sites/default/files/sp-files/SAM/Documents/2014-EDTO/EDTO%20Module%20%204%20%E2%80%93%20Aircraft%20certification%20considerations.pdf); [EASA](https://www.easa.europa.eu/en/downloads/7454/en) for the -400ER |
| 777-200, -300 | 180 | 180 | [EASA](https://www.easa.europa.eu/en/downloads/7521/en) |
| 777-200ER, -200LR, -300ER | 180 | 330 | [Boeing](https://boeing.mediaroom.com/2011-12-12-Boeing-to-Offer-up-to-330-Minute-ETOPS-on-777) |
| 787 | 180 | 330 | [Boeing](https://boeing.mediaroom.com/2014-05-28-Boeing-Receives-330-Minute-ETOPS-Certification-for-787s), before the -10 |
| E190 | 120 | 120 | [FlightGlobal](https://www.flightglobal.com/embraer-secures-e-190-etops-certification-from-us-faa/79969.article) |
| E190-E2, E195-E2 | 120 | 120 | [FlightGlobal](https://flightglobal.com/air-transport/embraers-e2-jets-secure-120min-etops-certification-in-europe-brazil-and-usa/157380.article) |
| ATR 42-600, 72-600 | 120 | 120 | [EASA](https://www.easa.europa.eu/en/downloads/7358/en) |

The A330-800, A350-1000 and 787-10 use their family's highest figure; EASA lists each for ETOPS, but no source checked gives their exact maximum. Limits can also depend on the engine and the options fitted.

- **Four engines (A340, A380, 747):** the twin-engine limits do not apply. [US rules](https://www.ecfr.gov/current/title-14/chapter-I/subchapter-G/part-121/subpart-H/section-121.161) ask for approval beyond 180 minutes, so these start at 180.
- **No approval confirmed, set to 60:** 717, 737-7, 737-10, C909, C919, E170, E175, E195, CRJ series and Dash 8-400. The [ERJ135 and ERJ145](https://www.easa.europa.eu/en/downloads/7461/en) are listed as not applicable.
- **Not certified yet, set to 60:** 777-8 and 777-9.

[The model](../src/performance.ts) considers medium or large airports listed with scheduled service and at least one open paved runway meeting the profile cutoff. These are proxies. Airport hours, rescue capability, actual runway suitability, restrictions, weather, payload, fuel and reserves are unknown to the simulator. Airport size and runway filters apply to diversions and suggested stopovers. User-selected endpoints are unrestricted.

The simulation checks the nearest candidate on each leg at intervals of at most 5 NM, including airport connectors. Gaps smaller than the sampling interval may be missed. If the original path exceeds either limit, a second A* search minimizes actual distance, checks diversion coverage and prunes paths outside the range budget. This search cannot substitute a direct leg for a missing connection. An unsuccessful search means no matching path was found in this network under the model assumptions.

## What the path represents

This is a simulated path over real historical airway segments. It does not retrieve filed flight plans or recorded aircraft positions. **Use it for simulation only.** The network is dated and ignores current closures, direction restrictions on ordinary airways, live ATC, terrain clearance and weather. A connection between two airports does not imply scheduled airline service.

The route engine in [src/route.ts](../src/route.ts) runs a multi-source A* search. It connects airports to nearby fixes with direct legs and slightly favors high airways. It uses two directional examples for the North Atlantic. For trips shorter than 15 nautical miles, disconnected endpoints or excessive detours, the planner explicitly displays **Direct fallback** and simulates the great-circle path.

The map interpolates along each leg on a sphere, wrapping longitudes across the date line. Displayed telemetry is simulated. Terrain is intended for regional viewing and loses detail at high zoom.

### Height, speed and runway paths

- [The flight profile](../src/profile.ts) starts and ends at the runway's elevation. Aircraft stay at or below 250 knots under 10,000 ft and descend at about 3 degrees. Climb rates and speeds are typical values scaled by aircraft type, not manufacturer performance data. Eastbound flights cruise at odd levels and westbound flights at even levels everywhere, although some countries use other rules. Short flights cruise lower.
- [The path](../src/flight.ts) runs from one runway to the other. Within the US it uses published FAA departures, arrivals and final approaches when one suits the route. Legs without a fix, such as "fly heading 050", are left out. Elsewhere it is an estimate: about 3 NM straight out, and a straight final of up to 10 NM. Altitude and speed limits on published procedures are not followed.
- The path can skip route waypoints beside an airport and cuts corners where the airway route doubles back. **Distance** and range checks use the planned route. **Remaining** and the flight time use the path actually flown, so they can differ by a few miles.
- The playback panel shows the aircraft's latitude and longitude and its progress between waypoints. The count covers waypoints on the path.

## Data

- The bundled catalog has 11,532 airports with IATA or ICAO codes, filtered from [OurAirports](https://ourairports.com/data/), public domain. To refresh, save [airports.csv](https://ourairports.com/data/airports.csv) as `.cache/airports.csv` and [runways.csv](https://ourairports.com/data/runways.csv) as `.cache/runways.csv`. The importer recognizes ASP, CON, BIT and PEM surface prefixes and ignores closed runways. Then run `python3 scripts/airports.py`.
- [FlightGear awy.dat.gz](https://gitlab.com/flightgear/fgdata/-/blob/next/Navaids/awy.dat.gz) is bundled in its original form at [public/data/awy.dat.gz](../public/data/awy.dat.gz). X-Plane data cycle 2013.10, build 20131334, © 2013 Robin A. Peel. Released under the [GNU GPL version 2 or later](../public/data/COPYING.txt), without warranty. The app parses the dataset at runtime using the [X-Plane airway format](https://developer.x-plane.com/article/airway-data-awy-dat-file-format-specification/).
- [FlightGear fix.dat.gz](https://gitlab.com/flightgear/fgdata/-/blob/next/Navaids/fix.dat.gz) is bundled unchanged at [public/data/fix.dat.gz](../public/data/fix.dat.gz) under the same GPL terms and cycle, © 2013 Robin A. Peel. It loads on first use of **All waypoints**. The combined layer displays 70,291 high and low airway segment records and 130,651 waypoint entries after deduplicating matching identifiers and coordinates. Standalone fixes are only used for display.
- [Runway summary](../public/data/runways.json.gz) lists the name, direction, length, elevation, position, surface and ILS flag for each runway. It combines OurAirports with the FAA [Coded Instrument Flight Procedures](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/) and FlightGear nav.dat.gz, which is under the same GPL terms as the airway data. The FAA disclaimer is [bundled](../public/data/FAA-CIFP-Disclaimer.pdf). ILS coverage is incomplete outside the US. To refresh, save the FAA archive as `.cache/cifp.zip` and FlightGear's nav.dat.gz as `.cache/nav.dat.gz` beside the OurAirports files, then run `python3 scripts/approaches.py`. The full approach data stays in `.cache/approaches.json.gz`. Then run `node scripts/procedures.ts`, which extracts [published paths](../public/data/procedures.json.gz) from the FAA file `.cache/FAACIFP18`. The radio and flight path use the runway summary to choose runways. See the [radio rewrite plan](radio-rewrite-plan.md).
- [Airport frequencies](../public/data/frequencies.json.gz) are tower, departure and approach frequencies from OurAirports, public domain. The list is community-maintained and can be out of date. To refresh, save [airport-frequencies.csv](https://davidmegginson.github.io/ourairports-data/airport-frequencies.csv) in `.cache/`, run `python3 scripts/frequencies.py`, then record any new phrases.
- [ICAO NAT SPG/49 report](https://www.icao.int/sites/default/files/EURNAT/Documents/EUR%20and%20Nat%20Docs/NAT%20Documents/NAT%20SPG%20Reports/NAT-SPG_49-2013-Report.pdf) provides example oceanic geometry for eastbound Z and westbound D. The samples connect at 50°W and 15°W. They are not daily track assignments.
- Map data by [Natural Earth](https://www.naturalearthdata.com/), public domain. To regenerate, place the unzipped [shaded relief raster](https://naturalearth.s3.amazonaws.com/10m_raster/SR_HR.zip) named SR_HR.tif in `.cache/`. Download the [GeoJSON layers](https://github.com/nvkelso/natural-earth-vector/tree/master/geojson) used by [scripts/map.mjs](../scripts/map.mjs) into that folder, removing the ne_ prefix and changing the extension to .json. Run `node scripts/map.mjs`. The generated map tiles and labels are already bundled.

## Verification

Run `npm test` for routing and playback tests and `npm run build` for the type check and static production build in `dist/`. Run `npm run test:browser` with the dev server running and Google Chrome installed. The browser test defaults to http://127.0.0.1:5173/ and accepts an APP_URL environment variable.
