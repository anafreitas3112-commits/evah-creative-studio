# Layout novo (07/12/2026): Inicial com "Precisa de você agora", Criativos em grade com a peça aberta,
# Biblioteca com "Liberar para a equipe" (arte PNG + mensagem para lead novo e clientes da casa) e status da equipe.
# Uso: python3 testes/teste_layout_novo.py <pasta do repositório> [pasta para as capturas]
import json, os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador_estudio import Estudio, MetaSim, ChatSim, EstrSim, SB, H

ROOT = sys.argv[1]
FOTOS_DIR = sys.argv[2] if len(sys.argv) > 2 else None
PORT = 8769
BASE = f'http://localhost:{PORT}'
srv = subprocess.Popen(['python3', '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
PNG = ('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAUElEQVR42u3PMQ0AAAgDILVxW+uzAQ5JQgQKrmM1'
       'IiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiJyXBf+AS7TrqIqAAAAAElFTkSuQmCC')
try:
    exec(open('/tmp/fotos.py').read())
except Exception:
    FOTOS = [PNG, PNG, PNG]

MS = MetaSim()
CHAMADAS_IA = []
FOTO_COM_TEXTO = []
CS = ChatSim()
ES = EstrSim()
def montar(b, est, largura=1280, altura=900):
    ctx = b.new_context(viewport={'width': largura, 'height': altura}, device_scale_factor=1)
    pg = ctx.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.on('dialog', lambda d: d.accept())
    def sb(route):
        r = route.request; u = r.url
        if r.method == 'OPTIONS':
            return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
        if '/storage/v1/object/sign/' in u: return est.arquivo(route)
        if '/functions/v1/agencia-estudio' in u: return est.handle(route)
        if '/functions/v1/agencia-meta' in u: return MS.handle(route)
        if '/functions/v1/agencia-chat' in u: return CS.handle(route)
        if '/functions/v1/agencia-estrategista' in u: return ES.handle(route)
        if '/auth/v1/token' in u:
            return route.fulfill(status=200, headers=H, body=json.dumps({'access_token': 'TOK', 'refresh_token': 'R', 'expires_in': 3600}))
        if '/functions/v1/agencia-conta' in u:
            return route.fulfill(status=200, headers=H, body=json.dumps({'nome': 'Ana', 'email': 't@x.com', 'unidade': 'indaiatuba', 'papel': 'admin',
                                                                         'unidades': [{'slug': 'indaiatuba', 'nome': 'Indaiatuba'}], 'trocar_senha': False}))
        return route.fulfill(status=404, headers=H, body='{}')
    pg.route(SB + '/**', sb)
    def ia(route):
        b = json.loads(route.request.post_data or '{}')
        if '/api/research' in route.request.url:
            return route.fulfill(status=200, headers={'Content-Type': 'application/json'}, body=json.dumps({'text': 'Pesquisa: mulheres 40+ têm medo de exagero.'}))
        if b.get('action') == 'plan':
            plano = {'name': 'Lábios naturais 40+', 'objective': 'Conversas no WhatsApp', 'audience': 'Mulheres 40+', 'concept': 'Natural', 'offer': 'Avaliação sem custo', 'period': 'Dezembro', 'questions': [],
                     'channels': [{'channel': c, 'approach': 'x', 'formats': ['Feed'], 'kpi': 'conversas'} for c in b['brief']['channels']], 'tasks': []}
            return route.fulfill(status=200, headers={'Content-Type': 'application/json'}, body=json.dumps({'result': plano, 'id': 'x'}))
        res = {'lead': 'Oi! Tudo bem? Chegou novidade aqui na clínica: preenchimento labial natural, pensado para quem tem 40+. Quer agendar uma avaliação sem compromisso?',
               'casa': 'Oi, querida! Você que já é da casa vai amar: preenchimento labial com resultado natural. Separei um horário de avaliação para você esta semana, quer?'} if b.get('action') == 'mensagens' else {}
        CHAMADAS_IA.append(b.get('action'))
        if b.get('action') == 'image':
            res = {'photo': PNG}
        if b.get('action') == 'creative':
            res = {'headline': 'Sua boca, natural', 'subheadline': 'Avaliação com especialista', 'cta': 'Quero minha avaliação', 'copy': 'Legenda', 'visual': 'v', 'format': b.get('format'), 'channel': b.get('channel'), 'notes': '',
                   'layout': {'style': 'overlay', 'headline': 'Sua boca, natural', 'subheadline': 'Avaliação com especialista', 'cta': 'Quero minha avaliação', 'background': '#ffffff', 'foreground': '#111111', 'accent': '#173b34'}}
        if b.get('action') == 'foto_texto':
            res = {'tem_texto': FOTO_COM_TEXTO.pop(0) if FOTO_COM_TEXTO else False, 'onde': 'logotipo embaixo'}
        if b.get('action') == 'audit':
            res = {'score': 95, 'critical': [], 'improvements': [], 'summary': 'ok'}
        if b.get('action') == 'design':
            res = dict(b.get('layout') or {}, headline='Gordura localizada tem solução', style='overlay')
        if b.get('action') == 'anuncios_meta':
            res = {'genero': 'feminino', 'idade_min': 40, 'idade_max': 65, 'mensagem_inicial': 'Oi! Quero saber sobre gordura localizada', 'saudacao': 'Olá! Que bom que você chamou.',
                   'anuncios': [{'angulo': 'Resultado sem cirurgia', 'titulo': 'Gordura localizada tem saída', 'texto': 'Aquela gordurinha que não sai com dieta? Tem tratamento sem cirurgia. Chama no WhatsApp e agende sua avaliação.', 'mensagem_inicial': 'Oi! Vi o anúncio da gordura localizada sem cirurgia e quero saber mais'}]}
        route.fulfill(status=200, headers={'Content-Type': 'application/json'}, body=json.dumps({'result': res, 'id': 'x'}))
    pg.route('**/api/**', ia)
    sessao = {'access_token': 'TOK', 'refresh_token': 'R', 'expires_at': int(time.time() * 1000) + 3600_000}
    ctx.add_init_script(f"localStorage.setItem('evah-agencia-sessao', {json.dumps(json.dumps(sessao))})")
    return ctx, pg, erros

def pronto(pg):
    pg.wait_for_selector('#evahConta')
    pg.wait_for_function("typeof current!=='undefined' && current && current.id")
    pg.wait_for_timeout(400)

def foto(pg, nome):
    if FOTOS_DIR:
        pg.wait_for_timeout(500); pg.screenshot(path=os.path.join(FOTOS_DIR, nome + '.png'), full_page=False)

def item(i, canal, fmt, titulo, aprovado):
    return ("{id:crypto.randomUUID(),channel:%s,format:%s,copy:'Lábios com volume natural, sem exagero. Agende sua avaliação na Emagrecentro Indaiatuba.',"
            "visual:'mulher 40+ sorrindo',layout:{style:'overlay',headline:%s,subheadline:'Resultado natural aos 40+',cta:'Agende sua avaliação',"
            "background:'#173b34',foreground:'#ffffff',accent:'#f2c14e',headlineScale:1.3,ctaPill:true,textBox:'band',textBoxOpacity:.9},"
            "photo:%s,history:[],approved:%s}") % (json.dumps(canal), json.dumps(fmt), json.dumps(titulo), json.dumps(FOTOS[i % 3]), 'true' if aprovado else 'false')

def semear(pg):
    pg.evaluate("""(async()=>{const P=n=>({name:n,objective:'Agendar avaliações',audience:'Mulheres 40+',concept:'Natural',offer:'Avaliação',period:'Dezembro',questions:[],channels:[{channel:'Instagram',approach:'Feed',formats:['Feed'],kpi:'Agendamentos'}],tasks:[]});
      current.plan=P('Black Friday · Clientes da casa');current.approved=false;current.brief.request='Black Friday para clientes da casa';await save();
      current=fresh();current.plan=P('Gordura localizada 40+');current.approved=true;current.brief.request='Gordura localizada';
      current.items=[%s,%s];await save();
      current=fresh();current.plan=P('Preenchimento Labial Natural 40+');current.approved=true;current.brief.request='Preenchimento labial';
      current.items=[%s,%s,%s,%s];await save();})()""" % (
        item(1, 'Instagram', 'Feed', 'Gordura localizada tem solução', True), item(2, 'WhatsApp', 'Status', 'Avaliação gratuita', True),
        item(0, 'WhatsApp', 'Status', 'Lábios naturais aos 40+', True), item(1, 'WhatsApp', 'Imagem', 'Hidratação que se vê', False),
        item(2, 'Instagram', 'Feed', 'Contorno sem exagero', False), item(0, 'Instagram', 'Stories', 'Seu sorriso, mais você', False)))
    pg.wait_for_timeout(600)

resultados = []
with sync_playwright() as p:
    b = p.chromium.launch()
    try:
        est = Estudio()
        ctx, pg, erros = montar(b, est)
        pg.goto(BASE + '/'); pronto(pg); semear(pg); pg.reload(); pronto(pg)
        pg.wait_for_selector('#pendencias:not([hidden])')
        txt = pg.inner_text('#pendencias')
        assert 'Precisa de você agora' in txt and 'esperando aprovação' in txt and 'estratégia para aprovar' in txt, txt
        assert pg.locator('#campaignList article.camp').count() == 3, pg.locator('#campaignList article.camp').count()
        foto(pg, '1-inicial')
        # aba Estratégia para aprovar filtra
        pg.click('#abas button:has-text("Estratégia para aprovar")'); pg.wait_for_timeout(300)
        assert pg.locator('#campaignList article.camp').count() == 1
        pg.click('#abas button:has-text("Ativas")'); pg.wait_for_timeout(300)
        resultados.append(('Inicial: cartões, abas e "Precisa de você agora"', erros[:]))

        # Resolver agora → abre a campanha com peças pendentes na etapa Criativos
        pg.click('#pendencias button:has-text("Resolver agora")'); pg.wait_for_selector('#results:not([hidden])')
        assert pg.evaluate("current.plan.name") == 'Preenchimento Labial Natural 40+'
        assert pg.locator('#cards article.peca').count() == 3   # aba "Para aprovar"
        foto(pg, '2-criativos')
        pg.click('#cards article.peca >> nth=0 >> text=Abrir peça'); pg.wait_for_selector('dialog.peca-dlg[open]')
        pg.wait_for_timeout(500); foto(pg, '3-peca-aberta')
        pg.click('dialog.peca-dlg .ajuste button:has-text("Título maior")')
        assert 'título maior' in pg.input_value('dialog.peca-dlg .ajuste textarea')
        # Ajuste com pedido de arte e de foto juntos: a Evah faz os dois (antes ia tudo para um só)
        pg.click('dialog.peca-dlg .ajuste button:has-text("Outra foto")')
        CHAMADAS_IA.clear(); pg.click('dialog.peca-dlg .ajuste button:has-text("Pedir ajuste")')
        pg.wait_for_function("document.querySelector('#status').textContent.includes('Ajuste salvo')")
        assert CHAMADAS_IA[:2] == ['design', 'image'] and set(CHAMADAS_IA[2:]) <= {'foto_texto', 'revisao_texto'}, CHAMADAS_IA
        assert 'Arte:' in pg.inner_text('#status') and 'Foto nova' in pg.inner_text('#status'), pg.inner_text('#status')
        # Regra fixa 1: foto com texto/logotipo dentro é refeita sozinha uma vez
        CHAMADAS_IA.clear(); FOTO_COM_TEXTO[:] = [True]
        pg.evaluate("current.items.forEach(v=>{delete v.fotoVerificada})")
        r = pg.evaluate("(async()=>{const v=current.items.find(x=>x.photo);await review(v,true);return {f:!!v.fotoComTexto,e:v.error||''}})()")
        assert [x for x in CHAMADAS_IA if x != 'lessons'][:5] == ['audit', 'foto_texto', 'image', 'audit', 'foto_texto'] and not r['f'], (CHAMADAS_IA, r)
        # Conferência automática: título "bold" é corrigido sozinho; palavra proibida sem correção bloqueia a aprovação
        CHAMADAS_IA.clear()
        q = pg.evaluate("""(async()=>{const v=structuredClone(current.items.find(x=>x.photo&&!x.approved));v.id=crypto.randomUUID();v.layout.headline='bold';v.layout.cta='1.2';v.fotoVerificada=String(v.photo).length+':'+String(v.photo).slice(-48);v.fotoTextoOnde='';
          const q1=await garantirQualidade(v);const h=v.layout.headline;
          v.layout.headline='Resultado garantido na hora';const q2=await garantirQualidade(v,{tentativas:0});
          let bloqueou=false;current.items.push(v);try{await aprovar(v)}catch(e){bloqueou=/conferência/.test(e.message)}current.items.pop();
          return {ok1:q1.ok,h,ok2:q2.ok,p2:q2.problemas,bloqueou}})()""")
        assert q['ok1'] and q['h'] == 'Sua boca, natural' and 'creative' in CHAMADAS_IA, (q, CHAMADAS_IA)
        assert not q['ok2'] and any('proibida' in x for x in q['p2']), q
        antes = pg.evaluate("current.items.filter(v=>v.approved).length")
        aberta1 = pg.inner_text('dialog.peca-dlg .peca-topo b')
        pg.click('dialog.peca-dlg button:has-text("Aprovar e ir para a próxima")'); pg.wait_for_timeout(700)
        assert pg.evaluate("current.items.filter(v=>v.approved).length") == antes + 1
        assert pg.locator('dialog.peca-dlg[open]').count() == 1 and pg.inner_text('dialog.peca-dlg .peca-topo b') != aberta1
        pg.click('dialog.peca-dlg .peca-pe button:has-text("Fechar")'); pg.wait_for_timeout(300)
        assert pg.locator('#cards article.peca').count() == 2
        resultados.append(('Criativos: grade, peça aberta, atalho de ajuste, aprovar e ir para a próxima', erros[:]))

        # Biblioteca: liberar para a equipe
        pg.click('#backHome'); pg.wait_for_selector('#homeView:not([hidden])')
        pg.click('#biblio'); pg.wait_for_selector('#biblioView:not([hidden])'); pg.wait_for_selector('#equipeStatus:not([hidden])')
        assert 'Status de hoje: 6 de 9' in pg.inner_text('#equipeStatus')
        pg.click('#biblioAbas button:has-text("WhatsApp")'); pg.wait_for_timeout(400)
        assert all('WhatsApp' in t for t in pg.locator('#biblioGrid article .bib-meta').all_inner_texts())
        card = pg.locator('#biblioGrid article', has_text='Lábios naturais aos 40+')
        card.locator('button:has-text("Liberar para a equipe")').click()
        pg.wait_for_selector('dialog.dlg[open] textarea')
        pg.wait_for_function("[...document.querySelectorAll('dialog.dlg[open] textarea')].every(t=>t.value.length>20)")
        foto(pg, '4-liberar')
        pg.click('dialog.dlg[open] button:has-text("Liberar para a equipe")'); pg.wait_for_selector('dialog.dlg[open]', state='detached')
        eq = est.equipe
        assert len(eq) == 1, eq
        x = list(eq.values())[0]
        assert x['tipo'] == 'status' and x['texto_lead'].startswith('Oi!') and x['texto_casa'] and x['imagem_path'], x
        assert est.arquivos[x['imagem_path']][1][:4] == b'\x89PNG'
        pg.wait_for_timeout(500)
        assert 'Liberado para a equipe' in card.inner_text()
        pg.click('#biblioAbas button:has-text("Todos")'); pg.wait_for_timeout(600)
        foto(pg, '5-biblioteca')
        resultados.append(('Biblioteca: liberar para a equipe com arte PNG e duas mensagens; status da equipe', erros[:]))

        # Campanhas na Meta: propor com as peças aprovadas, aprovar (cria pausada), ativar; números da Meta
        pg.click('#biblioVoltar'); pg.wait_for_selector('#homeView:not([hidden])')
        pg.click('#campaignList article.camp:has-text("Gordura localizada 40+") button:has-text("Abrir")'); pg.wait_for_selector('#results:not([hidden])')
        pg.click('#stageNav button:has-text("4. Publicar")'); pg.wait_for_selector('#mediaStage:not([hidden]) .meta-ideia')
        assert pg.locator('#stageNav button').count() == 4
        pg.wait_for_selector('#mediaStage .aviso:not([hidden])'); pg.wait_for_timeout(500)
        foto(pg, '9-publicar-meta')
        pg.click('#mediaStage button:has-text("Gerar versão Stories")'); pg.wait_for_selector('#mediaStage button:has-text("Aprovar Stories")')
        pg.click('#mediaStage button:has-text("Aprovar Stories")'); pg.wait_for_selector('#mediaStage figcaption:has-text("Stories 9:16 ✓")')
        pg.click('#mediaStage button:has-text("Escrever com a Evah")'); pg.wait_for_function("document.querySelector('#mediaStage .meta-textos textarea').value.startsWith('Aquela')")
        assert pg.input_value('#mediaStage input[type=number] >> nth=1') == '40'
        pg.fill('#mediaStage input[type=number] >> nth=0', '25'); pg.dispatch_event('#mediaStage input[type=number] >> nth=0', 'change')
        pg.wait_for_selector('#mediaStage .meta-form select >> nth=0 >> option:has-text("ANDROMEDA")', state='attached')
        pg.select_option('#mediaStage .meta-form select >> nth=0', '1760944381278441')
        pg.wait_for_selector('#mediaStage select option:has-text("[EVAH] Clientes da casa")', state='attached')
        pg.select_option('#mediaStage .meta-form select >> nth=4', '120200000000001')
        pg.wait_for_timeout(300); foto(pg, '9b-publicar-pronto')
        pg.click('#mediaStage button:has-text("Criar na Meta (pausada)")'); pg.wait_for_selector('#mediaStage article.camp:has-text("Criada pausada")')
        nova = [c for c in MS.chamadas if c[0] == 'proposta_nova'][-1][1]
        assert nova['excluir'] == ['120200000000001'] and nova['incluir'] == [] and nova['conta'] == '1760944381278441', (nova['incluir'], nova['excluir'], nova.get('conta'))
        assert any(c[0] == 'situacao' and c[1].get('conta') == '1760944381278441' for c in MS.chamadas)
        assert nova['orcamento_diario'] == 25 and len(nova['anuncios']) == 1 and nova['anuncios'][0]['titulo'] == 'Gordura localizada tem saída' and nova['campanha_id'], nova
        assert nova.get('local') == 'cidade' and nova['anuncios'][0]['png_base64_vertical'] and nova['idade_min'] == 40 and nova['anuncios'][0]['mensagem_inicial'].startswith('Oi! Vi o anúncio da gordura'), {k: v for k, v in nova.items() if k != 'anuncios'}
        import base64 as _b, struct as _s
        def _tam(b64): d = _b.b64decode(b64); return _s.unpack('>II', d[16:24])
        assert _tam(nova['anuncios'][0]['png_base64']) == (1080, 1350) and _tam(nova['anuncios'][0]['png_base64_vertical']) == (1080, 1920)
        pg.click('#mediaStage article.camp button:has-text("Ativar")'); pg.wait_for_selector('#mediaStage article.camp:has-text("No ar")')
        assert MS.propostas[0]['status'] == 'ativa'
        foto(pg, '10-proposta-no-ar')
        # Feed e stories gerados soltos viram UM anúncio (par automático) e o par pode ser trocado
        par = pg.evaluate("""(async()=>{const base=current.items.find(v=>v.photo&&v.format==='Feed');
          const f={...structuredClone(base),id:crypto.randomUUID(),format:'Feed',channel:'Instagram',approved:true,conceptId:undefined,headline:'Feed solto'};f.layout={...f.layout,headline:'Feed solto'};
          const st={...structuredClone(base),id:crypto.randomUUID(),format:'Stories',channel:'Instagram',approved:true,conceptId:undefined,headline:'Stories solto'};st.layout={...st.layout,headline:'Stories solto'};
          current.items.push(f,st);stageView('media');await new Promise(r=>setTimeout(r,400));
          return {mesmo:!!f.conceptId&&f.conceptId===st.conceptId}})()""")
        assert par['mesmo'], par
        assert pg.locator('#mediaStage select:has(option:has-text("Nenhuma (a Meta recorta a do feed)"))').count() >= 1
        pg.evaluate("current.items=current.items.filter(v=>!['Feed solto','Stories solto'].includes(v.headline));stageView('media')")
        # Usar minha foto ou arte: arte pronta 4:5 vira Feed sem ajuste e Stories encaixado; foto vira arte criada pela Evah
        import tempfile
        from PIL import Image as _I
        arte = os.path.join(tempfile.gettempdir(), 'arte_pronta.png'); _I.new('RGB', (1080, 1350), '#c0a090').save(arte)
        pg.click('#stageNav button:has-text("3. Criativos")'); pg.wait_for_selector('#minhaArte:not([hidden])')
        pg.click('#minhaArte button:has-text("Enviar foto ou arte")')
        pg.set_input_files('#minhaArte input[type=file]', arte)
        pg.select_option('#minhaArte select >> nth=0', 'pronta'); pg.wait_for_selector('#minhaArte figcaption:has-text("no tamanho")')
        assert '1080×1350' in pg.inner_text('#minhaArte') and pg.is_visible('#minhaArte select >> nth=1')
        pg.fill('#minhaArte input[maxlength="60"]', 'Arte da Black'); pg.check('#minhaArte label.chk input')
        n0 = pg.evaluate("current.items.length")
        pg.click('#minhaArte button:has-text("Criar as peças")'); pg.wait_for_function(f"current.items.length === {n0 + 2}")
        fm = pg.evaluate("current.items.slice(-2).map(v=>[v.format,v.layout.style,v.fotoPropria,v.conceptId])")
        assert [x[0] for x in fm] == ['Feed', 'Stories'] and all(x[1] == 'pronta' and x[2] for x in fm) and fm[0][3] == fm[1][3], fm
        dims = pg.evaluate("(async()=>{const o=[];for(const v of current.items.slice(-2)){const c=document.createElement('canvas');await draw(c,v);o.push([c.width,c.height])}return o})()")
        assert dims == [[1080, 1350], [1080, 1920]], dims
        fotoarq = os.path.join(tempfile.gettempdir(), 'foto_clinica.png'); _I.new('RGB', (1024, 1536), '#d9b49a').save(fotoarq)
        pg.click('#minhaArte button:has-text("Enviar foto ou arte")')
        pg.set_input_files('#minhaArte input[type=file]', fotoarq)
        pg.select_option('#minhaArte select >> nth=0', 'foto')
        pg.uncheck('#minhaArte .chips label:has-text("Stories") input'); pg.check('#minhaArte label.chk input')
        CHAMADAS_IA.clear(); n0 = pg.evaluate("current.items.length")
        pg.click('#minhaArte button:has-text("Criar as peças")'); pg.wait_for_function(f"current.items.length === {n0 + 1}")
        assert 'image' not in CHAMADAS_IA and 'creative' in CHAMADAS_IA and 'design' in CHAMADAS_IA, CHAMADAS_IA
        assert pg.evaluate("current.items.at(-1).fotoPropria && current.items.at(-1).format==='Feed'")
        foto(pg, '10c-minha-arte')
        resultados.append(('Usar minha foto ou arte: arte pronta no tamanho certo e encaixada; foto vira arte sem foto nova', erros[:]))
        # Texto da arte com nome de estilo ("bold", "1.4") cai para o título certo da peça
        ok_txt = pg.evaluate("""(async()=>{const v=structuredClone(current.items.at(-1));v.layout.headline='bold';v.layout.cta='1.2';v.headline='Título certo';v.cta='Quero minha avaliação';const c=document.createElement('canvas');await draw(c,v);return true})()""")
        assert ok_txt
        # Refazer do zero (foto da clínica: sem foto nova) e excluir peça
        pg.click('#results .abas button:has-text("Todas")')
        pg.locator('#cards article.peca').last.locator('text=Abrir peça').click(); pg.wait_for_selector('dialog.peca-dlg[open]')
        CHAMADAS_IA.clear(); idv = pg.evaluate("current.items.at(-1).id")
        pg.click('dialog.peca-dlg button:has-text("Refazer do zero")'); pg.wait_for_function("document.querySelector('#status').textContent.includes('refeita do zero')")
        assert 'creative' in CHAMADAS_IA and 'image' not in CHAMADAS_IA and 'audit' in CHAMADAS_IA, CHAMADAS_IA
        assert pg.evaluate(f"current.items.at(-1).id === '{idv}' && current.items.at(-1).fotoPropria && current.items.at(-1).history.length > 0")
        n0 = pg.evaluate("current.items.length")
        pg.click('dialog.peca-dlg button:has-text("Descartar")'); pg.wait_for_selector('dialog.dlg:not(.peca-dlg)[open]')
        pg.click('dialog.dlg:not(.peca-dlg)[open] .bib-acoes button:has-text("Descartar")'); pg.wait_for_timeout(300)
        assert pg.evaluate("current.items.length") == n0, 'descartou sem motivo'
        pg.click('dialog.dlg:not(.peca-dlg)[open] button.aba:has-text("Marca em cima do rosto")')
        pg.fill('dialog.dlg:not(.peca-dlg)[open] textarea', 'ficou sem graça')
        pg.click('dialog.dlg:not(.peca-dlg)[open] .bib-acoes button:has-text("Descartar")'); pg.wait_for_function(f"current.items.length === {n0 - 1}")
        _d = pg.evaluate("current.descartes"); assert pg.evaluate(f"!current.items.some(v => v.id === '{idv}')") and _d[-1]['motivo'] == 'Marca em cima do rosto; ficou sem graça', _d
        pg.wait_for_function("/Descartada/.test(document.querySelector('#status').textContent)"); assert 'lessons' in CHAMADAS_IA, CHAMADAS_IA
        pg.wait_for_timeout(300)
        if pg.locator('dialog.peca-dlg[open]').count(): pg.keyboard.press('Escape')
        pg.wait_for_timeout(300)
        # Aprovar várias de uma vez
        pend = pg.evaluate("current.items.filter(v=>!v.approved).length")
        if pend >= 2:
            pg.click('#results .abas button:has-text("Para aprovar")'); pg.wait_for_timeout(300)
            pg.check('#batch label:has-text("Selecionar todas") input'); pg.wait_for_timeout(300)
            pg.click('#batch button:has-text("Aprovar selecionadas")')
            pg.wait_for_function("/aprovada/.test(document.querySelector('#status').textContent)")
            assert pg.evaluate("current.items.filter(v=>!v.approved).length") < pend, pg.inner_text('#status')
        resultados.append(('Peça: refazer do zero, descartar com motivo (vira lição) e aprovar várias de uma vez', erros[:]))
        pg.click('#stageNav button:has-text("4. Publicar")'); pg.wait_for_selector('#mediaStage:not([hidden])')
        # Publicar no status dos celulares (sem Meta), escolhendo os números
        pg.click('#mediaStage button:has-text("Status dos celulares")'); pg.wait_for_selector('#mediaStage label:has-text("1272")')
        assert pg.locator('#mediaStage .meta-ideia').count() >= 1 and 'Vertical 9:16 ✓' in pg.inner_text('#mediaStage')
        pg.check('#mediaStage label:has-text("1272") input'); pg.check('#mediaStage label:has-text("1758") input')
        pg.fill('#mediaStage .meta-textos textarea', 'Gordura localizada tem saída ✨ Chama aqui')
        pg.dispatch_event('#mediaStage .meta-textos textarea', 'change')
        foto(pg, '10b-status-celulares')
        pg.click('#mediaStage button:has-text("Postar agora nos status")'); pg.wait_for_selector('#mediaStage table.meta-tab td:has-text("postado")')
        sp = est.status_posts
        assert sorted(x['canal'] for x in sp) == ['clinica-1758', 'r1272'] and all(x['legenda'] == 'Gordura localizada tem saída ✨ Chama aqui' for x in sp), sp
        assert '✓' in pg.inner_text('#status')
        pg.click('#mediaStage button:has-text("Anúncio na Meta")'); pg.wait_for_selector('#mediaStage button:has-text("Criar na Meta (pausada)")')
        resultados.append(('Publicar: status dos celulares escolhendo os números (sem Meta), com histórico', erros[:]))
        pg.click('#backHome'); pg.wait_for_selector('#homeView:not([hidden])')
        pg.click('#homeView button:has-text("Meta")'); pg.wait_for_selector('#metaView table.meta-tab'); pg.wait_for_timeout(600)
        assert 'bem acima da média' in pg.inner_text('#metaView') and 'No ar' in pg.inner_text('#metaView')
        foto(pg, '11-numeros-meta')
        resultados.append(('Meta: propor com peças aprovadas, aprovar (pausada), ativar; números com avisos', erros[:]))

        # Fale com a Evah: conversa → cartão → Confirmar cria a campanha e prepara a estratégia
        pg.click('#metaView button:has-text("Voltar")'); pg.wait_for_selector('#homeView:not([hidden])')
        n0 = len(est.campanhas)
        pg.click('#evahChatBt'); pg.wait_for_selector('#evahChat:not([hidden]) .ec-evah')
        pg.fill('#ecTexto', 'Quero uma campanha de preenchimento labial para mulheres 40+, só Indaiatuba'); pg.press('#ecTexto', 'Enter')
        pg.wait_for_selector('#ecMsgs .ec-evah:has-text("condição especial")')
        pg.fill('#ecTexto', 'Sim, avaliação sem custo em dezembro'); pg.press('#ecTexto', 'Enter')
        pg.wait_for_selector('#ecMsgs .ec-card button:has-text("Confirmar")'); pg.wait_for_timeout(300)
        foto(pg, '12-chat-cartao')
        pg.click('#ecMsgs .ec-card button:has-text("Confirmar")')
        pg.wait_for_selector('#ecMsgs button:has-text("Me explica a estratégia")', timeout=20000)
        assert len(est.campanhas) == n0 + 1, (n0, len(est.campanhas))
        assert pg.evaluate("current.plan && current.plan.name") == 'Lábios naturais 40+'
        assert pg.evaluate("current.brief.channels") == ['Instagram', 'WhatsApp'] and 'dezembro' in pg.evaluate("current.brief.facts")
        assert not pg.locator('#proposal').is_hidden()
        assert any(c[0] == 'evento' for c in CS.chamadas)
        pg.click('#ecMsgs button:has-text("Me explica a estratégia")'); pg.wait_for_selector('#ecMsgs .ec-evah:has-text("Quer aprovar")')
        foto(pg, '13-chat-estrategia')
        pg.click('#ecFechar')
        resultados.append(('Fale com a Evah: pergunta o que falta, cartão de confirmação, cria a campanha e prepara a estratégia', erros[:]))

        # Estrategista (opcional): botão na inicial, resposta em segundo plano, plano por fases, fontes, criar campanha da fase, público de clientes
        pg.click('#backHome'); pg.wait_for_selector('#homeView:not([hidden])')
        n0 = len(est.campanhas)
        pg.click('#homeView button:has-text("Estrategista")'); pg.wait_for_selector('#evahChat:not([hidden]) #ecAbaEstr.on')
        pg.wait_for_selector('#ecMsgs .ec-evah:has-text("não precisa passar por aqui")')
        pg.fill('#ecTexto', 'O emagrecimento caiu com as canetas. Pós-caneta ou sem remédio?'); pg.press('#ecTexto', 'Enter')
        pg.wait_for_selector('#ecMsgs .ec-plano', timeout=20000); pg.wait_for_timeout(300)
        assert 'STEP 1 trial extension' in pg.inner_text('#ecMsgs .ec-fontes') or pg.locator('#ecMsgs .ec-fontes a').count() == 1
        assert 'A Agência faz' in pg.inner_text('#ecMsgs .ec-plano') and 'Teste A/B' in pg.inner_text('#ecMsgs .ec-plano')
        pg.wait_for_selector('#ecMsgs .ec-card:has-text("251 contatos")')
        foto(pg, '14-estrategista-plano')
        pg.click('#ecMsgs .ec-card button:has-text("Criar o público na Meta")'); pg.wait_for_timeout(300)
        assert not any(c[0] == 'publico_clientes' for c in MS.chamadas), 'criou sem confirmar privacidade'
        pg.check('#ecMsgs .ec-card label:has-text("LGPD") input')
        pg.click('#ecMsgs .ec-card button:has-text("Criar o público na Meta")'); pg.wait_for_timeout(300)
        assert not any(c[0] == 'publico_clientes' for c in MS.chamadas), 'criou sem escolher a conta'
        pg.wait_for_selector('#ecMsgs .ec-card select option:has-text("ANDROMEDA")', state='attached')
        pg.select_option('#ecMsgs .ec-card select', '1760944381278441')
        pg.click('#ecMsgs .ec-card button:has-text("Criar o público na Meta")')
        pg.wait_for_selector('#ecMsgs .ec-sistema:has-text("Público criado")')
        pc = [c[1] for c in MS.chamadas if c[0] == 'publico_clientes'][-1]
        assert pc['grupo'] == 'clientes' and pc['semelhante'] is True and pc['confirmo_privacidade'] is True and pc['conta'] == '1760944381278441', pc
        pg.click('#ecMsgs .ec-fase button:has-text("Criar esta campanha na Agência")')
        pg.wait_for_selector('#ecMsgs button:has-text("Abrir a campanha")', timeout=20000)
        assert len(est.campanhas) == n0 + 1 and pg.evaluate("current.brief.request").startswith('Campanha para quem usou caneta')
        assert any(c[0] == 'evento' and 'criada na Agência' in c[1]['texto'] for c in ES.chamadas)
        foto(pg, '15-estrategista-campanha')
        pg.click('#ecAbaCamp'); pg.wait_for_selector('#ecMsgs .ec-evah:has-text("Quer aprovar")')
        pg.click('#ecFechar')
        resultados.append(('Estrategista: opcional, plano por fases com fontes, público de clientes só com confirmação, cria a campanha da fase', erros[:]))

        # Celular
        ctx2, pm, erros2 = montar(b, est, 390, 844)
        pm.goto(BASE + '/'); pronto(pm); foto(pm, '6-cel-inicial')
        pm.click('#pendencias button:has-text("Resolver agora")'); pm.wait_for_selector('#results:not([hidden])'); pm.wait_for_timeout(500)
        pm.evaluate("document.getElementById('results').scrollIntoView()"); foto(pm, '7-cel-criativos')
        pm.click('#cards article.peca >> nth=0 >> text=Abrir peça'); pm.wait_for_selector('dialog.peca-dlg[open]'); foto(pm, '8-cel-peca')
        resultados.append(('Celular: inicial, criativos e peça aberta em tela cheia', erros2[:]))
    except Exception as e:
        resultados.append(('FALHA: ' + repr(e)[:600], []))
    b.close()
srv.terminate()
falhas = 0
for nome, err in resultados:
    ok = not nome.startswith('FALHA') and not err
    falhas += not ok
    print(('ok      ' if ok else 'FALHOU  ') + nome + ('' if not err else ' -> erros de página: ' + ' | '.join(err)[:400]))
print(f'{len(resultados) - falhas}/{len(resultados)} ok')
sys.exit(1 if falhas else 0)
