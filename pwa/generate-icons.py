"""Original ImportClose install icons. Deterministic Pillow rasterizer (no third-party artwork).
Generate with: python pwa/generate-icons.py --write
PNG-only, no private inputs. Full-bleed gradient; important geometry within maskable safe region.
"""
from PIL import Image, ImageDraw
import base64, io, json, sys, pathlib, math
S=4
D=512*S
def rgb(s): return tuple(bytes.fromhex(s.lstrip('#')))
def render(kind, size, maskable=False):
    # High-contrast color families retain published brand navy, mint and amber.
    palette = ('#142F4D','#0D6870') if kind=='dashboard' else ('#0D4D57','#158C88')
    start,end=map(rgb,palette)
    img=Image.new('RGB',(D,D)); draw=ImageDraw.Draw(img)
    for y in range(D):
        t=y/(D-1); c=tuple(round(a+(b-a)*t) for a,b in zip(start,end))
        draw.line((0,y,D,y),fill=c)
    def pt(x): return round(x*S)
    def points(seq): return [(pt(x),pt(y)) for x,y in seq]
    def box(seq): return tuple(pt(v) for v in seq)
    def poly(seq, color):draw.polygon(points(seq),fill=color)
    def line(seq,color,width):
        draw.line(points(seq),fill=color,width=pt(width),joint='curve')
        r=width/2
        for x,y in (seq[0],seq[-1]):
            draw.ellipse(box((x-r,y-r,x+r,y+r)),fill=color)
    def ell(coords, color, outline=None,w=1):draw.ellipse(box(coords),fill=color,outline=outline,width=pt(w))
    def rounded(b,r,fill,outline=None,w=1):draw.rounded_rectangle(box(b),radius=pt(r),fill=fill,outline=outline,width=pt(w))
    # Faint ring gives shape at full resolution without encroaching on safe core.
    ell((52,52,460,460),None,'#4AA49F' if kind=='guides' else '#2F6374',2)
    mint='#86E3CE';cream='#FFF6D9';amber='#F3B84F';navy='#123449'
    if kind=='dashboard':
        # Package and reconciliation check. Shape mirrors the published box motif.
        poly([(126,204),(240,143),(368,210),(368,319),(240,383),(126,312)],'#134E60')
        poly([(126,204),(240,143),(368,210),(240,270)],'#286C75')
        poly([(240,270),(368,210),(368,319),(240,383)],'#1A5565')
        line([(126,204),(240,143),(368,210),(368,319),(240,383),(126,312),(126,204),(240,270),(368,210)],mint,8)
        line([(240,270),(240,383)],mint,8)
        line([(180,174),(307,235)],mint,7)
        line([(158,288),(195,324),(271,246)],cream,18)
        # small amber status medallion with original geometric check rather than text.
        ell((317,121,391,195),amber,navy,8)
        line([(335,158),(349,172),(374,144)],navy,10)
    else:
        # Open document guide, central binding and amber bookmark; brand mint check.
        poly([(116,176),(178,154),(248,175),(248,355),(181,334),(116,350)],'#F9F3DA')
        poly([(248,175),(324,154),(396,176),(396,350),(324,334),(248,355)],'#E5FAEF')
        line([(116,176),(178,154),(248,175),(324,154),(396,176),(396,350),(324,334),(248,355),(181,334),(116,350),(116,176)],mint,8)
        line([(248,175),(248,355)],navy,7)
        line([(146,207),(181,197),(221,209)],'#21736F',8)
        line([(146,235),(181,225),(221,238)],'#21736F',8)
        line([(146,264),(181,254),(221,267)],'#21736F',8)
        line([(275,207),(322,197),(363,208)],'#21736F',8)
        line([(275,235),(322,225),(363,237)],'#21736F',8)
        line([(280,282),(309,307),(361,259)],'#0E7166',13)
        poly([(315,154),(346,148),(346,221),(331,206),(315,221)],amber)
    # Both "any" and "maskable" art use safe core (everything meaningful within
    # x=116..396, y=121..383; actual important corners are inside radius 205).
    # The maskable version is full-bleed; any version adds a subtle frame only.
    if not maskable:rounded((9,9,503,503),54,None,'#B3E9D8',5)
    img=img.resize((size,size),Image.Resampling.LANCZOS)
    out=io.BytesIO();img.save(out,format='PNG',optimize=True)
    return out.getvalue()
def files():
    icons={f'{folder}/{filename}':render(kind,size,mask)
      for kind,folder in [('guides','marketing'),('dashboard','portal')]
      for filename,size,mask in [('pwa-icon-192.png',192,False),('pwa-icon-512.png',512,False),('pwa-icon-maskable.png',512,True),('pwa-touch.png',180,False)]}
    icons.update({f'pwa/icon-{kind}-1024.png':render(kind,1024) for kind in ('guides','dashboard')})
    return icons
if __name__=='__main__':
    if sys.argv[1:]==['--write']:
        root=pathlib.Path(__file__).resolve().parents[1]
        for path,content in files().items(): (root/path).write_bytes(content)
    else:
        print(json.dumps({path:base64.b64encode(content).decode('ascii') for path,content in files().items()}))
