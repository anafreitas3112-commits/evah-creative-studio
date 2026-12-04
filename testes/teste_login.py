import json, os, subprocess, time, sys
sys.path.insert(0, os.path.dirname(__file__))
from simulador_estudio import Estudio
ESTUDIO = Estudio()
from playwright.sync_api import sync_playwright
ROOT=sys.argv[1]
srv=subprocess.Popen(['python3','-m','http.server','8765','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
estado={'trocar':True,'senha_definida':None,'api_auth':None,'meta_auth':None,'alterada':None,'papel':'admin','unidades_pedidas':[]}
SB='https://zqdyytelznxaceadtooh.supabase.co'
def rota(route):
    r=route.request; u=r.url
    if r.method=='OPTIONS': return route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'})
    h={'Access-Control-Allow-Origin':'*','Content-Type':'application/json'}
    if '/storage/v1/object/sign/' in u: return ESTUDIO.arquivo(route)
    if '/functions/v1/agencia-estudio' in u:
        b=json.loads(r.post_data or '{}'); ESTUDIO.unidades.add(b.get('unidade')); return ESTUDIO.handle(route)
    if '/auth/v1/token' in u:
        b=json.loads(r.post_data or '{}')
        if b.get('password')=='errada': return route.fulfill(status=400,headers=h,body='{}')
        return route.fulfill(status=200,headers=h,body=json.dumps({'access_token':'TOK1','refresh_token':'R1','expires_in':3600}))
    if '/auth/v1/logout' in u: return route.fulfill(status=204,headers=h,body='')
    if '/functions/v1/agencia-conta' in u:
        b=json.loads(r.post_data)
        assert r.headers.get('authorization')=='Bearer TOK1'
        estado['unidades_pedidas'].append(b.get('unidade'))
        uns=[{'slug':'indaiatuba','nome':'Indaiatuba'}]+([{'slug':'itu','nome':'Itu'}] if estado['papel']=='rede' else [])
        un=b.get('unidade') if any(x['slug']==b.get('unidade') for x in uns) else 'indaiatuba'
        if b['acao']=='eu': return route.fulfill(status=200,headers=h,body=json.dumps({'nome':'Ana Teste','email':'ana@x.com','unidade':un,'papel':estado['papel'],'unidades':uns,'trocar_senha':estado['trocar']}))
        if b['acao']=='alterar_senha':
            if b['senha_atual']!='NovaSenha123': return route.fulfill(status=400,headers=h,body=json.dumps({'erro':'A senha atual está incorreta.'}))
            estado['alterada']=b['senha']; return route.fulfill(status=200,headers=h,body='{"ok":true}')
        if b['acao']=='definir_senha': estado['senha_definida']=b['senha']; estado['trocar']=False; return route.fulfill(status=200,headers=h,body='{"ok":true}')
        if b['acao']=='equipe_listar': return route.fulfill(status=200,headers=h,body=json.dumps({'unidade':un,'unidade_nome':un.title(),'papel':estado['papel'],'pessoas':[{'user_id':'1','nome':'Ana Teste','email':'ana@x.com','papel':'admin','ativo':True,'trocar_senha':False,'ultimo_acesso':None},{'user_id':'2','nome':'Bia','email':'bia@x.com','papel':'equipe','ativo':True,'trocar_senha':True,'ultimo_acesso':None}]}))
        if b['acao']=='equipe_cadastrar': return route.fulfill(status=200,headers=h,body=json.dumps({'user_id':'3','email':b['email'],'senha_provisoria':'Abc23xyzQ9'}))
    return route.fulfill(status=404,headers=h,body='{}')
def api(route):
    r=route.request
    if 'meta-connection' in r.url: estado['meta_auth']=r.headers.get('authorization'); return route.fulfill(status=200,headers={'Content-Type':'application/json'},body=json.dumps({'account':{'name':'Conta X','account_status':1,'currency':'BRL'},'permissions':['ads_read']}))
    estado['api_auth']=r.headers.get('authorization'); return route.fulfill(status=200,headers={'Content-Type':'application/json'},body='{"ok":1}')
erros=[]
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(); pg.on('pageerror',lambda e:erros.append(str(e)))
    pg.route(SB+'/**',rota); pg.route('**/api/**',api)
    pg.goto('http://localhost:8765/')
    assert pg.locator('#evahAuth').is_visible(), 'login não apareceu'
    pg.fill('#evahAuth input[type=email]','ana@x.com'); pg.fill('#evahAuth input[type=password]','errada'); pg.click('#evahAuth button')
    pg.wait_for_selector('#evahAuth .erro:has-text("incorretos")'); print('1 senha errada: mensagem ok')
    pg.fill('#evahAuth input[type=password]','provisoria1'); pg.click('#evahAuth button')
    pg.wait_for_selector('text=Crie sua senha'); print('2 senha provisória -> tela Crie sua senha ok')
    ins=pg.locator('#evahAuth input[type=password]'); ins.nth(0).fill('curta'); ins.nth(1).fill('curta'); pg.click('#evahAuth button')
    pg.wait_for_selector('#evahAuth .erro:has-text("8 caracteres")'); print('3 senha fraca recusada ok')
    ins.nth(0).fill('NovaSenha123'); ins.nth(1).fill('NovaSenha123'); pg.click('#evahAuth button')
    pg.wait_for_selector('#evahConta'); assert not pg.locator('#evahAuth').is_visible(); assert estado['senha_definida']=='NovaSenha123'; print('4 senha definida e app liberado ok')
    assert pg.locator('#evahConta a:has-text("Equipe")').count()==1; print('5 link Equipe para admin ok')
    pg.evaluate("fetch('/api/agency',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})"); pg.wait_for_timeout(300)
    assert estado['api_auth']=='Bearer TOK1', estado; print('6 token enviado às APIs ok')
    pg.reload(); pg.wait_for_selector('#evahConta'); print('7 sessão mantida após recarregar ok')
    pg.evaluate("renderMeta()") if pg.evaluate("typeof renderMeta")=='function' else None
    pg.evaluate("document.getElementById('metaStage')||document.body.insertAdjacentHTML('beforeend','<div id=metaStage></div>')"); pg.evaluate("renderMeta()")
    assert pg.locator('#metaStage input[type=password]').count()==0; pg.evaluate("[...document.querySelectorAll('#metaStage button')].find(b=>b.textContent.includes('Testar conexão real')).click()"); pg.wait_for_function("document.getElementById('metaStage').textContent.includes('Conta: Conta X')")
    assert estado['meta_auth']=='Bearer TOK1'; print('8 etapa Meta sem senha, usando o token ok')
    pg.goto('http://localhost:8765/equipe.html'); pg.wait_for_selector('text=Aguardando primeiro acesso'); print('9 Equipe lista a unidade ok')
    pg.fill('#nome','Carla'); pg.fill('#email','carla@x.com'); pg.click('#cadastrar'); pg.wait_for_selector('code:has-text("Abc23xyzQ9")'); print('10 cadastro mostra senha provisória ok')
    assert pg.locator('#evahConta button:has-text("Alterar senha")').count()==0
    pg.click('#minhaSenha'); ins=pg.locator('#evahAuth input[type=password]')
    ins.nth(0).fill('errada1'); ins.nth(1).fill('Outra4567'); ins.nth(2).fill('Outra4567'); pg.click('#evahAuth button[type=submit]')
    pg.wait_for_selector('#evahAuth .erro:has-text("incorreta")'); print('12 alterar senha: senha atual errada recusada ok')
    ins.nth(0).fill('NovaSenha123'); ins.nth(1).fill('Outra4567'); ins.nth(2).fill('Outra4567'); pg.click('#evahAuth button[type=submit]')
    pg.wait_for_selector('text=Senha alterada'); assert estado['alterada']=='Outra4567'; pg.click('#evahAuth button:has-text("Continuar")'); assert not pg.locator('#evahAuth').is_visible(); print('13 alterar senha ok')
    estado['papel']='rede'; pg.goto('http://localhost:8765/'); pg.wait_for_selector('#evahConta select')
    pg.select_option('#evahConta select','itu'); pg.wait_for_selector('#evahConta select'); pg.wait_for_timeout(300)
    assert pg.eval_on_selector('#evahConta select','e=>e.value')=='itu' and estado['unidades_pedidas'][-1]=='itu'; print('14 rede troca de unidade ok')
    pg.click('#evahConta button:has-text("Sair")'); pg.wait_for_selector('#evahAuth >> text=Entrar'); print('15 sair volta ao login ok')
    pg.screenshot(path='/home/claude/testes/login.png')
    b.close()
srv.terminate()
print('erros de página:', erros or 'nenhum')
