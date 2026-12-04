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
        return falha(400, 'Ação inválida')
