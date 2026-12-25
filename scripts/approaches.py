"""Build an offline simulation subset from OurAirports, FAA CIFP and FlightGear.
Inputs and scope in docs/guide.md. This is intentionally not an ARINC procedure interpreter.
The full result stays in .cache. The app only gets a summary of each paved runway.
"""
import csv, json, gzip, math, re, zipfile
from collections import defaultdict
from pathlib import Path

def csv_rows(name):
    with open('.cache/'+name+'.csv', encoding='utf-8-sig') as f:
        yield from csv.DictReader(f)

def angle(a,b):
    return abs((a-b+180)%360-180)

def separation(a,b):
    y=b[0]-a[0]
    x=((b[1]-a[1]+180)%360-180)*math.cos(math.radians(a[0]))
    return math.hypot(x,y)*60, math.degrees(math.atan2(x,y))%360

def number(s):
    return int(float(s or '0'))

airports = {a['id']:a for a in csv_rows('airports') if a['type'] in ('large_airport','medium_airport','small_airport') and (a['icao_code'] or a['iata_code'])}
db=defaultdict(dict)
for row in csv_rows('runways'):
    a=airports.get(row['airport_ref'])
    if not a or row['closed']!='0' or row['surface'].upper().startswith(('WAT','ICE')): continue
    key=a['icao_code'] or a['iata_code']
    for end,other in [('le_','he_'),('he_','le_')]:
        ident=row[end+'ident'].upper()
        if not re.fullmatch(r'(0?[1-9]|[12][0-9]|3[0-6])[LCR]?',ident): continue
        ident=re.sub(r'^(\d)(?!\d)',r'0\1',ident)
        length=number(row['length_ft'])
        shift=number(row[end+'displaced_threshold_ft'])
        if length-shift<400: continue
        center=[float(a['latitude_deg']),float(a['longitude_deg'])]
        def coord(prefix):
            if row[prefix+'latitude_deg'] and row[prefix+'longitude_deg']:
                return [float(row[prefix+'latitude_deg']),float(row[prefix+'longitude_deg'])]
        start,finish=coord(end),coord(other)
        if start and separation(center,start)[0]>7: continue
        estimate=False
        if start and finish:
            d,course=separation(start,finish)
            if not .5<d*6076/length<1.6: continue
        elif row[end+'heading_degT']:
            course=float(row[end+'heading_degT'])
        else:
            course=int(ident[:2])*10
            estimate=True
        if not start:
            start=center
            estimate=True
            shift-=length/2
        north=shift/6076/60*math.cos(math.radians(course))
        east=shift/6076/60*math.sin(math.radians(course))/max(.01,math.cos(math.radians(start[0])))
        elevation=row[end+'elevation_ft'] or a['elevation_ft']
        db[key][ident]=dict(id=ident,lat=round(start[0]+north,6),lon=round((start[1]+east+180)%360-180,6),
           course=round(course%360,2),length=length-number(row[end+'displaced_threshold_ft']),elev=number(elevation),
           estimated=estimate,paved=row['surface'].upper().startswith(('ASP','BIT','CON','PEM')),procedures=[])

def decimal(s):
    return round((-1 if s[0] in 'SW' else 1)*(int(s[1:-6])+int(s[-6:-4])/60+int(s[-4:])/360000),6)

def position(line):
    return decimal(line[32:41]),decimal(line[41:51])

fixes={}
paths=defaultdict(list)
ils={}
with zipfile.ZipFile('.cache/cifp.zip') as z:
    Path('public/data/FAA-CIFP-Disclaimer.pdf').write_bytes(z.read('FAA CIFP Disclaimer.pdf'))
    for raw in z.open('FAACIFP18'):
        r=raw.decode('latin-1')
        if r.startswith('HDR04') and '2613' not in r: raise ValueError('Review cycle before updating')
        if not r.startswith('S'):continue
        apt=r[6:10].strip()
        typ=r[4]+r[12] if r[4]=='P' else r[4:6]
        if typ in ('PC','EA','D ') and r[21] in '01' and r[32] in 'NS':
            fixes[(apt if typ=='PC' else '',r[13:18].strip(),r[19:21],typ)]=position(r)
        if apt not in db:continue
        if typ=='PG' and r[13:15]=='RW' and r[32] in 'NS':
            rw=db[apt].get(r[15:18].strip())
            if rw and separation([rw['lat'],rw['lon']],position(r))[0]<.6:
                rw['lat'],rw['lon']=position(r)
                if r[66:71].strip().lstrip('-').isdigit():rw['elev']=int(r[66:71])
        if typ=='PI' and r[22:27].isdigit():
            ils[(apt,r[13:17].strip())]=int(r[22:27])/100
        if typ=='PF' and r[13] in 'IR' and r[19] in 'AIR' and r[38] in '01':
            paths[(apt,r[13:19].strip(),r[19],r[20:25].strip())].append(r)

def sequence(apt,rows):
    points=[]
    for r in rows:
        if r[47:49] not in ('IF','TF','CF'):return
        typ=r[36:38]
        name=r[29:34].strip()
        coord=fixes.get((apt if typ=='PC' else '',name,r[34:36],typ))
        if not coord:return
        if points and not .01<separation(points[-1][1:3],coord)[0]<100:return
        points.append([name,*coord,r[42].strip()])
    return points

transitions=defaultdict(list)
for (apt,proc,kind,via),rows in paths.items():
    if kind!='A':continue
    points=sequence(apt,rows)
    if points and len(points)>1:transitions[apt,proc].append((via,points))
for (apt,proc,kind,via),rows in paths.items():
    if kind not in ('I','R') or via:continue
    last=next((i for i,r in enumerate(rows) if r[42]=='M' or r[36:38]=='PG'),None)
    if not last or last<2:continue
    end=rows[last]
    if end[36:38]!='PG' or end[47:49] not in ('TF','CF'):continue
    ident=end[31:34].strip()
    rw=db[apt].get(ident)
    if not rw:continue
    points=sequence(apt,rows[:last])
    if not points or not any(p[3]=='F' for p in points):continue
    d,crs=separation(points[-1][1:3],[rw['lat'],rw['lon']])
    if d>20 or angle(crs,rw['course'])>12:continue
    slope=abs(int(end[102:106]))/100 if end[102:106].startswith('-') and end[103:106].isdigit() else None
    loc=rows[last-1][50:54].strip() if kind=='I' else ''
    options={k:p[:-1] for k,p in transitions[apt,proc] if p[-1][:3]==points[0][:3]}
    rw['procedures'].append(dict(code=proc,fixes=points,via=options,angle=slope,loc=loc,freq=ils.get((apt,loc))))

# Only retain aid records with a matching runway identifier, position and axis.
with gzip.open('.cache/nav.dat.gz','rt',encoding='latin-1') as f:
    for line in f:
        v=line.split()
        if len(v)<11 or v[0] not in ('4','6'):continue
        rw=db.get(v[8],{}).get(v[9])
        if not rw or rw['estimated'] or rw['procedures'] or angle(rw['course'],float(v[6])%1000)>4:continue
        d,crs=separation([rw['lat'],rw['lon']],[float(v[1]),float(v[2])])
        if v[0]=='4' and d<4 and angle(crs,rw['course'])<8:
            rw['aid']=dict(loc=v[7],freq=int(v[4])/100)
        if v[0]=='6' and d<.6 and rw.get('aid',{}).get('loc')==v[7]:
            rw['aid']['angle']=int(float(v[6])//1000)/100
out={k:list(v.values()) for k,v in db.items() if v}
def save(path,value):
    with gzip.GzipFile(path,'wb',mtime=0) as dst:
        dst.write(json.dumps(value,separators=(',',':')).encode())
save('.cache/approaches.json.gz',out)
# Name, true course, usable length in feet, elevation in feet, whether an ILS is listed, landing
# threshold, and whether it is paved.
summary={k:[[r['id'],r['course'],r['length'],r['elev'],int('aid' in r or any(p['loc'] for p in r['procedures'])),
             round(r['lat'],5),round(r['lon'],5),int(r['paved'])] for r in v] for k,v in out.items()}
save('public/data/runways.json.gz',{k:v for k,v in summary.items() if v})
print(len(out),'airports',sum(len(v) for v in out.values()),'runway ends',sum(any(r['procedures'] for r in v) for v in out.values()),'FAA airports',sum(len(r['procedures']) for v in out.values() for r in v),'FAA finals')
for airport in ['KJFK','KSFO','WSSS','RJAA','EGLL','VTBS']:
    print(airport,[(r['id'],[p['code'] for p in r['procedures']],r.get('aid',{}).get('angle')) for r in out[airport]])
print(out['KJFK'][0])
