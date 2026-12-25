# Radio script rewrite plan

Status: all five steps are done. The app uses the new text and audio.

- **Calls** come from `src/script.ts`, with wording in `src/phraseology.ts`, runways in `src/runways.ts` and transfers in `src/sectors.ts`. `src/radio.ts` plays them.
- **Voices** are joined by `src/voice.ts` from whole phrases recorded by `scripts/voices.ts` with the Soniox voices Adrian (controller) and Claire (pilot). This replaced the first version, which joined single words.
- **Earlier recordings** and their scripts are in `.cache/`. The app no longer uses them.

The draft calls below come from an early prototype run on the app's own route, sector and runway data. Times and some handoffs differ slightly in the finished script. Frequencies are simulator data, not real assignments.

## What changes

| Today | Rewrite |
| --- | --- |
| "Cleared for takeoff" | Names the runway, and the pilot reads it back |
| "Contact Center on 133.45" | "Contact Salt Lake Center, 133.45" |
| "Level, flight level 350" | "Salt Lake Center, Airpath forty-two, level flight level 350" |
| "Continue climb", "Descend at pilot discretion" | A specific altitude, read back |
| Departure never hands the flight over | Tower → Departure → Center → Approach → Tower |
| A controller can speak before the flight reaches them (about 10% of handoffs) | Only the controller last contacted can speak |
| 126.475 and 123.95 spoken the same way everywhere | US: 126.47. Elsewhere: 123.950 |

## Wording by region

| | United States | Elsewhere |
| --- | --- | --- |
| Call sign | Airpath forty-two | Airpath four two |
| Frequency | "point", at most two decimals | "decimal", all six digits unless the last two are zeros |
| Climb and descent | climb and maintain / descend and maintain | climb to / descend to |
| Departure's first reply | radar contact | identified |
| Runway 04L | four left | zero four left |
| Flight levels start at | 18,000 ft | 10,000 ft (an assumption; the real value varies by country. Canada 18,000, Japan 14,000) |

## Draft calls: SFO to JFK

```text
   0.0  Tower: Airpath forty-two, runway 1R, cleared for takeoff.
   0.1  Pilot: Runway 1R, cleared for takeoff, Airpath forty-two.
   1.5  Tower: Airpath forty-two, contact Departure.
   1.6  Pilot: Contact Departure, Airpath forty-two.
   1.8  Pilot: Departure, Airpath forty-two, leaving 2,600, climbing to 6,000.
   1.9  Departure: Airpath forty-two, Departure, radar contact, climb and maintain flight level 230.
   2.0  Pilot: Climb and maintain flight level 230, Airpath forty-two.
  13.4  Departure: Airpath forty-two, contact Oakland Center, 119.75.
  13.6  Pilot: 119.75, Airpath forty-two.
  13.7  Pilot: Oakland Center, Airpath forty-two, leaving flight level 200, climbing to flight level 230.
  13.8  Oakland Center: Airpath forty-two, Oakland Center, climb and maintain flight level 350.
  14.0  Pilot: Climb and maintain flight level 350, Airpath forty-two.
  20.3  Oakland Center: Airpath forty-two, contact Oakland Center, 132.95.
  20.4  Pilot: 132.95, Airpath forty-two.
  20.6  Pilot: Oakland Center, Airpath forty-two, leaving flight level 300, climbing to flight level 350.
  20.7  Oakland Center: Airpath forty-two, Oakland Center, roger.
   ...  (more handoffs in the same pattern)
 275.0  New York Center: Airpath forty-two, descend and maintain 10,000.
 275.1  Pilot: Descend and maintain 10,000, Airpath forty-two.
 276.4  New York Center: Airpath forty-two, contact New York Center, 127.17.
 276.6  Pilot: 127.17, Airpath forty-two.
 276.7  Pilot: New York Center, Airpath forty-two, leaving flight level 325, descending to 10,000.
 276.8  New York Center: Airpath forty-two, New York Center, roger.
 281.4  New York Center: Airpath forty-two, contact New York Center, 134.6.
 281.5  Pilot: 134.6, Airpath forty-two.
 281.6  Pilot: New York Center, Airpath forty-two, leaving flight level 253, descending to 10,000.
 281.8  New York Center: Airpath forty-two, New York Center, roger.
 286.5  New York Center: Airpath forty-two, contact Approach.
 286.7  Pilot: Contact Approach, Airpath forty-two.
 286.8  Pilot: Approach, Airpath forty-two, descending to 10,000.
 286.9  Approach: Airpath forty-two, Approach, descend and maintain 3,000, expect ILS runway 13L.
 287.1  Pilot: Descend and maintain 3,000, expect ILS runway 13L, Airpath forty-two.
 291.1  Approach: Airpath forty-two, cleared ILS runway 13L approach.
 291.2  Pilot: Cleared ILS runway 13L approach, Airpath forty-two.
 294.2  Approach: Airpath forty-two, contact Tower.
 294.3  Pilot: Contact Tower, Airpath forty-two.
 294.5  Pilot: Tower, Airpath forty-two, runway 13L.
 294.6  Tower: Airpath forty-two, runway 13L, cleared to land.
 294.7  Pilot: Runway 13L, cleared to land, Airpath forty-two.
```

## Draft calls: BKK to SIN

```text
   0.0  Tower: Airpath four two, runway 19, cleared for takeoff.
   0.1  Pilot: Runway 19, cleared for takeoff, Airpath four two.
   1.5  Tower: Airpath four two, contact Departure.
   1.6  Pilot: Contact Departure, Airpath four two.
   1.8  Pilot: Departure, Airpath four two, passing 2,600 feet, climbing to 6,000 feet.
   1.9  Departure: Airpath four two, Departure, identified, climb to flight level 230.
   2.0  Pilot: Climb to flight level 230, Airpath four two.
  10.7  Departure: Airpath four two, contact Bangkok Control, 120.5.
  10.8  Pilot: 120.5, Airpath four two.
  11.0  Pilot: Bangkok Control, Airpath four two, passing flight level 160, climbing to flight level 230.
  11.1  Bangkok Control: Airpath four two, Bangkok Control, climb to flight level 350.
  11.2  Pilot: Climb to flight level 350, Airpath four two.
  31.2  Bangkok Control: Airpath four two, contact Bangkok Control, 118.350.
  31.3  Pilot: 118.350, Airpath four two.
  31.4  Pilot: Bangkok Control, Airpath four two, flight level 350.
  31.6  Bangkok Control: Airpath four two, Bangkok Control, roger.
  40.5  Bangkok Control: Airpath four two, contact Bangkok Control, 123.950.
  40.6  Pilot: 123.950, Airpath four two.
  40.8  Pilot: Bangkok Control, Airpath four two, flight level 350.
  40.9  Bangkok Control: Airpath four two, Bangkok Control, roger.
  66.9  Bangkok Control: Airpath four two, contact Lumpur Radar, 125.325.
  67.1  Pilot: 125.325, Airpath four two.
  67.2  Pilot: Lumpur Radar, Airpath four two, flight level 350.
  67.3  Lumpur Radar: Airpath four two, Lumpur Radar, roger.
  79.2  Lumpur Radar: Airpath four two, contact Lumpur Radar, 132.6.
  79.4  Pilot: 132.6, Airpath four two.
  79.5  Pilot: Lumpur Radar, Airpath four two, flight level 350.
  79.6  Lumpur Radar: Airpath four two, Lumpur Radar, roger.
  93.0  Lumpur Radar: Airpath four two, descend to flight level 100.
  93.1  Pilot: Descend to flight level 100, Airpath four two.
  93.5  Lumpur Radar: Airpath four two, contact Singapore Radar, 133.8.
  93.6  Pilot: 133.8, Airpath four two.
  93.8  Pilot: Singapore Radar, Airpath four two, passing flight level 339, descending to flight level 100.
  93.9  Singapore Radar: Airpath four two, Singapore Radar, roger.
 104.5  Singapore Radar: Airpath four two, contact Approach, 124.050.
 104.7  Pilot: 124.050, Airpath four two.
 104.8  Pilot: Approach, Airpath four two, descending to flight level 100.
 104.9  Singapore Approach: Airpath four two, Approach, descend to 3,000 feet, expect ILS runway 20C.
 105.1  Pilot: Descend to 3,000 feet, expect ILS runway 20C, Airpath four two.
 109.1  Singapore Approach: Airpath four two, cleared ILS runway 20C approach.
 109.2  Pilot: Cleared ILS runway 20C approach, Airpath four two.
 112.2  Approach: Airpath four two, contact Tower.
 112.3  Pilot: Contact Tower, Airpath four two.
 112.5  Pilot: Tower, Airpath four two, runway 20C.
 112.6  Tower: Airpath four two, runway 20C, cleared to land.
 112.7  Pilot: Runway 20C, cleared to land, Airpath four two.
```

Flights under 15 minutes keep only the takeoff and landing clearances.

## Recordings

Each phrase between commas is one recording. `node scripts/phrases.ts` lists all of them, about 7,300, in [phrases.csv](review/phrases.csv). They cover every facility, frequency, runway and altitude the script can use. A few handoffs to distant countries read a frequency in an unusual style, and those are spoken digit by digit.

## Build order

1. **No new audio.** Correct the frequencies, and let only the current controller speak. Replace the "calls come in pairs" rule in `src/radio.ts` with a group number per exchange, because new exchanges can have an odd number of calls.
2. **Wording and runways.** Add `src/phraseology.ts` for the regional rules and `src/runways.ts` to choose a runway. Publish only a runway summary, `runways.json.gz`. The full `approaches.json.gz` and `nav.dat.gz` move to `.cache/`.
3. **Audio.** Record the phrases and play them with `src/voice.ts`, which downloads only what a call needs.
4. **Release the new text and audio together**, so the screen and voice always match.
5. **Tests.** No overlapping exchanges, every readback matches, nobody speaks before being contacted, every phrase has a clip, and altitudes never contradict the climb or descent.

## Known limits

- **No weather.** Runways are chosen by direction, length and ILS, not wind, and clearances leave wind out.
- **ILS data is incomplete.** 619 of 1,148 large airports with scheduled service have it. The others get an RNAV (US) or RNP approach, even where a real ILS exists, such as Bangkok.
- **Tower and departure frequencies** come from OurAirports. Of 1,148 large airports, 1,005 have a tower frequency and 761 have one for departure. The others leave it out.
- **Regions without a frequency**, such as Denver Center, are announced as "contact Center" or "contact Control" with no frequency.
- **Approach units with unusual names** in the data, such as "Posada Tower", should be shown simply as Approach.
- **High airports.** Heights within 6,000 ft of the field are given in feet, not flight levels. Real transition altitudes vary by airport.
- **Not checked against an official source:** "identified", "climb to" and "descend to" outside the US, the single-digit US runway form, and where flight levels start in Canada (18,000 ft, from forum posts) and Japan (14,000 ft, from memory).

## Decisions

1. **Voices:** Soniox, in place of the macOS voices used at first.
2. **Facility names:** all of them are recorded.
3. **US call sign:** "forty-two" in the US, and "four two" elsewhere.
4. **Approach wording:** the US names the runway before "approach" ("cleared ILS runway 28R approach"). Elsewhere it comes last ("cleared ILS approach runway 27L").

## Sources

- [FAA Order JO 7110.65](https://www.faa.gov/documentLibrary/media/Order/7110.65CC_Basic_dtd_12-24-26.pdf): frequencies and transfers
- [FAA 7110.65BB](https://www.faa.gov/documentLibrary/media/Order/7110.65BB_Bsc_w_Chg_1_2_and_3_dtd_7-9-26_Final.pdf): takeoff and landing clearances
- [FAA 7110.65, chapter 4 section 5](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_5.html): climb and descent
- [FAA AIM, chapter 5 section 3](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap5_section_3.html): pilot check-ins
- [SERA.14035](https://regulatorylibrary.caa.co.uk/923-2012/Content/Regs/03380_SERA14035_Transmission_of_numbers_in_radiotelephony.htm): frequencies in Europe
