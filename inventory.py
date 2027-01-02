"""Index only single outfit photos. Never split a sheet or modify a source."""
import json, sys, hashlib, os
from pathlib import Path
from PIL import Image

def scan(root,cache):
    if not root.is_dir():raise ValueError('Select a wardrobe folder first.')
    cache.mkdir(exist_ok=True,parents=True)
    rows=[]
    old=cache/'catalog.json'
    prior={r['source']:r for r in json.loads(old.read_text())['rows']} if old.exists() else {}
    seen=set()
    for p in sorted(root.rglob('*')):
        if cache in p.parents or p.suffix.lower() not in ('.png','.jpg','.jpeg','.webp') or not p.is_file():continue
        st=p.stat()
        prev=prior.get(str(p),{})
        unchanged=prev.get('stamp')==str(st.st_mtime_ns) and st.st_size==prev.get('size')
        category=str(p.parent.relative_to(root)) if p.parent!=root else 'General'
        row=dict(source=str(p),stamp=str(st.st_mtime_ns),size=st.st_size,mtime=st.st_mtime_ns//1000000,type=category)
        rows.append(row)
        if unchanged and (prev.get('sheet') or prev.get('reason') in ('sheet','greeting card','landscape')):
            row['reason']=prev.get('reason','sheet')
            continue
        if unchanged and prev.get('sha'):
            sha=prev['sha']
        else:
            try:
                with Image.open(p) as im:
                    if im.width>im.height and category!='Cosplay photos':
                        row['reason']='landscape'
                        continue
                sha=hashlib.sha256(p.read_bytes()).hexdigest()
                if p.stat().st_mtime_ns!=st.st_mtime_ns:raise OSError()
            except OSError:
                row['reason']='unreadable or changing'
                continue
        row['sha']=sha
        if sha.startswith('faa3a89abf60f4eb5ed412e0172257f5'):row['reason']='greeting card'
        elif sha in seen:row['reason']='duplicate'
        seen.add(sha)
    tmp=cache/f'{os.getpid()}.tmp'
    tmp.write_text(json.dumps(dict(root=str(root),rows=rows)),encoding='utf8')
    tmp.replace(old)
    review=[r['reason'] for r in rows if r.get('reason')]
    print(json.dumps({'sources':len(rows),'looks':len(rows)-len(review),'review':review}))

if __name__=='__main__':scan(*map(Path,sys.argv[1:]))
