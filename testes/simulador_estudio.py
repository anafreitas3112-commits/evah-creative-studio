# Simulador da função agencia-estudio para os testes de tela (guarda tudo em memória).
# Imita as mesmas regras da função real: unidade obrigatória, versão de controle (409),
# importação que não sobrescreve, caminhos de imagem só da unidade e cópia para outra campanha.
import base64, json, re, uuid

SB = 'https://zqdyytelznxaceadtooh.supabase.co'
H = {'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}


class Estudio:
    def __init__(self, unidades=('indaiatuba',)):
        self.unidades = set(unidades)
        self.campanhas = {}     # id -> campanha (formato do app, sem fotos) + unidade
        self.arquivos = {}      # caminho -> (mime, bytes)
        self.chamadas = []      # (acao, corpo)
        self.usos = []
        self.perfil = {'empresa': 'Empresa Teste', 'identidade_visual': 'Visual teste', 'objetivo': 'Vendas', 'divulgacao': 'Pago'}
        self.forcar_409 = False

    def link(self, p):
        return f'{SB}/storage/v1/object/sign/agencia-estudio/{p}?token=t'

    def arquivo(self, route):
        p = route.request.url.split('/agencia-estudio/', 1)[1].split('?')[0]
        if p not in self.arquivos:
            return route.fulfill(status=404, headers=H, body='{}')
        mime, dados = self.arquivos[p]
        return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Content-Type': mime}, body=dados)

    def handle(self, route):
        r = route.request
        if r.method == 'OPTIONS':
            return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
        b = json.loads(r.post_data or '{}')
        acao, un = b.get('acao'), b.get('unidade')
        self.chamadas.append((acao, b))
        ok = lambda corpo: route.fulfill(status=200, headers=H, body=json.dumps(corpo))
        falha = lambda st, msg: route.fulfill(status=st, headers=H, body=json.dumps({'erro': msg}))
        if un not in self.unidades:
            return falha(403, 'Sem acesso a esta unidade.')
        if acao == 'perfil':
            return ok(self.perfil)
        if acao == 'listar':
            l = [c for c in self.campanhas.values() if c['unidade'] == un]
            l.sort(key=lambda c: -c['updated'])
            return ok({'campanhas': [{'id': c['id'], 'plan': {'name': (c.get('plan') or {}).get('name')} if c.get('plan') else None,
                                      'brief': {'brand': c['brief'].get('brand'), 'request': c['brief'].get('request')},
                                      'items': [{'approved': bool(i.get('approved'))} for i in c.get('items', [])],
                                      'approved': bool(c.get('approved')), 'archived': bool(c.get('archived')), 'updated': c['updated'],
                                      'versao': c['versao'], '_status': c.get('_status') or 'Rascunho', '_leve': True} for c in l]})
        if acao == 'existe':
            return ok({'existentes': [i for i in b.get('ids', []) if i in self.campanhas]})
        if acao == 'abrir':
            c = self.campanhas.get(b.get('id'))
            if not c or c['unidade'] != un:
                return falha(404, 'Campanha não encontrada nesta unidade.')
            c = json.loads(json.dumps(c))
            c.pop('unidade', None); c.pop('_status', None)
            for it in c.get('items', []):
                for o in [it] + it.get('history', []):
                    if o.get('_foto'):
                        o['photo'] = o['_fotoSrc'] = self.link(o['_foto'])
            if c.get('_referencia'):
                c['reference'] = c['_referenciaSrc'] = self.link(c['_referencia'])
            return ok({'campanha': c})
        if acao == 'subir_foto':
            ext = {'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg'}.get(b.get('mime'))
            if not ext:
                return falha(400, 'Imagem inválida')
            p = f"{un}/{b['campanha_id']}/{uuid.uuid4()}.{ext}"
            self.arquivos[p] = (b['mime'], base64.b64decode(b['base64']))
            return ok({'caminho': p})
        if acao == 'salvar':
            c = b['campanha']
            atual = self.campanhas.get(c['id'])
            if atual and atual['unidade'] != un:
                return falha(403, 'Campanha de outra unidade.')
            if atual and b.get('importacao'):
                return ok({'versao': atual['versao'], 'ignorada': True})
            if self.forcar_409 or (atual and c.get('versao') is not None and c['versao'] != atual['versao']):
                return falha(409, 'Esta campanha foi alterada em outro lugar. Recarregue a página para ver a versão mais nova.')
            remap = {}
            def garantir(p):
                if not p:
                    return None
                if not re.match(rf'^{un}/[0-9a-f-]{{36}}/[0-9a-f-]{{36}}\.(webp|png|jpg)$', p):
                    raise ValueError('caminho inválido')
                if p.split('/')[1] == c['id']:
                    return p
                if p not in remap:
                    novo = f"{un}/{c['id']}/{uuid.uuid4()}.{p.rsplit('.', 1)[1]}"
                    self.arquivos[novo] = self.arquivos[p]
                    remap[p] = novo
                return remap[p]
            try:
                c['_referencia'] = garantir(c.get('_referencia'))
                for it in c.get('items', []):
                    it['_foto'] = garantir(it.get('_foto'))
                    it['history'] = it.get('history', [])[-4:]
                    for h in it['history']:
                        h['_foto'] = garantir(h.get('_foto'))
            except ValueError as e:
                return falha(400, str(e))
            c['unidade'] = un
            c['versao'] = (atual['versao'] if atual else 0) + 1
            c['updated'] = (max([x['updated'] for x in self.campanhas.values()] or [0]) + 1000)
            self.campanhas[c['id']] = c
            return ok({'versao': c['versao'], 'atualizado': c['updated'], 'remap': remap})
        if acao == 'registrar_uso':
            self.usos.append(b)
            return ok({'ok': True})
        if acao == 'aprendizado':
            return ok({'regras': getattr(self, 'regras', []), 'atualizado': None})
        if acao == 'aprendizado_salvar':
            self.regras = b.get('regras', []); return ok({'regras': self.regras})
        if acao == 'biblioteca':
            itens = []
            for c in self.campanhas.values():
                if c['unidade'] != un or c.get('archived'):
                    continue
                for it in c.get('items', []):
                    if not (it.get('copy') or it.get('_foto')):
                        continue
                    lay = it.get('layout') or {}
                    itens.append({'id': it['id'], 'campanha_id': c['id'], 'campanha': (c.get('plan') or {}).get('name') or c['brief'].get('request', '')[:80],
                                  'channel': it.get('channel'), 'format': it.get('format'), 'headline': lay.get('headline'), 'subheadline': lay.get('subheadline'),
                                  'cta': lay.get('cta'), 'copy': it.get('copy'), 'layout': lay, 'photo': self.link(it['_foto']) if it.get('_foto') else None,
                                  'brand': c['brief'].get('brand'), 'approved': bool(it.get('approved')), 'updated': c['updated']})
            return ok({'itens': itens})
        # Biblioteca da equipe (07/12/2026)
        eq = self.__dict__.setdefault('equipe', {})
        if acao == 'equipe_itens':
            return ok({'itens': [dict(x, imagem=self.link(x['imagem_path']) if x.get('imagem_path') else None) for x in eq.values() if x['ativo']]})
        if acao == 'equipe_liberar':
            if not b.get('texto_lead') and not b.get('texto_casa'):
                return falha(400, 'Escreva a mensagem que vai junto')
            cam = None
            if b.get('png_base64'):
                cam = f"{un}/equipe/{uuid.uuid4()}.png"; self.arquivos[cam] = ('image/png', base64.b64decode(b['png_base64']))
            x = eq.get(b['criativo_id']) or {'id': str(uuid.uuid4()), 'criativo_id': b['criativo_id'], 'usado_por': 0}
            x.update({'tipo': b.get('tipo'), 'titulo': b.get('titulo'), 'texto_lead': b.get('texto_lead'), 'texto_casa': b.get('texto_casa'), 'ativo': True,
                      'imagem_path': cam or x.get('imagem_path')})
            eq[b['criativo_id']] = x
            return ok({'id': x['id']})
        if acao == 'equipe_retirar':
            for x in eq.values():
                if x['id'] == b.get('id'): x['ativo'] = False
            return ok({'ok': True})
        if acao == 'equipe_status':
            return ok({'ativo': True, 'total': 9, 'postaram': ['Ana', 'Lucy', 'Bia', 'Carla', 'Duda', 'Gabi'], 'faltam': ['Júlia', 'Priscila', 'Letícia'],
                       'sugerido': next((x['titulo'] for x in eq.values() if x['ativo'] and x['tipo'] == 'status'), None)})
        if acao == 'marca':
            return ok({'logo': None, 'rodape': getattr(self, 'rodape', '')})
        if acao == 'marca_salvar':
            self.rodape = b.get('rodape', ''); self.logo = bool(b.get('logo_png'))
            return ok({'ok': True, 'rodape': self.rodape, 'logo': self.logo})
        if acao == 'status_numeros':
            return ok({'numeros': [{'slug': 'clinica-1758', 'nome': '1758', 'final': '1758', 'padrao': True},
                                   {'slug': 'n1324', 'nome': '1324', 'final': '1324', 'padrao': False},
                                   {'slug': 'r1272', 'nome': '1272', 'final': '1272', 'padrao': False}]})
        if acao == 'status_postar':
            if not b.get('canais'): return falha(400, 'Escolha pelo menos um celular.')
            if not b.get('png_base64'): return falha(400, 'Arte inválida.')
            self.status_posts = getattr(self, 'status_posts', [])
            res = []
            for c in b['canais']:
                self.status_posts.append({'criativo_id': b['criativo_id'], 'canal': c, 'legenda': b.get('legenda'), 'png': len(b['png_base64'])})
                res.append({'canal': c, 'final': c[-4:], 'ok': True, 'erro': None})
            return ok({'ok': True, 'resultado': res})
        if acao == 'status_historico':
            return ok({'itens': [{'id': str(i), 'final': x['canal'][-4:], 'titulo': x['legenda'], 'legenda': x['legenda'], 'situacao': 'postado',
                                  'pedido_por_nome': 'Ana', 'criado_em': '2026-12-07T18:00:00Z', 'postado_em': '2026-12-07T18:00:01Z'} for i, x in enumerate(getattr(self, 'status_posts', []))]})
        return falha(400, 'Ação inválida')


class MetaSim:
    """Simula a função agencia-meta (campanhas na Meta da Agência): mesmas regras de status e travas, sem falar com a Meta."""
    def __init__(self):
        self.propostas, self.chamadas, self.teto = [], [], 50

    def handle(self, route):
        r = route.request
        if r.method == 'OPTIONS':
            return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
        b = json.loads(r.post_data or '{}'); a = b.get('acao'); self.chamadas.append((a, b))
        ok = lambda c: route.fulfill(status=200, headers=H, body=json.dumps(c))
        falha = lambda m: route.fulfill(status=400, headers=H, body=json.dumps({'erro': m}))
        if a == 'situacao':
            return ok({'conta': '425016453817246', 'teto_diario': self.teto, 'teto_mensal': 1500, 'max_mudancas_dia': 10, 'parado': False,
                       'gasto': {'hoje': 12.5, 'mes': 310.4}, 'ao_vivo': {'campanhas': [{'id': '1', 'nome': 'X', 'diario': 20}], 'orcamento_diario': 20}, 'publica': True})
        if a == 'numeros':
            return ok({'de': b['de'], 'ate': b['ate'], 'atualizado_em': '2026-12-07T13:20:00Z', 'total': {'gasto': 520.3, 'conversas': 61, 'cliques': 900, 'impressoes': 80000, 'custo_conversa': 8.53},
                       'campanhas': [{'campanha_id': '1', 'campanha': 'Gordura localizada 40+', 'conta': '1760944381278441', 'gasto': 300.1, 'impressoes': 50000, 'cliques': 700, 'conversas': 45, 'ativa': True, 'custo_conversa': 6.67, 'ctr': 0.014, 'avisos': ['custo por conversa abaixo da média: candidata a receber mais verba']},
                                     {'campanha_id': '2', 'campanha': 'Capilar masculino', 'conta': '425016453817246', 'gasto': 220.2, 'impressoes': 30000, 'cliques': 80, 'conversas': 16, 'ativa': True, 'custo_conversa': 13.76, 'ctr': 0.0027, 'avisos': ['custo por conversa R$ 13,76, bem acima da média (R$ 8,53)', 'poucos cliques para tanta gente vendo: vale trocar o criativo']}]})
        if a == 'propostas':
            return ok({'propostas': self.propostas, 'teto_diario': self.teto, 'parado': False, 'publica': True})
        if a == 'contas':
            return ok({'contas': [{'conta': '425016453817246', 'nome': 'Piloto', 'piloto': True, 'teto_diario': 50, 'teto_mensal': 1500, 'conta_inteira': True},
                                  {'conta': '1760944381278441', 'nome': 'AD-2025-EMAGRECENTRO-NEW-ANDROMEDA', 'piloto': False, 'teto_diario': 100, 'teto_mensal': 3100, 'conta_inteira': True}]})
        if a == 'publicos':
            return ok({'conta': '425016453817246', 'erro_meta': None, 'publicos': [{'id': '120200000000001', 'nome': '[EVAH] Clientes da casa (ativas)', 'tipo': 'CUSTOM', 'tamanho_min': 1000, 'tamanho_max': 1200, 'da_evah': True}]})
        if a == 'publico_previa':
            return ok({'grupo': b['grupo'], 'rotulo': 'Clientes da casa (ativas)', 'contatos': 251, 'com_email': 120})
        if a == 'publico_clientes':
            if b.get('confirmo_privacidade') is not True: return falha('Confirme o aviso de privacidade')
            if not b.get('conta'): return falha('Escolha em qual conta de anúncios')
            return ok({'publico': {'id': '120200000000002', 'nome': '[EVAH] Clientes da casa (ativas)', 'enviados': 251}, 'semelhante': {'id': '120200000000003'} if b.get('semelhante') else None,
                       'aviso': None, 'nota': 'A Meta leva algumas horas para cruzar a lista.'})
        if a == 'proposta_nova':
            if b.get('orcamento_diario', 0) > self.teto: return falha('A verba passa do teto diário')
            if not b.get('anuncios'): return falha('Escolha pelo menos uma peça aprovada')
            if not b.get('conta'): return falha('Escolha em qual conta de anúncios')
            for x in b['anuncios']:
                assert base64.b64decode(x['png_base64'])[:4] == b'\x89PNG'
                if x.get('png_base64_vertical'): assert base64.b64decode(x['png_base64_vertical'])[:4] == b'\x89PNG'
            p = {'id': str(uuid.uuid4()), 'status': 'aguardando', 'nome': b['nome'], 'orcamento_diario': b['orcamento_diario'], 'criado_por': 'agencia',
                 'publico': {'genero': b['genero'], 'idade_min': b['idade_min'], 'idade_max': b['idade_max'], 'mensagem_inicial': b.get('mensagem_inicial'), 'incluir': b.get('incluir', []), 'excluir': b.get('excluir', [])}, 'justificativa': 'Peças da campanha da Evah Agência ' + b.get('campanha_id', ''),
                 'anuncios': [{'titulo': x['titulo'], 'texto': x['texto'], 'imagem_url': 'data:image/png;base64,' + x['png_base64']} for x in b['anuncios']]}
            self.propostas.insert(0, p); return ok({'proposta': p})
        p = next((x for x in self.propostas if x['id'] == b.get('id')), None)
        if not p: return falha('Proposta não encontrada')
        prox = {'proposta_aprovar': ('aguardando', 'publicada'), 'proposta_ativar': ('publicada', 'ativa'), 'proposta_pausar': ('ativa', 'pausada'), 'proposta_recusar': ('aguardando', 'recusada')}.get(a)
        if not prox: return falha('Ação inválida')
        if p['status'] != prox[0] and not (a == 'proposta_ativar' and p['status'] == 'pausada'): return falha('Status errado')
        p['status'] = prox[1]
        if a == 'proposta_aprovar': p['meta'] = {'posicionamentos': 'facebook, instagram e status do WhatsApp', 'avisos': [], 'ads': [{'formato': 'feed 4:5 + stories 9:16, com mensagem pronta'}]}
        return ok({'proposta': p})


class ChatSim:
    """Simula a função agencia-chat: 1ª fala → pergunta; 2ª → cartão criar_campanha; depois → explica a estratégia."""
    def __init__(self):
        self.msgs, self.chamadas = [], []

    def handle(self, route):
        r = route.request
        if r.method == 'OPTIONS':
            return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
        b = json.loads(r.post_data or '{}'); a = b.get('acao'); self.chamadas.append((a, b))
        ok = lambda c: route.fulfill(status=200, headers=H, body=json.dumps(c))
        novo = lambda papel, texto, acoes=None: {'id': str(uuid.uuid4()), 'papel': papel, 'texto': texto, 'acoes': acoes, 'criado_em': '2026-12-07T16:00:00Z'}
        if a == 'inicio': return ok({'msgs': self.msgs, 'nome': 'Ana'})
        if a == 'limpar': self.msgs = []; return ok({'ok': True})
        if a == 'evento': m = novo('sistema', b['texto']); self.msgs.append(m); return ok({'msg': m})
        if a == 'falar':
            eu = novo('eu', b.get('texto') or '(áudio)'); self.msgs.append(eu)
            n = len([x for x in self.msgs if x['papel'] == 'eu'])
            if n == 1: ev = novo('evah', 'Ótimo! Vai ter alguma condição especial, tipo avaliação sem custo? Se não, sigo sem oferta.')
            elif n == 2: ev = novo('evah', 'Perfeito. Resumo:\n• Preenchimento labial natural\n• Mulheres 40+, só Indaiatuba\nToque em Confirmar para eu criar a campanha e preparar a estratégia.',
                                   [{'tipo': 'criar_campanha', 'dados': {'nome': 'Lábios naturais 40+', 'pedido': 'Campanha de preenchimento labial natural para mulheres 40+ em Indaiatuba, com avaliação sem custo em dezembro.',
                                     'objetivo': 'Captação de leads', 'canais': ['Instagram', 'WhatsApp'], 'divulgacao': 'Orgânico e pago', 'fatos': 'Avaliação sem custo em dezembro. Público: mulheres 40+.', 'assumido': ['Canais Instagram e WhatsApp']}}])
            else: ev = novo('evah', 'A estratégia propõe conversas no WhatsApp com foco em naturalidade. Quer aprovar?')
            self.msgs.append(ev); return ok({'minha': eu, 'resposta': ev})
        return route.fulfill(status=400, headers=H, body='{"erro":"Ação inválida"}')


class EstrSim:
    """Simula a função agencia-estrategista: falar responde na hora (pendente) e a resposta chega por 'novas' com plano, público e fontes."""
    def __init__(self):
        self.msgs, self.chamadas, self.fila = [], [], []

    def handle(self, route):
        r = route.request
        if r.method == 'OPTIONS':
            return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
        b = json.loads(r.post_data or '{}'); a = b.get('acao'); self.chamadas.append((a, b))
        ok = lambda c: route.fulfill(status=200, headers=H, body=json.dumps(c))
        def novo(papel, texto, acoes=None, fontes=None):
            return {'id': str(uuid.uuid4()), 'papel': papel, 'texto': texto, 'acoes': acoes, 'fontes': fontes, 'criado_em': '2026-12-07T16:%02d:00Z' % (len(self.msgs) + 1)}
        if a == 'inicio': return ok({'msgs': self.msgs, 'nome': 'Ana'})
        if a == 'limpar': self.msgs = []; return ok({'ok': True})
        if a == 'evento': m = novo('sistema', b['texto']); self.msgs.append(m); return ok({'msg': m})
        if a == 'falar':
            eu = novo('eu', b.get('texto') or '(áudio)'); self.msgs.append(eu)
            plano = {'titulo': 'Pós-caneta e sem remédio, em teste', 'diagnostico': 'O emagrecimento caiu com as canetas [Dado da clínica].', 'fases': [
                {'nome': '0. Ponte com clientes da casa', 'objetivo': 'Primeiros casos', 'meta': 'Mensagens no WhatsApp', 'publico': 'Lista de clientes da casa', 'destino': 'WhatsApp',
                 'mensagem': 'Manter o resultado', 'metrica': 'Agendamentos', 'base': '[Pesquisa] STEP 1', 'na_agencia': 'faz',
                 'campanha': {'nome': 'Manutenção pós-caneta', 'pedido': 'Campanha para quem usou caneta manter o resultado.', 'objetivo': 'Captação de leads', 'canais': ['Instagram', 'WhatsApp'], 'divulgacao': 'Pago', 'fatos': 'Sem promessa de resultado.'}},
                {'nome': '1. Lembrança', 'objetivo': 'Ser lembrada', 'meta': 'Alcance', 'publico': 'Mulheres 35+', 'destino': 'Nenhum', 'mensagem': 'x', 'metrica': 'Alcance', 'base': '[Pesquisa] Ehrenberg-Bass', 'na_agencia': 'manual'}],
                'testes': ['Teste A/B pós-caneta x sem remédio'], 'cuidados': ['Não desqualificar o remédio']}
            self.fila.append(novo('evah', 'Minha recomendação: testar as duas mensagens em públicos separados.',
                                  [{'tipo': 'plano', 'dados': plano}, {'tipo': 'publico_clientes', 'dados': {'grupo': 'clientes', 'semelhante': True, 'motivo': 'Ponte e exclusão na captação'}}],
                                  [{'url': 'https://pubmed.gov/35441470/', 'titulo': 'STEP 1 trial extension'}]))
            return ok({'minha': eu, 'pendente': True})
        if a == 'novas':
            saida = self.fila[:]; self.msgs += saida; self.fila = []
            return ok({'msgs': saida})
        return route.fulfill(status=400, headers=H, body='{"erro":"Ação inválida"}')
