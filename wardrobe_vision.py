"""Local-only outfit indexing and comparison. Read/write a separate SQLite cache."""
import json, sys, os, sqlite3, hashlib
from pathlib import Path
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_PROGRESS_BARS="1")
import numpy as np
from PIL import Image, ImageOps
from functools import lru_cache
root=Path('G:/AI/AI Influencer/Index/clip')
groups=[
 'black white grey cream beige brown navy blue green pink purple red maroon yellow orange gold silver teal'.split(),
 ['a dress','a gown','a saree','a lehenga','a kurta','a jumpsuit','a skirt','shorts','trousers','jeans','leggings','a bikini'],
 ['a jacket','a hoodie','a sweater','a blazer','a tank top','a polo shirt','a T-shirt','a blouse','a sleeveless bodice','short sleeves','long sleeves'],
 'casual party wedding office gym beach winter summer evening sleepwear cosplay'.split()]
def norm(v):
    return v/np.maximum(np.linalg.norm(v,axis=1,keepdims=True),1e-8)

@lru_cache(None)
def load():
    import onnxruntime as ort
    from tokenizers import Tokenizer
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=4
    def session(name):
        return ort.InferenceSession(str(root/(name+'_model_quantized.onnx')),opts,providers=['CPUExecutionProvider'])
    tok=Tokenizer.from_file(str(root/'tokenizer.json'))
    tok.enable_padding(pad_id=49407)
    tokens=tok.encode_batch(['a fashion photo of a woman wearing '+label+(' clothes' if i in (0,3) else '') for i,g in enumerate(groups) for label in g])
    text=session('text').run(None,{'input_ids':np.array([x.ids for x in tokens],np.int64)})[0]
    return session('vision'),norm(text)

def describe(paths):
    vision,text=load()
    batch=[]
    for p in paths:
        with Image.open(p) as im:
            img=ImageOps.exif_transpose(im).convert('RGB')
            w,h=img.size
            img=img.crop((int(.12*w),int(.16*h),int(.88*w),int(.94*h)))
            batch.append(np.asarray(ImageOps.pad(img,(224,224),color=(190,185,180))))
    x=(np.array(batch)/255-[.48145466,.4578275,.40821073])/[.26862954,.26130258,.27577711]
    vec=norm(vision.run(None,{'pixel_values':x.transpose(0,3,1,2).astype(np.float32)})[0])
    for v in vec:
        parts=np.split(text@v,np.cumsum(list(map(len,groups)))[:-1])
        yield ' '.join(g[int(s.argmax())] for s,g in zip(parts,groups)),v

def main(task):
    db=sqlite3.connect(task['db'],timeout=20)
    db.execute('CREATE TABLE IF NOT EXISTS outfits (path TEXT PRIMARY KEY,stamp TEXT, digest TEXT, tags TEXT, features BLOB)')
    rows={}
    missing=[]
    paths=list(dict.fromkeys(task['paths']+([task['query']] if task.get('query') else [])))
    for p in paths:
        st=Path(p).stat()
        stamp=f'clip1-{st.st_size}-{st.st_mtime_ns}'
        row=db.execute('SELECT digest,tags,features FROM outfits WHERE path=? and stamp=?',(p,stamp)).fetchone()
        if row:rows[p]=row
        else:missing.append((p,stamp))
    for offset in range(0,len(missing),8):
        pair=missing[offset:offset+8]
        results=describe([p for p,_ in pair])
        for (p,stamp),(tags,v) in zip(pair,results):
            rows[p]=(hashlib.sha256(Path(p).read_bytes()).hexdigest(),tags,v.tobytes())
            db.execute('INSERT OR REPLACE INTO outfits VALUES(?,?,?,?,?)',(p,stamp,*rows[p]))
        db.commit()
        print(json.dumps({'done':len(rows),'total':len(paths)}),flush=True)
    scores={}
    if task.get('query'):
        digest,tags,f=rows[task['query']]
        vec=np.frombuffer(f,np.float32)
        words=set(tags.lower().replace(',',' ').split())
        for p in task['paths']:
            sha,t,v=rows[p]
            other=set(t.lower().replace(',',' ').split())
            scores[p]=2 if sha==digest else float(.72*np.dot(vec,np.frombuffer(v,np.float32))+.28*len(words&other)/max(1,len(words|other)))
    print(json.dumps({'tags':{p:rows[p][1] for p in task['paths']},'scores':scores}),flush=True)

if __name__=='__main__':
    main(json.loads(sys.stdin.buffer.read().decode('utf-8-sig')))
