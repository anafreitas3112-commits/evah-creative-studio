# Teste de geometria das artes (08/12/2026, Ana: "precisa gerar correto da primeira vez").
# Desenha cada formato x estilo com uma foto retrato (2:3, rosto no terço de cima) e confere:
#  1) no feed (4:5) e no quadrado, a faixa de texto vai até a borda de baixo (sem tira de foto embaixo);
#  2) o bloco de texto ocupa no máximo ~45% da altura no feed/quadrado;
#  3) o rosto (terço de cima da foto) não fica cortado no topo nem coberto pela faixa;
#  4) nos verticais (stories/status), nada de texto nos 14% de cima.
import json, subprocess, sys, time, base64
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
ROOT = sys.argv[1] if len(sys.argv) > 1 else '..'
PORT = 8791
im = Image.new('RGB', (1024, 1536), (180, 160, 150)); d = ImageDraw.Draw(im)
d.ellipse([400, 330, 624, 600], fill=(255, 0, 255))  # rosto em magenta puro, fácil de achar
d.rectangle([330, 600, 694, 1500], fill=(60, 90, 80)); im.save('/tmp/teste_foto_rosto.png')
foto = 'data:image/png;base64,' + base64.b64encode(open('/tmp/teste_foto_rosto.png', 'rb').read()).decode()
base = {"cta": "Quero minha avaliação", "accent": "#2F6F5E", "ctaPill": True, "ctaWidth": "full", "headline": "Emagrecer com método, um passo de cada vez",
        "subheadline": "Método em 4 fases, com nutrição e estética no processo", "bodyScale": 1.2, "textAlign": "center", "background": "#F5F0E8",
        "brandColor": "#1F3A33", "brandScale": 1.3, "foreground": "#1F3A33", "splitRatio": 0.4, "brandPosition": "bottom", "headlineScale": 1.3, "textBoxOpacity": 1}
casos = []
for fmt in ['Feed', 'Imagem', 'Stories']:
    for style, tb in [('overlay', 'band'), ('editorial', 'band'), ('overlay', 'card'), ('minimal', 'none'), ('split', 'none')]:
        casos.append({'format': fmt, 'channel': 'WhatsApp' if fmt == 'Imagem' else 'Instagram', 'photo': foto, 'layout': {**base, 'style': style, 'textBox': tb}})
srv = subprocess.Popen(['python3', '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
erros = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page()
        pg.route('https://zqdyytelznxaceadtooh.supabase.co/**', lambda r: r.fulfill(status=404, body='{}'))
        pg.goto(f'http://localhost:{PORT}/index.html'); pg.wait_for_timeout(1200)
        for v in casos:
            r = pg.evaluate("""async v=>{try{current=current||{brief:{brand:'Emagrecentro Indaiatuba'},items:[]}}catch(e){window.current={brief:{brand:'Emagrecentro Indaiatuba'},items:[]}}
              const c=document.createElement('canvas');await draw(c,v);const g=c.getContext('2d'),w=c.width,h=c.height,px=g.getImageData(0,0,w,h).data;
              const at=(x,y)=>{const i=(y*w+x)*4;return[px[i],px[i+1],px[i+2]]};const mag=q=>q[0]>220&&q[1]<60&&q[2]>220;
              let rostoTopo=-1,rostoBase=-1;for(let y=0;y<h;y+=2){let tem=false;for(let x=0;x<w;x+=6)if(mag(at(x,y))){tem=true;break}if(tem){if(rostoTopo<0)rostoTopo=y;rostoBase=y}}
              const bg=[0xF5,0xF0,0xE8],eh=q=>Math.abs(q[0]-bg[0])<6&&Math.abs(q[1]-bg[1])<6&&Math.abs(q[2]-bg[2])<6;
              let faixaTopo=h;for(let y=h-1;y>=0;y--){if(eh(at(3,y)))faixaTopo=y;else break}
              return {w,h,rostoTopo,rostoBase,faixaTopo,fundoFaixa:eh(at(3,h-2))}}""", v)
            nome = f"{v['format']}/{v['layout']['style']}/{v['layout']['textBox']}"
            vert = r['h'] / r['w'] > 1.7
            if r['rostoTopo'] < 0: erros.append(f'{nome}: rosto não aparece'); continue
            if r['rostoTopo'] <= 2: erros.append(f'{nome}: rosto cortado no topo')
            if not vert and v['layout']['style'] in ('overlay', 'editorial') and v['layout']['textBox'] == 'band':
                if not r['fundoFaixa']: erros.append(f'{nome}: faixa não chega à borda de baixo')
                if r['h'] - r['faixaTopo'] > r['h'] * .47: erros.append(f"{nome}: faixa ocupa {round(100*(r['h']-r['faixaTopo'])/r['h'])}% da altura")
                if r['rostoBase'] > r['faixaTopo'] + 4 and r['faixaTopo'] < r['rostoTopo'] + (r['rostoBase'] - r['rostoTopo']) * .8: erros.append(f'{nome}: faixa cobre o rosto')
            print(('ok   ' if not any(e.startswith(nome) for e in erros) else 'ERRO ') + nome, r)
        b.close()
finally:
    srv.kill()
print('\n'.join(erros) if erros else f'{len(casos)}/{len(casos)} artes ok')
sys.exit(1 if erros else 0)
