"""Visible bottom-right Gemini sparkle and Veo text. Input is always read-only."""
import base64, json, re, subprocess, sys
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image,ImageOps
root=Path(__file__).parent/'vendor/gemini'
cv.setNumThreads(2)

def templates():
    for p in sorted(root.glob('bg_*.png')):
        a=np.asarray(Image.open(p).convert('L'),np.float32)/255
        for w in ([48,24,32,36,40,44,52,56,60,64,72] if len(a)==48 else [96,80,88,104,112,128]):
            yield 'Gemini',cv.resize(a,(w,w),interpolation=cv.INTER_AREA)
    raw=(root/'veoTextWatermarkTemplates.js').read_text(encoding='utf8')
    for w,h,s in re.findall(r"'veo-text-(\d+)x(\d+)': '([a-zA-Z0-9+/=]+)'",raw):
        a=np.frombuffer(base64.b64decode(s),np.uint8).reshape(int(h),int(w)).astype(np.float32)
        yield 'Veo',a/a.max()*.18

def high(a):
    return a-cv.GaussianBlur(a,(0,0),1.6)

def detect(rgb):
    h,w=rgb.shape[:2]
    corner=rgb[-260:,-300:]
    g=cv.cvtColor(corner,cv.COLOR_RGB2GRAY).astype(np.float32)
    edge=high(g)
    best=None
    for label,a in templates():
        y,x=a.shape
        if min(g.shape)<max(x,y):continue
        _,score,_,(u,v)=cv.minMaxLoc(cv.matchTemplate(edge,high(a),cv.TM_CCOEFF_NORMED))
        if score<.61 or (best and score<=best[0]):continue
        patch=g[v:v+y,u:u+x]
        if patch.std()<2:continue
        if np.corrcoef(patch.ravel(),a.ravel())[0,1]<.43:continue
        best=(score,label,u+w-g.shape[1],v+h-g.shape[0],a)
    return best

def clean(rgb,hit):
    _,_,x,y,alpha=hit
    h,w=alpha.shape
    p=rgb[y:y+h,x:x+w]
    old=p.astype(np.float32)
    a=alpha[...,None]
    # Select strength by residual edge energy, including a no-change candidate.
    def energy(z):return np.mean(high(z.mean(2))**2)
    base=energy(old)
    best=base
    for gain in (.55,.75,.9,1.,1.1,1.25,1.45,1.75):
        mix=np.minimum(a*gain,.9)
        z=(old-255*mix)/(1-mix)
        val=energy(z)
        if val<best:result=z;best=val
    if best>=base*.94:return False
    p[:]=np.clip(np.rint(result),0,255).astype(np.uint8)
    return True

def process(src,dst):
    if Path(dst).exists() or Path(src).resolve()==Path(dst).resolve():raise ValueError('Choose a new output path.')
    if Path(src).suffix.lower() in ('.png','.webp','.jpg','.jpeg'):
        with Image.open(src) as im:
            im=ImageOps.exif_transpose(im)
            rgb=np.array(im.convert('RGB'))
            hit=detect(rgb)
            if not hit or not clean(rgb,hit):return {}
            out=Image.fromarray(rgb)
            if 'A' in im.getbands():out.putalpha(im.getchannel('A'))
            out.save(dst)
            return dict(label=hit[1],score=round(hit[0],3),frames=1)
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_streams','-of','json',src]))['streams'][0]
    cap=cv.VideoCapture(src)
    fps=info['avg_frame_rate']
    total=int(cap.get(cv.CAP_PROP_FRAME_COUNT))
    hits=[]
    for i in sorted(set([0,total//4,total//2,3*total//4,max(0,total-2)])):
        cap.set(cv.CAP_PROP_POS_FRAMES,i)
        ok,bgr=cap.read()
        if ok:
            hit=detect(cv.cvtColor(bgr,cv.COLOR_BGR2RGB))
            if hit:hits.append(hit)
    cap.release()
    if not hits:return {}
    hit=max(hits,key=lambda h:h[0])
    if sum(1 for h in hits if h[1:4]==hit[1:4] and h[4].shape==hit[4].shape)<min(2,total):return {}
    cap=cv.VideoCapture(src)
    width,height=int(cap.get(3)),int(cap.get(4))
    cmd=['ffmpeg','-nostdin','-loglevel','error','-n','-f','rawvideo','-pix_fmt','bgr24','-s',f'{width}x{height}','-r',fps,'-i','pipe:0','-i',src,'-map','0:v','-map','1:a?','-c:v','libx264','-threads','4','-crf','16','-preset','fast','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',dst]
    changed=count=0
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as p:
        while True:
            ok,bgr=cap.read()
            if not ok:break
            changed+=int(clean(bgr,hit))
            count+=1
            p.stdin.write(bgr.tobytes())
        p.stdin.close()
        cap.release()
        if p.wait() or abs(total-count)>1:raise RuntimeError('Incomplete video clean. Original retained.')
    return dict(label=hit[1],score=round(hit[0],3),frames=changed) if changed else {}

if __name__=='__main__':print(json.dumps(process(*sys.argv[1:])))
