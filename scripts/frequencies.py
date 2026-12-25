"""Choose tower, departure and approach frequencies for each airport from OurAirports.
Reads .cache/airport-frequencies.csv and .cache/airports.csv."""
import csv, gzip, json, re

def channel(text):
    """Return a civil voice channel as 118.025, or None."""
    m = re.fullmatch(r'(1[123]\d)(?:\.(\d{1,3}))?0*', text.strip())
    if not m or not 118 <= int(m[1]) <= 136:
        return None
    d = m[2] or '0'
    # Two decimals are often a 25 kHz channel cut short or rounded: 118.02 and 118.03 mean 118.025.
    if len(d) == 2 and d[1] in '2378':
        d = d[0] + ('25' if d[1] in '23' else '75')
    d = d.ljust(3, '0')
    if d[1:] not in '00 05 10 15 25 30 35 40 50 55 60 65 75 80 85 90'.split():
        return None
    return m[1] + '.' + d

def strips(text):
    """Runways that an entry is limited to, such as RWY 07L/25R."""
    named = re.search(r'R(?:WA?Y|UNWAY)S?\s*([\dLRC/\-, OR]+)', text)
    found = re.findall(r'(\d{1,2})([LRC]?)(?![\d])', named[1]) if named else re.findall(r'\b(\d{1,2})([LRC])\b', text)
    return ['%02d%s' % (int(n), side) for n, side in found if 1 <= int(n) <= 36]

backup = re.compile(r'\bALTN?\b|ALTERNATE|SECOND|EMERG|\bGND\b|GROUND|DELIVERY|CLNC|\bHEL|\bMIL\b|ADVISORY|ATIS|VOLMET|NOT YET')
# The types that can serve each role, best first. Many airports use one unit for arrivals and departures.
roles = {
    'departure': (r'(.*[^A-Z])?DEP', r'A/D$', r'(RDR|RADAR|RAD)$', r'(.*[^A-Z])?APP'),
    'approach': (r'(.*[^A-Z])?APP|ARR', r'A/D$', r'(RDR|RADAR|RAD)$', r'DIR$'),
}

airports = {}
with open('.cache/airports.csv', encoding='utf-8-sig') as src:
    for a in csv.DictReader(src):
        if a['icao_code'] or a['iata_code']:
            airports[a['id']] = a['icao_code'] or a['iata_code']
entries = {}
with open('.cache/airport-frequencies.csv', encoding='utf-8-sig') as src:
    for row in csv.DictReader(src):
        frequency = channel(row['frequency_mhz'])
        key = airports.get(row['airport_ref'])
        text = (row['type'] + ' ' + row['description']).upper()
        if key and frequency and not backup.search(text):
            entries.setdefault(key, []).append((row['type'].upper(), text, frequency))

result = {}
for key, rows in sorted(entries.items()):
    # In Russia the tower is called Start. Smaller fields may list a combined APP/TWR.
    tower = [r for r in rows if re.match(r'TWR|TOWER', r[0])] or [
        r for r in rows if re.search(r'TWR|TOWER', r[1]) and r[0] not in ('GND', 'CTAF', 'AFIS', 'INFO')
    ]
    towers = []
    for _, text, frequency in tower:
        if frequency not in [t[0] for t in towers]:
            towers.append([frequency, *strips(text)])
    chosen = {}
    for role, kinds in roles.items():
        for pattern in kinds:
            match = [(text, f) for kind, text, f in rows if re.match(pattern, kind)]
            if role == 'departure':
                match = [m for m in match if not re.search(r'FINAL|DIRECTOR|INITIAL', m[0])] or match
            # Airports with several approach frequencies sometimes mark the first one to call.
            match.sort(key=lambda m: role == 'approach' and ('FINAL' in m[0]) - ('INITIAL' in m[0]))
            if match:
                chosen[role] = match[0][1]
                break
    # One shared frequency means there is nobody else to call.
    for role in chosen:
        if towers and chosen[role] == towers[0][0]:
            chosen[role] = ''
    if towers or any(chosen.values()):
        result[key] = [towers, chosen.get('departure', ''), chosen.get('approach', '')]
print(len(result), 'airports', *(sum(bool(r[i]) for r in result.values()) for i in range(3)))
with gzip.GzipFile('public/data/frequencies.json.gz', 'wb', mtime=0) as f:
    f.write(json.dumps(result, separators=(',', ':')).encode())
