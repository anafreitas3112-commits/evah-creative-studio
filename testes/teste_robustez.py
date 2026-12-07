# Testes de robustez do login do Agência: falhas do Supabase, rede, token vencido,
# armazenamento corrompido, permissões e o app de campanhas funcionando depois do login.
# Uso: python3 testes/teste_robustez.py <pasta do repositório>
import json, os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from simulador_estudio import Estudio
from playwright.sync_api import sync_playwright

ROOT = sys.argv[1]
PORT = 8766
SB = 'https://zqdyytelznxaceadtooh.supabase.co'
BASE = f'http://localhost:{PORT}'
srv = subprocess.Popen(['python3', '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
H = {'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}
resultados = []

def cenario(nome):
    def deco(f):
        resultados.append((nome, f))
        return f
    return deco

class Mock:
    def __init__(self):
        self.eu = {'status': 200, 'papel': 'admin', 'trocar': False}
        self.token_status = 200
        self.refresh_status = 200
        self.token_n = 0
        self.refresh_n = 0
        self.api_auth = []
        self.externo_auth = []
        self.meta_status = 200
        self.conta_status_override = None
        self.abortar_token = False
        self.estudio = Estudio()
        self.expira_curto = False
    def sb(self, route):
        r = route.request; u = r.url
        if r.method == 'OPTIONS':
            return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
        if '/storage/v1/object/sign/' in u:
            return self.estudio.arquivo(route)
        if '/functions/v1/agencia-estudio' in u:
            return self.estudio.handle(route)
        if '/auth/v1/token' in u:
            if self.abortar_token:
                return route.abort()
            if 'refresh_token' in u:
                self.refresh_n += 1
                time.sleep(0.2)
                if self.refresh_status != 200:
                    return route.fulfill(status=self.refresh_status, headers=H, body='{}')
                return route.fulfill(status=200, headers=H, body=json.dumps({'access_token': 'TOK_NOVO', 'refresh_token': 'R2', 'expires_in': 30 if self.expira_curto else 3600}))
            self.token_n += 1
            if self.token_status != 200:
                return route.fulfill(status=self.token_status, headers=H, body='{}')
            return route.fulfill(status=200, headers=H, body=json.dumps({'access_token': 'TOK1', 'refresh_token': 'R1', 'expires_in': 30 if self.expira_curto else 3600}))
        if '/auth/v1/logout' in u:
            return route.fulfill(status=204, headers=H, body='')
        if '/functions/v1/agencia-conta' in u:
            b = json.loads(r.post_data or '{}')
            if self.conta_status_override:
                st, corpo = self.conta_status_override
                return route.fulfill(status=st, headers=H, body=json.dumps(corpo))
            if b['acao'] == 'eu':
                if self.eu['status'] != 200:
                    return route.fulfill(status=self.eu['status'], headers=H, body=json.dumps({'erro': 'Você não tem acesso ao Evah Agência.'}))
                return route.fulfill(status=200, headers=H, body=json.dumps({'nome': 'Teste', 'email': 't@x.com', 'unidade': 'indaiatuba', 'papel': self.eu['papel'], 'unidades': [{'slug': 'indaiatuba', 'nome': 'Indaiatuba'}], 'trocar_senha': self.eu['trocar']}))
            if b['acao'] == 'equipe_listar':
                return route.fulfill(status=200, headers=H, body=json.dumps({'unidade': 'indaiatuba', 'unidade_nome': 'Indaiatuba', 'papel': 'admin', 'pessoas': []}))
        return route.fulfill(status=404, headers=H, body='{}')
    def api(self, route):
        r = route.request
        if 'meta-connection' in r.url:
            if self.meta_status != 200:
                return route.fulfill(status=self.meta_status, headers={'Content-Type': 'application/json'}, body=json.dumps({'message': 'Sem permissão para a conexão Meta.'}))
            return route.fulfill(status=200, headers={'Content-Type': 'application/json'}, body=json.dumps({'account': {'name': 'Conta X', 'account_status': 1, 'currency': 'BRL'}, 'permissions': []}))
        self.api_auth.append(r.headers.get('authorization'))
        return route.fulfill(status=200, headers={'Content-Type': 'application/json'}, body='{"result":{},"id":"x"}')
    def externo(self, route):
        self.externo_auth.append(route.request.headers.get('authorization'))
        return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}, body='{}')

def nova_pagina(browser, mock, sessao=None, storage_cru=None):
    ctx = browser.new_context()
    pg = ctx.new_page()
    erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.route(SB + '/**', mock.sb)
    pg.route('**/api/**', mock.api)
    pg.route('https://externo.example/**', mock.externo)
    if sessao is not None or storage_cru is not None:
        valor = storage_cru if storage_cru is not None else json.dumps(sessao)
        ctx.add_init_script(f"try{{localStorage.setItem('evah-agencia-sessao', {json.dumps(valor)})}}catch(e){{}}")
    return ctx, pg, erros

def sessao_valida():
    return {'access_token': 'TOK1', 'refresh_token': 'R1', 'expires_at': int(time.time() * 1000) + 3600_000}

def login(pg):
    pg.fill('#evahAuth input[type=email]', 't@x.com'); pg.fill('#evahAuth input[type=password]', 'Senha1234'); pg.click('#evahAuth button[type=submit]')

@cenario('Tela de login cobre o app desde o carregamento (sem sessão)')
def _(b):
    m = Mock(); ctx, pg, erros = nova_pagina(b, m)
    pg.goto(BASE + '/'); assert pg.locator('#evahAuth').is_visible(); assert pg.locator('#evahAuth input[type=email]').is_visible()
    return erros

@cenario('Supabase fora do ar no login (falha de rede): mostra erro e libera o botão')
def _(b):
    m = Mock(); m.abortar_token = True; ctx, pg, erros = nova_pagina(b, m)
    pg.goto(BASE + '/'); login(pg)
    pg.wait_for_function("document.querySelector('#evahAuth .erro').textContent.length>0")
    assert pg.locator('#evahAuth button[type=submit]').is_enabled()
    return [e for e in erros if 'Failed to fetch' not in e]

@cenario('Supabase com erro 500 no login: mensagem amigável')
def _(b):
    m = Mock(); m.token_status = 500; ctx, pg, erros = nova_pagina(b, m)
    pg.goto(BASE + '/'); login(pg)
    pg.wait_for_selector('#evahAuth .erro:has-text("Não foi possível entrar")')
    return erros

@cenario('Função de contas fora do ar (500) com sessão salva: volta ao login com mensagem')
def _(b):
    m = Mock(); m.conta_status_override = (500, {'erro': 'Falha inesperada'}); ctx, pg, erros = nova_pagina(b, m, sessao_valida())
    pg.goto(BASE + '/'); pg.wait_for_selector('#evahAuth .erro:has-text("Falha inesperada")')
    assert pg.locator('#evahConta').count() == 0
    return erros

@cenario('Pessoa sem acesso ao Agência (403): não entra e vê o motivo')
def _(b):
    m = Mock(); m.eu['status'] = 403; ctx, pg, erros = nova_pagina(b, m)
    pg.goto(BASE + '/'); login(pg)
    pg.wait_for_selector('#evahAuth .erro:has-text("não tem acesso")')
    assert pg.locator('#evahConta').count() == 0
    assert pg.evaluate("localStorage.getItem('evah-agencia-sessao')") is None
    return erros

@cenario('Sessão salva corrompida: ignora e mostra o login sem erro')
def _(b):
    m = Mock(); ctx, pg, erros = nova_pagina(b, m, storage_cru='{isso não é json')
    pg.goto(BASE + '/'); pg.wait_for_selector('#evahAuth input[type=email]')
    return erros

@cenario('Token vencido: renova sozinho e entra')
def _(b):
    m = Mock(); s = sessao_valida(); s['expires_at'] = 1000
    ctx, pg, erros = nova_pagina(b, m, s)
    pg.goto(BASE + '/'); pg.wait_for_selector('#evahConta')
    assert m.refresh_n == 1
    assert 'TOK_NOVO' in pg.evaluate("localStorage.getItem('evah-agencia-sessao')")
    return erros

@cenario('Renovação do token falha: volta ao login, sem tela em branco')
def _(b):
    m = Mock(); m.refresh_status = 400; s = sessao_valida(); s['expires_at'] = 1000
    ctx, pg, erros = nova_pagina(b, m, s)
    pg.goto(BASE + '/'); pg.wait_for_selector('#evahAuth input[type=email]')
    assert pg.evaluate("localStorage.getItem('evah-agencia-sessao')") is None
    return erros

@cenario('Várias chamadas com token vencido: renova uma vez só')
def _(b):
    m = Mock(); m.expira_curto = True; ctx, pg, erros = nova_pagina(b, m)
    pg.goto(BASE + '/'); login(pg); pg.wait_for_selector('#evahConta')
    pg.wait_for_timeout(2000)  # espera o app terminar de carregar as campanhas
    n0 = m.refresh_n
    pg.evaluate("Promise.all([1,2,3,4].map(()=>fetch('/api/agency',{method:'POST',body:'{}'})))")
    pg.wait_for_timeout(800)
    assert m.refresh_n - n0 == 1, (n0, m.refresh_n)
    assert m.api_auth[-4:] == ['Bearer TOK_NOVO'] * 4, m.api_auth
    return erros

@cenario('Token não vaza para outros sites; Request e URL absoluta recebem o token')
def _(b):
    m = Mock(); ctx, pg, erros = nova_pagina(b, m, sessao_valida())
    pg.goto(BASE + '/'); pg.wait_for_selector('#evahConta')
    pg.evaluate("fetch('https://externo.example/x')")
    pg.evaluate(f"fetch(new Request('{BASE}/api/research',{{method:'POST',body:'{{}}'}}))")
    pg.evaluate(f"fetch('{BASE}/api/refine-copy',{{method:'POST',body:'{{}}',headers:{{'Content-Type':'application/json'}}}})")
    pg.wait_for_timeout(400)
    assert m.externo_auth == [None], m.externo_auth
    assert m.api_auth[-2:] == ['Bearer TOK1', 'Bearer TOK1'], m.api_auth
    return erros

@cenario('Papel equipe: sem link Equipe e /equipe.html devolve ao app')
def _(b):
    m = Mock(); m.eu['papel'] = 'equipe'; ctx, pg, erros = nova_pagina(b, m, sessao_valida())
    pg.goto(BASE + '/'); pg.wait_for_selector('#evahConta')
    assert pg.locator('#evahConta a:has-text("Equipe")').count() == 0
    pg.goto(BASE + '/equipe.html'); pg.wait_for_url(BASE + '/'); pg.wait_for_selector('#evahConta')
    return erros

@cenario('Sessão expirada no meio do uso (401 na Equipe): volta ao login')
def _(b):
    m = Mock(); ctx, pg, erros = nova_pagina(b, m, sessao_valida())
    pg.goto(BASE + '/equipe.html'); pg.wait_for_selector('#evahConta')
    m.conta_status_override = (401, {'erro': 'Entre novamente.'})
    pg.click('#evahConta button:has-text("Sair")') if False else None
    pg.fill('#nome', 'Fulano'); pg.fill('#email', 'f@x.com'); pg.click('#cadastrar')
    pg.wait_for_selector('#evahAuth input[type=email]')
    return erros

@cenario('App de campanhas funciona depois do login (nova campanha, navegação, salvar)')
def _(b):
    m = Mock(); ctx, pg, erros = nova_pagina(b, m, sessao_valida())
    pg.goto(BASE + '/'); pg.wait_for_selector('#evahConta')
    pg.wait_for_function("document.getElementById('library').options.length>0")
    n0 = pg.evaluate("document.getElementById('library').options.length")
    pg.click('#new'); pg.wait_for_timeout(500)
    for nome in ['1. Briefing', '2. Estratégia', '3. Criativos', '4. Publicar na Meta']:
        pg.click(f'#stageNav button:has-text("{nome}")'); pg.wait_for_timeout(150)
    pg.click('#backHome'); pg.wait_for_timeout(300)
    n1 = pg.evaluate("document.getElementById('library').options.length")
    assert n1 >= n0, (n0, n1)
    return erros

@cenario('Conexão Meta sem permissão (403): mensagem clara, botão volta a funcionar')
def _(b):
    m = Mock(); m.meta_status = 403; ctx, pg, erros = nova_pagina(b, m, sessao_valida())
    pg.goto(BASE + '/'); pg.wait_for_selector('#evahConta')
    pg.click('#new'); pg.wait_for_timeout(300)
    pg.click('#backHome'); pg.wait_for_timeout(300)
    pg.click('#homeView button:has-text("Meta")'); pg.wait_for_selector('#metaView:not([hidden])')
    pg.click('#metaView details.mais summary')
    pg.click('#metaStage button:has-text("Testar conexão real")')
    pg.wait_for_selector('#metaStage >> text=Sem permissão')
    assert pg.locator('#metaStage button:has-text("Testar conexão real")').is_enabled()
    return erros

@cenario('Navegador sem localStorage (modo restrito): login ainda funciona na sessão')
def _(b):
    m = Mock(); ctx = b.new_context(); pg = ctx.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    ctx.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new Error('bloqueado')}})")
    pg.route(SB + '/**', m.sb); pg.route('**/api/**', m.api)
    pg.goto(BASE + '/'); login(pg); pg.wait_for_selector('#evahConta')
    # o app de campanhas usa IndexedDB, não localStorage; erros dele aqui não vêm do login
    return [e for e in erros if 'bloqueado' not in e]

@cenario('Duas abas: renovação numa aba não derruba a outra; sair numa aba sai das duas')
def _(b):
    m = Mock(); m.expira_curto = True; ctx, pg, erros = nova_pagina(b, m)
    pg.goto(BASE + '/'); login(pg); pg.wait_for_selector('#evahConta')
    pg2 = ctx.new_page(); pg2.on('pageerror', lambda e: erros.append(str(e)))
    pg2.route(SB + '/**', m.sb); pg2.route('**/api/**', m.api)
    pg2.goto(BASE + '/'); pg2.wait_for_selector('#evahConta')
    # simula o Supabase: um refresh token só vale uma vez
    usados = set()
    def sb_rotativo(route):
        r = route.request
        if '/auth/v1/token' in r.url and 'refresh_token' in r.url:
            rt = json.loads(r.post_data)['refresh_token']
            if rt in usados:
                return route.fulfill(status=400, headers=H, body='{}')
            usados.add(rt); m.refresh_n += 1
            return route.fulfill(status=200, headers=H, body=json.dumps({'access_token': 'TOK_%d' % m.refresh_n, 'refresh_token': 'RT_%d' % m.refresh_n, 'expires_in': 30}))
        return m.sb(route)
    for p_ in (pg, pg2):
        p_.unroute(SB + '/**'); p_.route(SB + '/**', sb_rotativo)
    pg.evaluate("fetch('/api/agency',{method:'POST',body:'{}'})"); pg.wait_for_timeout(500)
    pg2.evaluate("fetch('/api/agency',{method:'POST',body:'{}'})"); pg2.wait_for_timeout(500)
    assert pg2.locator('#evahConta').count() == 1 and not pg2.locator('#evahAuth').is_visible(), 'a segunda aba caiu'
    assert m.api_auth[-1].startswith('Bearer TOK_'), m.api_auth
    pg.click('#evahConta button:has-text("Sair")')
    pg2.wait_for_selector('#evahAuth >> text=Você saiu em outra aba.')
    return erros

falhas = 0
with sync_playwright() as p:
    browser = p.chromium.launch()
    for nome, f in resultados:
        try:
            erros = f(browser)
            if erros:
                falhas += 1; print('FALHOU  ', nome, '-> erros de página:', erros)
            else:
                print('ok      ', nome)
        except Exception as e:
            falhas += 1; print('FALHOU  ', nome, '->', type(e).__name__, str(e)[:300])
    browser.close()
srv.terminate()
print(f'\n{len(resultados) - falhas}/{len(resultados)} cenários ok')
sys.exit(1 if falhas else 0)
