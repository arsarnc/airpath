import csv, json, gzip
# Keep the longest listed open hard-surface runway for each airport.
runways = {}
with open('.cache/runways.csv', encoding='utf-8-sig') as src:
    for r in csv.DictReader(src):
        if r['closed'] != '0' or not r['surface'].upper().startswith(('ASP','CON','BIT','PEM')):
            continue
        key = r['airport_ref']
        runways[key] = max(runways.get(key, 0), int(float(r['length_ft'] or 0)))

with open('.cache/airports.csv', encoding='utf-8-sig') as src:
    rows = []
    for a in csv.DictReader(src):
        if a['type'] not in ('large_airport','medium_airport','small_airport','seaplane_base'):
            continue
        if not (a['icao_code'] or a['iata_code']):
            continue
        rows.append([a['iata_code'],a['icao_code'],a['municipality'],a['name'],a['iso_country'],
                    round(float(a['latitude_deg']),6),round(float(a['longitude_deg']),6),
                    ('large_airport','medium_airport','small_airport','seaplane_base').index(a['type']),
                    runways.get(a['id'], 0), a['scheduled_service']=='yes',int(float(a['elevation_ft'] or 0))])
# Search and map drawing rely on this order: scheduled service, then larger size, then longer runway.
rows.sort(key=lambda r:(not r[9],r[7],-r[8]))
print(len(rows),'airports')
with gzip.open('public/data/airports.json.gz','wt',encoding='utf-8') as f:
    json.dump(rows, f, ensure_ascii=False, separators=(',',':'))
