from pathlib import Path
import requests,hashlib,concurrent.futures
root=Path('F:/AI/ComfyUI_windows_portable/ComfyUI/models')
def install(item):
    repo,folder,file=item
    dest=root/folder/file
    local=root/'text_encoders'/'naira_qwen3_vl_4b_instruct_text.safetensors'
    if file=='qwen_3_4b.safetensors' and local.is_file() and not dest.exists():
        print('Using local Qwen3-VL text weights. Skipping Qwen download.',flush=True)
        return
    tmp=dest.with_suffix('.part')
    url='https://huggingface.co/'+repo+'/resolve/main/'+('split_files/'+folder+'/' if repo.startswith('Comfy') else '')+file
    head=requests.head(url,timeout=30)
    head.raise_for_status()
    sha=head.headers['x-linked-etag'].strip('"')
    if not dest.exists():
        offset=tmp.stat().st_size if tmp.exists() else 0
        if offset<int(head.headers['x-linked-size']):
            with requests.get(url+'?download=true',stream=True,headers={'Range':f'bytes={offset}-'} if offset else {},timeout=120) as r:
                r.raise_for_status()
                with tmp.open('ab' if r.status_code==206 else 'wb') as f:
                    for block in r.iter_content(65536): f.write(block)
    with (dest if dest.exists() else tmp).open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=sha: raise ValueError('Hash mismatch '+file)
    if not dest.exists(): tmp.rename(dest)
    print('Verified',file,flush=True)
def retry(item):
    import time
    for i in range(12):
        try: return install(item)
        except requests.RequestException as err:
            print(item[-1],type(err).__name__,flush=True)
            time.sleep(15)
    raise RuntimeError('Download interrupted. Run again to resume '+item[-1])
if __name__=='__main__':
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        list(pool.map(retry,[('black-forest-labs/FLUX.2-klein-4b-fp8','diffusion_models','flux-2-klein-4b-fp8.safetensors'),('Comfy-Org/Z-Image-Turbo','text_encoders','qwen_3_4b.safetensors'),('Comfy-Org/Flux-2-Dev','vae','flux2-vae.safetensors')]))


