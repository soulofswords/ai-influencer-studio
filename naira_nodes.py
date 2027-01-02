"""Naira's local wardrobe nodes. No arbitrary commands or user-entered paths."""
import json, subprocess
import nodes
from PIL import Image,ImageOps
import numpy as np
import torch

def studio(data):
    task=subprocess.run([r'C:\Program Files\nodejs\node.exe',r'G:\AI\influencer-studio\closet.js'],
                        input=json.dumps(data).encode(),capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)
    if task.returncode:
        raise RuntimeError(task.stderr.decode('utf8','replace')[-600:])
    return json.loads(task.stdout)

def image(file):
    with Image.open(file) as im:
        return torch.from_numpy(np.array(ImageOps.exif_transpose(im).convert('RGB')).astype(np.float32)/255.)[None]

class Choose:
    CATEGORY='Naira'
    FUNCTION='choose'
    RETURN_TYPES=('IMAGE','IMAGE','IMAGE','STRING','NAIRA_LOOK')
    RETURN_NAMES=('front','side collage','outfit','scene','selected look')
    @classmethod
    def INPUT_TYPES(cls):
        return {'required':{'prompt':('STRING',{'multiline':True,'default':''}),
                            'outfit_number':('INT',{'default':0,'min':0,'max':1000000,'tooltip':'0 picks an unused look by prompt. Positive numbers use the Studio picker order.'}),
                            'mode':(['Character','Affiliate'],)}}
    @classmethod
    def IS_CHANGED(cls,**kwargs):
        return float('nan')
    def choose(self,prompt,outfit_number,mode):
        look=studio({'command':'choose','number':outfit_number,'prompt':prompt})
        text='One vertical lifestyle photograph. Preserve the same adult identity from front reference 1 and alternate views 2. Dress her in the exact outfit from 3. Single subject, no collage. '
        if mode=='Affiliate':
            text+='Naturally showcase product 4 in use. Preserve the shape, color, proportions, label and packaging. Keep it clearly visible. '
        return image(look['front']),image(look['side']),image(look['file']),text+prompt,look

class SaveLook(nodes.SaveImage):
    CATEGORY='Naira'
    FUNCTION='finish'
    RETURN_TYPES=('IMAGE',)
    OUTPUT_NODE=True
    @classmethod
    def INPUT_TYPES(cls):
        return {'required':{'images':('IMAGE',),'look':('NAIRA_LOOK',)}}
    def finish(self,images,look):
        result=self.save_images(images,filename_prefix='Naira/look_'+str(look['number']))
        if result['ui']['images']:
            studio({'command':'mark','file':look['file']})
        return {'ui':result['ui'],'result':(images,)}

NODE_CLASS_MAPPINGS={'NairaWardrobe':Choose,'NairaSaveLook':SaveLook}
NODE_DISPLAY_NAME_MAPPINGS={'NairaWardrobe':'Naira • Prompt and outfit (0 = random)','NairaSaveLook':'Naira • Save still and tick outfit'}
