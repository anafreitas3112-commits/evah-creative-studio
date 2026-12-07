# Fase 3: o app com as campanhas na nuvem (agencia-estudio simulada).
# Uso: python3 testes/teste_nuvem.py <pasta do repositório>
import json, os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador_estudio import Estudio, SB, H

ROOT = sys.argv[1]
PORT = 8767
BASE = f'http://localhost:{PORT}'
srv = subprocess.Popen(['python3', '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
# Foto de teste: PNG 64x64 colorido, em data URL.
PNG = ('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAUElEQVR42u3PMQ0AAAgDILVxW+uzAQ5JQgQKrmM1'
       'IiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiJyXBf+AS7TrqIqAAAAAElFTkSuQmCC')

resultados = []
def cenario(nome):
    def deco(f): resultados.append((nome, f)); return f
    return deco

def montar(b, est, papel='admin', unidades=None, locais=None):
    unidades = unidades or [{'slug': 'indaiatuba', 'nome': 'Indaiatuba'}]
    ctx = b.new_context(); pg = ctx.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.on('dialog', lambda d: d.accept())
    def sb(route):
        r = route.request; u = r.url
        if r.method == 'OPTIONS':
            return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
        if '/storage/v1/object/sign/' in u: return est.arquivo(route)
        if '/functions/v1/agencia-estudio' in u: return est.handle(route)
        if '/auth/v1/token' in u:
            return route.fulfill(status=200, headers=H, body=json.dumps({'access_token': 'TOK', 'refresh_token': 'R', 'expires_in': 3600}))
        if '/functions/v1/agencia-conta' in u:
            body = json.loads(r.post_data or '{}'); un = body.get('unidade') if any(x['slug'] == body.get('unidade') for x in unidades) else unidades[0]['slug']
            return route.fulfill(status=200, headers=H, body=json.dumps({'nome': 'T', 'email': 't@x.com', 'unidade': un, 'papel': papel, 'unidades': unidades, 'trocar_senha': False}))
        return route.fulfill(status=404, headers=H, body='{}')
    pg.route(SB + '/**', sb)
    pg.route('**/api/**', lambda route: route.fulfill(status=200, headers={'Content-Type': 'application/json'}, body='{"result":{},"id":"x"}'))
    sessao = {'access_token': 'TOK', 'refresh_token': 'R', 'expires_at': int(time.time() * 1000) + 3600_000}
    ctx.add_init_script(f"localStorage.setItem('evah-agencia-sessao', {json.dumps(json.dumps(sessao))})")
    if locais:
        ctx.add_init_script("""(()=>{const dados=%s;const r=indexedDB.open('evah-agency-31',1);r.onupgradeneeded=()=>r.result.createObjectStore('campaigns',{keyPath:'id'});
          r.onsuccess=()=>{const t=r.result.transaction('campaigns','readwrite');for(const c of dados)t.objectStore('campaigns').put(c);}})()""" % json.dumps(locais))
    return ctx, pg, erros

def pronto(pg):
    pg.wait_for_selector('#evahConta')
    pg.wait_for_function("typeof current!=='undefined' && current && current.id")
    pg.wait_for_timeout(300)

def salvar(pg):
    pg.evaluate("save()"); pg.wait_for_timeout(400)

def acoes(est, nome): return [c for c in est.chamadas if c[0] == nome]

@cenario('Unidade sem campanhas: cria uma nova com o perfil da empresa e grava na nuvem')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    brief = pg.evaluate("current.brief")
    assert brief['brand'] == 'Empresa Teste' and brief['goal'] == 'Vendas' and brief['dna'] == 'Visual teste', brief
    assert len(est.campanhas) == 1 and acoes(est, 'perfil')
    return erros

@cenario('Briefing salvo volta igual depois de recarregar a página')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    pg.evaluate("current.brief.request='Campanha de dezembro';current.brief.channels=['Instagram','WhatsApp']"); salvar(pg)
    pg.reload(); pronto(pg)
    assert pg.evaluate("current.brief.request") == 'Campanha de dezembro'
    assert pg.evaluate("current.brief.channels") == ['Instagram', 'WhatsApp']
    return erros

@cenario('Foto nova sobe uma vez só (WebP); salvar de novo não sobe de novo')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    pg.evaluate("current.items=[{id:crypto.randomUUID(),channel:'Instagram',format:'Feed quadrado',copy:'Legenda',layout:{style:'minimal',headline:'Oi',subheadline:'',cta:'Agende',background:'#ffffff',foreground:'#000000',accent:'#00aa00'},photo:%s,history:[],approved:false}]" % json.dumps(PNG))
    salvar(pg); n = len(acoes(est, 'subir_foto')); salvar(pg)
    assert n == 1 and len(acoes(est, 'subir_foto')) == 1, ('uploads', n, len(acoes(est, 'subir_foto')))
    assert acoes(est, 'subir_foto')[0][1]['mime'] in ('image/webp', 'image/png'), acoes(est, 'subir_foto')[0][1]['mime']
    c = list(est.campanhas.values())[0]
    assert c['items'][0]['_foto'] and 'photo' not in c['items'][0], ('foto dentro da campanha', list(c['items'][0].keys()))
    return erros

@cenario('Depois de recarregar, a foto volta e a arte pode ser baixada (canvas sem bloqueio)')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    pg.evaluate("current.items=[{id:crypto.randomUUID(),channel:'Instagram',format:'Feed quadrado',copy:'L',layout:{style:'minimal',headline:'Oi',subheadline:'',cta:'Agende',background:'#ffffff',foreground:'#000000',accent:'#00aa00'},photo:%s,history:[],approved:false}]" % json.dumps(PNG))
    salvar(pg); pg.reload(); pronto(pg)
    assert pg.evaluate("current.items[0].photo.startsWith('data:')")
    ok = pg.evaluate("(async()=>{const c=document.createElement('canvas');await draw(c,current.items[0]);return c.toDataURL('image/png').length>100})()")
    assert ok
    return erros

@cenario('Histórico guarda no máximo 4 versões')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    pg.evaluate("current.items=[{id:crypto.randomUUID(),channel:'Instagram',format:'Feed quadrado',copy:'v0',layout:{style:'minimal',headline:'Oi',subheadline:'',cta:'x',background:'#ffffff',foreground:'#000000',accent:'#00aa00'},photo:%s,history:[],approved:false}];for(let i=1;i<=6;i++){snapshot(current.items[0]);current.items[0].copy='v'+i}" % json.dumps(PNG))
    salvar(pg)
    assert pg.evaluate("current.items[0].history.length") == 4
    assert [h['copy'] for h in list(est.campanhas.values())[0]['items'][0]['history']] == ['v2', 'v3', 'v4', 'v5']
    return erros

@cenario('Restaurar versão depois de recarregar traz a foto daquela versão')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    pg.evaluate("current.items=[{id:crypto.randomUUID(),channel:'Instagram',format:'Feed quadrado',copy:'antiga',layout:{style:'minimal',headline:'Oi',subheadline:'',cta:'x',background:'#ffffff',foreground:'#000000',accent:'#00aa00'},photo:%s,history:[],approved:false}];snapshot(current.items[0]);current.items[0].copy='nova'" % json.dumps(PNG))
    salvar(pg); pg.reload(); pronto(pg)
    assert not pg.evaluate("current.items[0].history[0].photo.startsWith('data:')")
    pg.evaluate("(async()=>{const v=current.items[0];const old=structuredClone(v.history[0]);await evahNuvem.fotoLocal(old);snapshot(v);Object.assign(v,old,{approved:false});await save()})()")
    pg.wait_for_timeout(500)
    assert pg.evaluate("current.items[0].copy") == 'antiga' and pg.evaluate("current.items[0].photo.startsWith('data:')")
    return erros

@cenario('Duplicar campanha copia as imagens para a nova (sem compartilhar arquivos)')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    pg.evaluate("current.items=[{id:crypto.randomUUID(),channel:'Instagram',format:'Feed quadrado',copy:'L',layout:{style:'minimal',headline:'Oi',subheadline:'',cta:'x',background:'#ffffff',foreground:'#000000',accent:'#00aa00'},photo:%s,history:[],approved:false}]" % json.dumps(PNG))
    salvar(pg); orig = pg.evaluate("current.id")
    pg.click('details.mais summary'); pg.click('#duplicate'); pg.wait_for_timeout(800)
    novo = pg.evaluate("current.id")
    assert novo != orig and len(est.campanhas) == 2
    fo, fn = est.campanhas[orig]['items'][0]['_foto'], est.campanhas[novo]['items'][0]['_foto']
    assert fo.split('/')[1] == orig and fn.split('/')[1] == novo and fo != fn
    return erros

@cenario('Arquivar pela Central de Campanhas grava na nuvem')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    pg.wait_for_selector('#campaignList button:has-text("Arquivar")'); pg.click('#campaignList button:has-text("Arquivar")'); pg.wait_for_timeout(800)
    assert list(est.campanhas.values())[0].get('archived') is True
    return erros

@cenario('Campanhas antigas do navegador: aviso, envio, sem duplicar e sem apagar do computador')
def _(b):
    est = Estudio()
    antiga = {'id': '44444444-4444-4444-4444-444444444444', 'brief': {'request': 'Antiga 1', 'brand': 'X', 'channels': ['Instagram']}, 'plan': {'name': 'Natal', 'channels': [{'channel': 'Instagram', 'approach': 'a', 'formats': ['Feed'], 'kpi': 'k'}]},
              'items': [{'id': '55555555-5555-5555-5555-555555555555', 'channel': 'Instagram', 'format': 'Feed', 'copy': 'c', 'photo': PNG, 'approved': True,
                         'history': [{'copy': 'h%d' % i, 'photo': PNG} for i in range(6)]}], 'approved': True, 'updated': 1}
    antiga2 = {'id': '66666666-6666-6666-6666-666666666666', 'brief': {'request': 'Antiga 2', 'brand': 'X', 'channels': []}, 'items': [], 'updated': 2}
    ctx, pg, erros = montar(b, est, locais=[antiga, antiga2]); pg.goto(BASE + '/'); pronto(pg)
    pg.wait_for_selector('#evahEnvio:has-text("2 campanha")')
    pg.click('#evahEnvio button'); pg.wait_for_selector('#evahEnvio small:has-text("enviada")', timeout=20000)
    txt = pg.inner_text('#evahEnvio small')
    assert '2 campanha(s) enviada(s)' in txt and '1 criativo(s)' in txt, txt
    assert antiga['id'] in est.campanhas and antiga2['id'] in est.campanhas
    assert len(est.campanhas[antiga['id']]['items'][0]['history']) == 4
    assert all(c[1].get('importacao') for c in acoes(est, 'salvar') if c[1]['campanha']['id'] in (antiga['id'], antiga2['id']))
    locais = pg.evaluate("new Promise(ok=>{const r=indexedDB.open('evah-agency-31',1);r.onsuccess=()=>{const g=r.result.transaction('campaigns').objectStore('campaigns').getAll();g.onsuccess=()=>ok(g.result.length)}})")
    assert locais == 2, 'apagou do computador'
    pg.reload(); pronto(pg); pg.wait_for_timeout(1200)
    assert pg.locator('#evahEnvio').count() == 0, 'aviso voltou depois de enviar'
    return erros

@cenario('Campanha alterada em outro lugar (409): avisa e não sobrescreve')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    est.forcar_409 = True; alertas = []
    pg.on('dialog', lambda d: alertas.append(d.message))
    pg.evaluate("save().catch(e=>status(e.message))"); pg.wait_for_timeout(600)
    assert any('alterada em outro lugar' in a for a in alertas), alertas
    return [e for e in erros if 'alterada em outro lugar' not in e]

@cenario('Gestão da rede: cada unidade vê só as próprias campanhas')
def _(b):
    est = Estudio(unidades=('indaiatuba', 'itu'))
    uns = [{'slug': 'indaiatuba', 'nome': 'Indaiatuba'}, {'slug': 'itu', 'nome': 'Itu'}]
    ctx, pg, erros = montar(b, est, papel='rede', unidades=uns); pg.goto(BASE + '/'); pronto(pg)
    pg.evaluate("current.brief.request='Só de Indaiatuba'"); salvar(pg)
    pg.select_option('#evahConta select', 'itu'); pronto(pg)
    assert pg.evaluate("current.brief.request") != 'Só de Indaiatuba'
    unidades = {c['unidade'] for c in est.campanhas.values()}
    assert unidades == {'indaiatuba', 'itu'}, unidades
    assert all(c[1]['unidade'] == 'itu' for c in est.chamadas[-3:])
    return erros

@cenario('Exportar todas traz as campanhas completas (com criativos)')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    pg.evaluate("current.items=[{id:crypto.randomUUID(),channel:'Instagram',format:'Feed quadrado',copy:'L',layout:{style:'minimal',headline:'Oi',subheadline:'',cta:'x',background:'#ffffff',foreground:'#000000',accent:'#00aa00'},photo:%s,history:[],approved:false}]" % json.dumps(PNG))
    salvar(pg)
    todas = pg.evaluate("evahNuvem.todasCompletas()")
    assert len(todas) == 1 and len(todas[0]['items']) == 1 and todas[0]['items'][0]['photo'].startswith('data:')
    return erros

@cenario('Imagem do tamanho real (1024x1536) sobe em WebP e bem menor que o PNG')
def _(b):
    est = Estudio(); ctx, pg, erros = montar(b, est); pg.goto(BASE + '/'); pronto(pg)
    tam_png = pg.evaluate("""(()=>{const c=document.createElement('canvas');c.width=1024;c.height=1536;const x=c.getContext('2d');
      for(let i=0;i<400;i++){x.fillStyle=`hsl(${i*7%360},60%,${30+i%40}%)`;x.beginPath();x.arc((i*97)%1024,(i*53)%1536,40+i%60,0,7);x.fill()}
      window.__grande=c.toDataURL('image/png');return window.__grande.length})()""")
    pg.evaluate("current.items=[{id:crypto.randomUUID(),channel:'Instagram',format:'Feed quadrado',copy:'L',layout:{style:'minimal',headline:'Oi',subheadline:'',cta:'x',background:'#ffffff',foreground:'#000000',accent:'#00aa00'},photo:window.__grande,history:[],approved:false}]")
    salvar(pg); pg.wait_for_timeout(800)
    sub = acoes(est, 'subir_foto')[-1][1]
    assert sub['mime'] == 'image/webp' and len(sub['base64']) < tam_png / 2, (sub['mime'], len(sub['base64']), tam_png)
    return erros

falhas = 0
with sync_playwright() as p:
    browser = p.chromium.launch()
    for nome, f in resultados:
        try:
            erros = f(browser)
            if erros: falhas += 1; print('FALHOU  ', nome, '-> erros de página:', erros)
            else: print('ok      ', nome)
        except Exception as e:
            falhas += 1; print('FALHOU  ', nome, '->', type(e).__name__, str(e)[:400])
    browser.close()
srv.terminate()
print(f'\n{len(resultados) - falhas}/{len(resultados)} cenários ok')
sys.exit(1 if falhas else 0)
