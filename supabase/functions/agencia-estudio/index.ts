// agencia-estudio: campanhas, criativos e imagens do Evah Agência (Fase 3).
// Exige o login do Agência (token do Supabase Auth). Tudo é filtrado pela unidade pedida,
// que só vale se a pessoa tiver acesso a ela (papel rede = todas). Banco por conexão direta;
// imagens no espaço privado "agencia-estudio", entregues por links temporários.
//
// Ações (POST {acao, unidade, ...}):
//   perfil          -> perfil da empresa da unidade (padrões da campanha nova)
//   listar          -> resumo das campanhas da unidade
//   abrir {id}      -> campanha completa no formato do app (fotos com link temporário)
//   existe {ids}    -> quais destas campanhas já estão no banco (para o envio das antigas)
//   subir_foto {campanha_id, base64, mime} -> grava a imagem e devolve o caminho
//   salvar {campanha, importacao?} -> grava tudo (versão de controle; até 4 versões por criativo)
//   registrar_uso {...} -> uma linha em uso_ia (chamado pelas APIs de IA)
//   aprendizado     -> regras que a unidade aprendeu com o auditor (entram em toda criação, ajuste e revisão)
//   aprendizado_salvar {regras, origem, detalhe?} -> grava a lista nova de regras (guarda o histórico)
//   equipe_itens / equipe_liberar {criativo_id, tipo, texto_lead, texto_casa, png_base64} / equipe_retirar {id} / equipe_status
//                   -> Biblioteca da equipe: peças liberadas para cada pessoa usar no próprio WhatsApp (app Evah Atendimento)
//   status_numeros / status_postar {criativo_id, png_base64, legenda, canais} / status_historico {campanha_id?}
//                   -> posta a arte no status dos celulares da unidade (Stevo), só admin/rede
//   marca / marca_salvar {logo_png?, rodape?} -> logotipo e texto legal da unidade (opcionais; salvar só admin/rede)
//   biblioteca      -> todos os conteúdos (criativos) das campanhas não arquivadas da unidade, com link da foto (Biblioteca)
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import postgres from "npm:postgres@3.4.4";

const SISTEMA = "agencia", BUCKET = "agencia-estudio", MAX_VERSOES = 4;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
class Falha extends Error { constructor(public status: number, msg: string) { super(msg); } }

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 5, max_lifetime: 60, connect_timeout: 10 });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const arquivos = () => admin.storage.from(BUCKET);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const caminhoValido = (p: unknown, unidade: string) =>
  typeof p === "string" && new RegExp(`^${unidade}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.(webp|png|jpg)$`).test(p);
const J = (t: any, v: unknown) => (v == null ? null : t.json(v));
const txt = (v: unknown, max = 20000) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, max);
const STATUS: Record<string, string> = { "Rascunho": "rascunho", "Em revisão": "em_revisao", "Estratégia aprovada": "estrategia_aprovada",
  "Em produção": "em_producao", "Concluída": "concluida", "Arquivada": "arquivada" };
const STATUS_TELA = Object.fromEntries(Object.entries(STATUS).map(([a, b]) => [b, a]));
const ESTADO: Record<string, string> = { done: "pronto", failed: "falhou", running: "gerando", working: "gerando" };

// Campos do criativo no app que têm coluna própria; o resto vai para "extras".
const CRIATIVO_COLUNAS = new Set(["id", "channel", "format", "headline", "subheadline", "cta", "copy", "visual", "notes", "layout", "photo",
  "conceptId", "conceptNumber", "multiMaster", "approved", "audit", "refinementReport", "error", "history", "_foto", "_fotoSrc"]);
const CAMPANHA_COLUNAS = new Set(["id", "brief", "plan", "research", "reference", "clarified", "approved", "counts", "multi", "multiJobs",
  "queue", "media", "archived", "updated", "items", "versao", "_referencia", "_referenciaSrc", "_status", "unidade"]);
const resto = (o: any, conhecidos: Set<string>) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => !conhecidos.has(k)));

async function links(caminhos: string[]) {
  const unicos = [...new Set(caminhos.filter(Boolean))];
  if (!unicos.length) return {} as Record<string, string>;
  const { data, error } = await arquivos().createSignedUrls(unicos, 3600);
  if (error) throw new Falha(500, "Não foi possível abrir as imagens.");
  return Object.fromEntries((data ?? []).filter((d: any) => d.signedUrl).map((d: any) => [d.path, d.signedUrl]));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply(405, { erro: "Método não permitido" });
  const auth = req.headers.get("Authorization") || "";
  if (!/^Bearer [^\s]+$/.test(auth)) return reply(401, { erro: "Entre novamente." });
  try {
    const { data: u, error: ue } = await admin.auth.getUser(auth.slice(7));
    if (ue || !u.user) throw new Falha(401, "Entre novamente.");
    const [eu] = await sql`select * from contas.pessoas where user_id = ${u.user.id}`;
    if (!eu || !eu.ativo) throw new Falha(403, "Sua conta não está ativa.");
    if (eu.trocar_senha) throw new Falha(403, "Crie sua senha antes de continuar.");
    const b = await req.json().catch(() => ({}));
    const unidade = typeof b?.unidade === "string" ? b.unidade : "";
    const [ok] = await sql`
      select 1 from contas.acessos a left join contas.unidades un on un.slug = ${unidade}
      where a.user_id = ${eu.user_id} and a.sistema = ${SISTEMA} and a.ativo and un.ativo
        and (a.papel = 'rede' or a.unidade = ${unidade}) limit 1`;
    if (!unidade || !ok) throw new Falha(403, "Sem acesso a esta unidade.");
    const acao = b?.acao;

    if (acao === "perfil") {
      const [p] = await sql`select empresa, identidade_visual, objetivo, divulgacao from agencia_estudio.perfil_empresa where unidade = ${unidade}`;
      const [un] = await sql`select nome from contas.unidades where slug = ${unidade}`;
      return reply(200, p ?? { empresa: un?.nome ?? "", identidade_visual: "", objetivo: "Recomendar", divulgacao: "Orgânico e pago" });
    }

    if (acao === "listar") {
      const rows = await sql`
        select c.id, c.nome, c.status, c.arquivada, c.empresa, c.pedido, c.estrategia_aprovada, c.versao,
               (extract(epoch from c.atualizado_em) * 1000)::bigint as atualizado,
               coalesce(array_agg(cr.aprovado order by cr.ordem) filter (where cr.id is not null), '{}') as aprovados
        from agencia_estudio.campanhas c left join agencia_estudio.criativos cr on cr.campanha_id = c.id
        where c.unidade = ${unidade} group by c.id order by c.atualizado_em desc limit 500`;
      return reply(200, { campanhas: rows.map((r) => ({
        id: r.id, plan: r.nome ? { name: r.nome } : null, brief: { brand: r.empresa, request: r.pedido },
        items: (r.aprovados as boolean[]).map((a) => ({ approved: a })), approved: r.estrategia_aprovada,
        archived: r.arquivada, updated: Number(r.atualizado), versao: r.versao, _status: STATUS_TELA[r.status] ?? "Rascunho", _leve: true,
      })) });
    }

    // Biblioteca de conteúdos (06/12/2026): tudo o que já foi produzido, para baixar a arte e copiar a legenda.
    if (acao === "biblioteca") {
      const rows = await sql`
        select cr.id, cr.campanha_id, coalesce(c.nome, left(c.pedido, 80), 'Campanha sem nome') as campanha, cr.canal, cr.formato,
               cr.titulo, cr.subtitulo, cr.cta, cr.copy, cr.layout, cr.foto, cr.aprovado, cr.conceito_numero,
               coalesce(nullif(cr.extras->>'brand', ''), c.empresa, '') as marca,
               (extract(epoch from cr.atualizado_em) * 1000)::bigint as atualizado
        from agencia_estudio.criativos cr join agencia_estudio.campanhas c on c.id = cr.campanha_id
        where cr.unidade = ${unidade} and not c.arquivada and (coalesce(cr.copy, '') <> '' or cr.foto is not null)
        order by cr.atualizado_em desc limit 400`;
      const mapa = await links(rows.map((r) => r.foto));
      return reply(200, { itens: rows.map((r) => ({
        id: r.id, campanha_id: r.campanha_id, campanha: r.campanha, channel: r.canal, format: r.formato,
        headline: r.titulo, subheadline: r.subtitulo, cta: r.cta, copy: r.copy, layout: r.layout,
        photo: r.foto ? mapa[r.foto] ?? null : null, brand: r.marca, approved: r.aprovado, conceptNumber: r.conceito_numero ?? undefined,
        updated: Number(r.atualizado),
      })) });
    }

    // Biblioteca da equipe (07/12/2026): a gestão libera a peça aprovada (arte pronta em PNG + mensagem para lead novo e para
    // clientes da casa) e cada pessoa usa no próprio WhatsApp pelo app Evah Atendimento. Nada é postado sozinho.
    if (acao === "equipe_itens") {
      const rows = await sql`
        select e.*, (select count(distinct u.usuario_id)::int from agencia_estudio.equipe_uso u where u.conteudo_id = e.id) as usado_por
        from agencia_estudio.equipe_conteudos e where e.unidade = ${unidade} and e.ativo order by e.liberado_em desc limit 200`;
      const mapa = await links(rows.map((r) => r.imagem_path));
      return reply(200, { itens: rows.map((r) => ({ id: r.id, criativo_id: r.criativo_id, campanha_id: r.campanha_id, campanha: r.campanha,
        tipo: r.tipo, canal: r.canal, titulo: r.titulo, imagem: r.imagem_path ? mapa[r.imagem_path] ?? null : null,
        texto_lead: r.texto_lead, texto_casa: r.texto_casa, usado_por: r.usado_por, liberado_em: r.liberado_em })) });
    }
    if (acao === "equipe_liberar") {
      if (typeof b.criativo_id !== "string" || !UUID.test(b.criativo_id)) throw new Falha(400, "Peça inválida");
      const tipo = ["status", "clientes", "resposta"].includes(b.tipo) ? b.tipo : null;
      if (!tipo) throw new Falha(400, "Escolha para que a equipe vai usar");
      const [cr] = await sql`select cr.id, cr.campanha_id, cr.canal, cr.titulo, cr.aprovado, coalesce(c.nome, left(c.pedido, 80)) as campanha
        from agencia_estudio.criativos cr join agencia_estudio.campanhas c on c.id = cr.campanha_id where cr.id = ${b.criativo_id} and cr.unidade = ${unidade}`;
      if (!cr) throw new Falha(404, "Peça não encontrada nesta unidade.");
      if (!cr.aprovado) throw new Falha(400, "Aprove a peça antes de liberar para a equipe.");
      const lead = txt(b.texto_lead, 3000).trim(), casa = txt(b.texto_casa, 3000).trim();
      if (!lead && !casa) throw new Falha(400, "Escreva a mensagem que vai junto");
      let caminho: string | null = null;
      if (typeof b.png_base64 === "string" && b.png_base64) {
        if (b.png_base64.length > 11_000_000) throw new Falha(400, "Imagem grande demais.");
        const bytes = Uint8Array.from(atob(b.png_base64), (c) => c.charCodeAt(0));
        caminho = `${unidade}/equipe/${crypto.randomUUID()}.png`;
        const { error } = await arquivos().upload(caminho, bytes, { contentType: "image/png", upsert: false });
        if (error) throw new Falha(500, "Não foi possível guardar a arte.");
      }
      const [r] = await sql`insert into agencia_estudio.equipe_conteudos (unidade, criativo_id, campanha_id, campanha, tipo, canal, titulo, imagem_path, texto_lead, texto_casa, liberado_por)
        values (${unidade}, ${cr.id}, ${cr.campanha_id}, ${cr.campanha}, ${tipo}, ${cr.canal}, ${txt(b.titulo, 200) || cr.titulo}, ${caminho}, ${lead || null}, ${casa || null}, ${eu.user_id})
        on conflict (unidade, criativo_id) do update set tipo = excluded.tipo, titulo = excluded.titulo,
          imagem_path = coalesce(excluded.imagem_path, agencia_estudio.equipe_conteudos.imagem_path),
          texto_lead = excluded.texto_lead, texto_casa = excluded.texto_casa, ativo = true, atualizado_em = now(), liberado_por = excluded.liberado_por
        returning id`;
      return reply(200, { id: r.id });
    }
    if (acao === "equipe_retirar") {
      if (typeof b.id !== "string" || !UUID.test(b.id)) throw new Falha(400, "Conteúdo inválido");
      await sql`update agencia_estudio.equipe_conteudos set ativo = false, atualizado_em = now() where id = ${b.id} and unidade = ${unidade}`;
      return reply(200, { ok: true });
    }
    if (acao === "equipe_status") {
      // Quem da equipe (app Evah Atendimento da unidade) já postou um conteúdo de status hoje.
      if (!/^[a-z_]{3,30}$/.test(unidade)) throw new Falha(400, "Unidade inválida");
      const [tem] = await sql`select to_regclass(${unidade + ".atd_usuarios"}) is not null as t`;
      if (!tem.t) return reply(200, { ativo: false });
      const equipe = await sql.unsafe(`select id, nome from ${unidade}.atd_usuarios where ativo order by nome`);
      const hoje = await sql`select distinct u.usuario_id from agencia_estudio.equipe_uso u join agencia_estudio.equipe_conteudos e on e.id = u.conteudo_id
        where u.unidade = ${unidade} and e.tipo = 'status' and u.acao in ('postei', 'enviou')
          and (u.em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date`;
      const feitos = new Set(hoje.map((r) => String(r.usuario_id)));
      const [sug] = await sql`select titulo from agencia_estudio.equipe_conteudos where unidade = ${unidade} and ativo and tipo = 'status' order by liberado_em desc limit 1`;
      return reply(200, { ativo: true, total: equipe.length, postaram: equipe.filter((p: any) => feitos.has(String(p.id))).map((p: any) => p.nome),
        faltam: equipe.filter((p: any) => !feitos.has(String(p.id))).map((p: any) => p.nome), sugerido: sug?.titulo ?? null });
    }

    // Status dos celulares (07/12/2026): a gestão posta a arte vertical no status dos números da unidade ligados pela Stevo,
    // escolhendo os números. Sem Meta. Sempre com o toque de uma pessoa. O número oficial (API da Meta) não posta status.
    if (acao === "status_numeros" || acao === "status_postar" || acao === "status_historico") {
      if (!/^[a-z_]{3,30}$/.test(unidade)) throw new Falha(400, "Unidade inválida");
      const [pp] = await sql`select 1 from contas.acessos where user_id = ${eu.user_id} and sistema = ${SISTEMA} and ativo
        and (papel = 'rede' or (unidade = ${unidade} and papel = 'admin')) limit 1`;
      if (!pp) throw new Falha(403, "Só a administradora da unidade posta no status.");
      const [tem] = await sql`select to_regclass(${unidade + ".atd_canais"}) is not null as t`;
      const nums: any[] = tem.t ? await sql.unsafe(`select slug, nome, numero, padrao, base_url, api_key_secret from ${unidade}.atd_canais
        where ativo and provedor = 'stevo' order by padrao desc, slug`) : [];
      if (acao === "status_numeros")
        return reply(200, { numeros: nums.map((n) => ({ slug: n.slug, nome: n.nome, final: String(n.numero ?? "").slice(-4), padrao: n.padrao })) });
      if (acao === "status_historico") {
        const rows = await sql`select p.id, p.criativo_id, p.campanha_id, coalesce(cr.titulo, e.titulo) as titulo, right(p.numero, 4) as final,
            p.situacao, p.legenda, p.pedido_por_nome, p.criado_em, p.postado_em
          from agencia_estudio.status_posts p left join agencia_estudio.criativos cr on cr.id = p.criativo_id
          left join agencia_estudio.equipe_conteudos e on e.id = p.conteudo_id
          where p.unidade = ${unidade} ${UUID.test(String(b.campanha_id ?? "")) ? sql`and p.campanha_id = ${b.campanha_id}` : sql``}
          order by p.criado_em desc limit 60`;
        return reply(200, { itens: rows });
      }
      // status_postar {criativo_id, png_base64, legenda, canais:[slug]}
      if (typeof b.criativo_id !== "string" || !UUID.test(b.criativo_id)) throw new Falha(400, "Peça inválida");
      const canais: string[] = Array.isArray(b.canais) ? [...new Set(b.canais.map(String))] as string[] : [];
      if (!canais.length || canais.length > 5) throw new Falha(400, "Escolha pelo menos um celular.");
      const [cr] = await sql`select id, campanha_id, aprovado from agencia_estudio.criativos where id = ${b.criativo_id} and unidade = ${unidade}`;
      if (!cr) throw new Falha(404, "Peça não encontrada nesta unidade.");
      if (!cr.aprovado) throw new Falha(400, "Aprove a peça antes de postar.");
      if (typeof b.png_base64 !== "string" || !b.png_base64 || b.png_base64.length > 11_000_000) throw new Falha(400, "Arte inválida.");
      const bytes = Uint8Array.from(atob(b.png_base64), (c) => c.charCodeAt(0));
      const caminho = `${unidade}/status/${crypto.randomUUID()}.png`;
      const { error: ee } = await arquivos().upload(caminho, bytes, { contentType: "image/png", upsert: false });
      if (ee) throw new Falha(500, "Não foi possível guardar a arte.");
      const { data: assinada } = await arquivos().createSignedUrl(caminho, 3600);
      if (!assinada?.signedUrl) throw new Falha(500, "Não foi possível abrir a arte.");
      const legenda = txt(b.legenda, 700).trim();
      const nomeEu = eu.nome ?? eu.email ?? "Agência";
      const resultado: any[] = [];
      for (const slug of canais) {
        const n = nums.find((x) => x.slug === slug);
        if (!n) { resultado.push({ canal: slug, ok: false, erro: "Esse número não posta status" }); continue; }
        const [p] = await sql`insert into agencia_estudio.status_posts (criativo_id, campanha_id, imagem_path, unidade, canal_slug, numero, legenda, situacao, pedido_por, pedido_por_nome)
          values (${cr.id}, ${cr.campanha_id}, ${caminho}, ${unidade}, ${slug}, ${n.numero}, ${legenda}, 'enviando', ${eu.user_id}, ${nomeEu}) returning id`;
        const chave = Deno.env.get(n.api_key_secret);
        let ok = false, resp: any = null;
        if (!chave) resp = { erro: "chave do número não configurada" };
        else {
          try {
            const r = await fetch(`${String(n.base_url).replace(/\/$/, "")}/send/status`, { method: "POST",
              headers: { apikey: chave, "Content-Type": "application/json" },
              body: JSON.stringify({ type: "image", url: assinada.signedUrl, caption: legenda }), signal: AbortSignal.timeout(45000) });
            const t = await r.text();
            let j: any; try { j = JSON.parse(t); } catch { j = { texto: t.slice(0, 500) }; }
            resp = { http: r.status, message: j?.message ?? null, id: j?.data?.Info?.ID ?? null, erro: r.ok ? null : (j?.error || j?.message || j?.texto || null) };
            ok = r.ok;
          } catch (err) { resp = { erro: String(err).slice(0, 300) }; }
        }
        await sql`update agencia_estudio.status_posts set situacao = ${ok ? "postado" : "falhou"}, resposta = ${sql.json(resp)},
          postado_em = ${ok ? new Date() : null} where id = ${p.id}`;
        resultado.push({ canal: slug, final: String(n.numero).slice(-4), ok, erro: ok ? null : String(resp?.erro || `HTTP ${resp?.http ?? "?"}`).slice(0, 200) });
      }
      return reply(200, { ok: resultado.every((r) => r.ok), resultado });
    }

    // Marca da unidade (07/12/2026), opcional: logotipo (PNG) e texto legal (ex.: responsável técnico e registro).
    // Fica no espaço de arquivos ({unidade}/marca/), sem tabela nova. Sem logotipo, a arte usa o nome da marca em texto.
    if (acao === "marca") {
      const { data: j } = await arquivos().download(`${unidade}/marca/marca.json`);
      const m = j ? JSON.parse(await j.text()) : {};
      const { data: l } = await arquivos().createSignedUrl(`${unidade}/marca/logo.png`, 3600);
      const tem = m.logo ? l?.signedUrl ?? null : null;
      return reply(200, { logo: tem, rodape: m.rodape ?? "" });
    }
    if (acao === "marca_salvar") {
      const [pp] = await sql`select 1 from contas.acessos where user_id = ${eu.user_id} and sistema = ${SISTEMA} and ativo
        and (papel = 'rede' or (unidade = ${unidade} and papel = 'admin')) limit 1`;
      if (!pp) throw new Falha(403, "Só a administradora da unidade muda a marca.");
      const { data: j } = await arquivos().download(`${unidade}/marca/marca.json`);
      const m: any = j ? JSON.parse(await j.text()) : {};
      if (typeof b.rodape === "string") m.rodape = txt(b.rodape, 160).trim();
      if (b.logo_png === null) m.logo = false;
      if (typeof b.logo_png === "string" && b.logo_png) {
        if (b.logo_png.length > 3_000_000) throw new Falha(400, "Logotipo grande demais.");
        const bytes = Uint8Array.from(atob(b.logo_png), (c) => c.charCodeAt(0));
        const { error } = await arquivos().upload(`${unidade}/marca/logo.png`, bytes, { contentType: "image/png", upsert: true });
        if (error) throw new Falha(500, "Não foi possível guardar o logotipo.");
        m.logo = true;
      }
      m.atualizado_em = new Date().toISOString();
      const { error } = await arquivos().upload(`${unidade}/marca/marca.json`, new TextEncoder().encode(JSON.stringify(m)), { contentType: "application/json", upsert: true });
      if (error) throw new Falha(500, "Não foi possível guardar a marca.");
      return reply(200, { ok: true, rodape: m.rodape ?? "", logo: !!m.logo });
    }

    // Aprendizado do auditor (07/12/2026): o que a revisão apontou vira regra para as próximas peças da unidade.
    if (acao === "aprendizado") {
      const [r] = await sql`select regras, atualizado_em from agencia_estudio.aprendizado where unidade = ${unidade}`;
      return reply(200, { regras: r?.regras ?? [], atualizado: r ? new Date(r.atualizado_em).getTime() : null });
    }
    if (acao === "aprendizado_salvar") {
      const regras = (Array.isArray(b.regras) ? b.regras : []).map((x: unknown) => txt(x, 240).trim()).filter(Boolean);
      const unicas = [...new Set(regras)].slice(0, 20);
      const origem = b.origem === "manual" ? "manual" : "auditor";
      await sql.begin(async (t) => {
        const [antes] = await t`select regras from agencia_estudio.aprendizado where unidade = ${unidade} for update`;
        await t`insert into agencia_estudio.aprendizado (unidade, regras, atualizado_em, atualizado_por)
          values (${unidade}, ${t.json(unicas)}, now(), ${eu.user_id})
          on conflict (unidade) do update set regras = excluded.regras, atualizado_em = now(), atualizado_por = excluded.atualizado_por`;
        await t`insert into agencia_estudio.aprendizado_historico (unidade, regras_antes, regras_depois, origem, detalhe, criado_por)
          values (${unidade}, ${J(t, antes?.regras ?? null)}, ${t.json(unicas)}, ${origem}, ${J(t, b.detalhe ?? null)}, ${eu.user_id})`;
      });
      return reply(200, { regras: unicas });
    }

    if (acao === "existe") {
      const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 1000);
      const rows = ids.length ? await sql`select id from agencia_estudio.campanhas where id in ${sql(ids)}` : [];
      return reply(200, { existentes: rows.map((r) => r.id) });
    }

    if (acao === "abrir") {
      if (typeof b.id !== "string" || !UUID.test(b.id)) throw new Falha(400, "Campanha inválida");
      const [c] = await sql`select * from agencia_estudio.campanhas where id = ${b.id} and unidade = ${unidade}`;
      if (!c) throw new Falha(404, "Campanha não encontrada nesta unidade.");
      const cr = await sql`select * from agencia_estudio.criativos where campanha_id = ${c.id} order by ordem`;
      const ve = cr.length ? await sql`select * from agencia_estudio.criativos_versoes where criativo_id in ${sql(cr.map((x) => x.id))} order by criativo_id, versao` : [];
      const pr = await sql`select * from agencia_estudio.producao where campanha_id = ${c.id} order by tipo, ordem`;
      const mapa = await links([c.referencia_foto, ...cr.map((x) => x.foto), ...ve.map((x) => x.foto)]);
      const foto = (p: string | null) => (p ? { photo: mapa[p] ?? null, _foto: p, _fotoSrc: mapa[p] ?? null } : {});
      const items = cr.map((x) => ({
        ...x.extras, id: x.id, channel: x.canal, format: x.formato, headline: x.titulo, subheadline: x.subtitulo, cta: x.cta,
        copy: x.copy, visual: x.visual, notes: x.observacoes, layout: x.layout, conceptId: x.conceito_id ?? undefined,
        conceptNumber: x.conceito_numero ?? undefined, multiMaster: x.mestre_multiformato || undefined, approved: x.aprovado,
        audit: x.revisao, refinementReport: x.refinamento ?? undefined, error: x.erro, ...foto(x.foto),
        history: ve.filter((v) => v.criativo_id === x.id).map((v) => ({ ...v.dados, ...foto(v.foto) })),
      }));
      const campanha = {
        ...c.extras, id: c.id, versao: c.versao, archived: c.arquivada, updated: new Date(c.atualizado_em).getTime(),
        brief: { request: c.pedido, brand: c.empresa, goal: c.objetivo, traffic: c.divulgacao, dna: c.identidade_visual, facts: c.fatos, channels: c.canais },
        plan: c.plano, research: c.pesquisa ?? undefined, clarified: c.perguntas_respondidas, approved: c.estrategia_aprovada,
        counts: c.quantidades ?? {}, multi: c.multiformato ?? undefined, media: c.midia ?? undefined,
        queue: pr.filter((p) => p.tipo === "criativo").map((p) => p.alvos),
        multiJobs: pr.filter((p) => p.tipo === "conceito").map((p) => p.alvos),
        ...(c.referencia_foto ? { reference: mapa[c.referencia_foto] ?? null, _referencia: c.referencia_foto, _referenciaSrc: mapa[c.referencia_foto] ?? null } : {}),
        items,
      };
      if (!campanha.multiJobs.length) delete (campanha as any).multiJobs;
      return reply(200, { campanha });
    }

    if (acao === "subir_foto") {
      const id = b.campanha_id;
      if (typeof id !== "string" || !UUID.test(id)) throw new Falha(400, "Campanha inválida");
      const [outra] = await sql`select unidade from agencia_estudio.campanhas where id = ${id}`;
      if (outra && outra.unidade !== unidade) throw new Falha(403, "Campanha de outra unidade.");
      const mime = ({ "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg" } as Record<string, string>)[b.mime];
      if (!mime || typeof b.base64 !== "string" || b.base64.length > 11_000_000) throw new Falha(400, "Imagem inválida ou grande demais.");
      const bytes = Uint8Array.from(atob(b.base64), (c) => c.charCodeAt(0));
      const caminho = `${unidade}/${id}/${crypto.randomUUID()}.${mime}`;
      const { error } = await arquivos().upload(caminho, bytes, { contentType: b.mime, upsert: false });
      if (error) throw new Falha(500, "Não foi possível guardar a imagem.");
      return reply(200, { caminho });
    }

    if (acao === "salvar") {
      const c = b.campanha;
      if (!c || typeof c !== "object" || typeof c.id !== "string" || !UUID.test(c.id) || !c.brief) throw new Falha(400, "Campanha inválida");
      if (JSON.stringify(c).length > 4_000_000) throw new Falha(400, "Campanha grande demais. Envie as imagens antes.");
      const items: any[] = Array.isArray(c.items) ? c.items.filter((x: any) => x && typeof x.id === "string" && UUID.test(x.id)) : [];
      // Caminhos de imagem: só desta unidade. De outra campanha (ex.: campanha duplicada) são copiados para esta.
      const remap: Record<string, string> = {};
      const garantir = async (p: unknown) => {
        if (p == null || p === "") return null;
        if (!caminhoValido(p, unidade)) throw new Falha(400, "Imagem de outra unidade ou inválida.");
        const s = p as string;
        if (s.split("/")[1] === c.id) return s;
        if (!remap[s]) {
          const novo = `${unidade}/${c.id}/${crypto.randomUUID()}.${s.split(".").pop()}`;
          const { error } = await arquivos().copy(s, novo);
          if (error) throw new Falha(500, "Não foi possível copiar uma imagem.");
          remap[s] = novo;
        }
        return remap[s];
      };
      const refFoto = await garantir(c._referencia);
      const criativos = [];
      for (const [i, x] of items.entries()) {
        const versoes = [];
        for (const h of (Array.isArray(x.history) ? x.history : []).slice(-MAX_VERSOES)) {
          const { history: _h, photo: _p, _foto, _fotoSrc, ...dados } = h ?? {};
          versoes.push({ dados, foto: await garantir(_foto) });
        }
        criativos.push({ x, ordem: i, foto: await garantir(x._foto), versoes });
      }
      const status = STATUS[c._status] ?? (c.archived ? "arquivada" : c.plan ? "em_revisao" : "rascunho");
      const nome = txt(c.plan?.name || c.brief.request || "", 200).split("\n")[0] || null;
      const antigos: string[] = [];
      const resultado = await sql.begin(async (t) => {
        const [atual] = await t`select unidade, versao from agencia_estudio.campanhas where id = ${c.id} for update`;
        if (atual && atual.unidade !== unidade) throw new Falha(403, "Campanha de outra unidade.");
        if (atual && b.importacao) return { versao: atual.versao, ignorada: true };
        if (atual && c.versao != null && Number(c.versao) !== atual.versao)
          throw new Falha(409, "Esta campanha foi alterada em outro lugar. Recarregue a página para ver a versão mais nova.");
        if (atual) {
          const r = await t`select referencia_foto as f from agencia_estudio.campanhas where id = ${c.id}
            union all select foto from agencia_estudio.criativos where campanha_id = ${c.id}
            union all select v.foto from agencia_estudio.criativos_versoes v join agencia_estudio.criativos cr on cr.id = v.criativo_id where cr.campanha_id = ${c.id}`;
          antigos.push(...r.map((x) => x.f).filter(Boolean));
        }
        const valores = {
          id: c.id, unidade, nome, status, arquivada: !!c.archived,
          pedido: txt(c.brief.request), empresa: txt(c.brief.brand, 300), objetivo: txt(c.brief.goal, 200), divulgacao: txt(c.brief.traffic, 200),
          identidade_visual: txt(c.brief.dna), fatos: txt(c.brief.facts), canais: t.array((Array.isArray(c.brief.channels) ? c.brief.channels : []).map((x: unknown) => txt(x, 60)).slice(0, 20)),
          referencia_foto: refFoto, pesquisa: J(t, c.research), plano: J(t, c.plan), perguntas_respondidas: !!c.clarified,
          estrategia_aprovada: !!c.approved, quantidades: J(t, c.counts ?? {}), multiformato: J(t, c.multi), midia: J(t, c.media),
          extras: J(t, resto(c, CAMPANHA_COLUNAS)), versao: (atual?.versao ?? 0) + 1, atualizado_por: eu.user_id,
        };
        const [salva] = atual
          ? await t`update agencia_estudio.campanhas set ${t(valores, Object.keys(valores).filter((k) => k !== "id"))} where id = ${c.id} returning versao, atualizado_em`
          : await t`insert into agencia_estudio.campanhas ${t({ ...valores, criado_por: eu.user_id })} returning versao, atualizado_em`;

        await t`delete from agencia_estudio.campanha_canais where campanha_id = ${c.id}`;
        const canais = (Array.isArray(c.plan?.channels) ? c.plan.channels : []).filter((x: any) => x?.channel);
        const vistos = new Set<string>();
        for (const [i, k] of canais.entries()) {
          if (vistos.has(k.channel)) continue; vistos.add(k.channel);
          await t`insert into agencia_estudio.campanha_canais ${t({ campanha_id: c.id, ordem: i, canal: txt(k.channel, 60), abordagem: txt(k.approach),
            formatos: t.array((Array.isArray(k.formats) ? k.formats : []).map((f: unknown) => txt(f, 60))), kpi: txt(k.kpi, 500) })}`;
        }

        const ids = criativos.map((k) => k.x.id);
        if (ids.length) await t`delete from agencia_estudio.criativos where campanha_id = ${c.id} and id not in ${t(ids)}`;
        else await t`delete from agencia_estudio.criativos where campanha_id = ${c.id}`;
        for (const k of criativos) {
          const x = k.x;
          const [dono] = await t`select campanha_id from agencia_estudio.criativos where id = ${x.id}`;
          if (dono && dono.campanha_id !== c.id) throw new Falha(400, "Criativo de outra campanha.");
          const v = {
            id: x.id, campanha_id: c.id, unidade, ordem: k.ordem, canal: txt(x.channel, 60) || "—", formato: txt(x.format, 60) || "—",
            titulo: txt(x.headline ?? x.layout?.headline, 500), subtitulo: txt(x.subheadline ?? x.layout?.subheadline, 500), cta: txt(x.cta ?? x.layout?.cta, 200),
            copy: txt(x.copy), visual: txt(x.visual), observacoes: txt(x.notes), layout: J(t, x.layout), foto: k.foto,
            conceito_id: typeof x.conceptId === "string" && UUID.test(x.conceptId) ? x.conceptId : null,
            conceito_numero: Number.isInteger(x.conceptNumber) ? x.conceptNumber : null, mestre_multiformato: !!x.multiMaster,
            aprovado: !!x.approved, revisao: J(t, x.audit), refinamento: J(t, x.refinementReport), erro: x.error ? txt(x.error, 500) : null,
            extras: J(t, resto(x, CRIATIVO_COLUNAS)), atualizado_por: eu.user_id,
          };
          if (dono) await t`update agencia_estudio.criativos set ${t(v, Object.keys(v).filter((n) => n !== "id"))}, versao = versao + 1 where id = ${x.id}`;
          else await t`insert into agencia_estudio.criativos ${t({ ...v, criado_por: eu.user_id })}`;
          await t`delete from agencia_estudio.criativos_versoes where criativo_id = ${x.id}`;
          for (const [n, h] of k.versoes.entries())
            await t`insert into agencia_estudio.criativos_versoes ${t({ criativo_id: x.id, versao: n + 1, dados: t.json(h.dados), foto: h.foto, criado_por: eu.user_id })}`;
        }

        await t`delete from agencia_estudio.producao where campanha_id = ${c.id}`;
        const fila = [
          ...(Array.isArray(c.queue) ? c.queue : []).map((q: any, i: number) => ({ tipo: "criativo", ordem: i, q })),
          ...(Array.isArray(c.multiJobs) ? c.multiJobs : []).map((q: any, i: number) => ({ tipo: "conceito", ordem: i, q })),
        ];
        for (const f of fila) {
          const q = f.q ?? {};
          await t`insert into agencia_estudio.producao ${t({ campanha_id: c.id, tipo: f.tipo, ordem: f.ordem,
            canal: q.channel ? txt(q.channel, 60) : null, formato: q.format ? txt(q.format, 60) : null,
            conceito_numero: Number.isInteger(q.number) ? q.number : null, alvos: t.json(q), estado: ESTADO[q.state] ?? "aguardando",
            erro: q.error ? txt(q.error, 500) : null })}`;
        }
        return { versao: salva.versao, atualizado: new Date(salva.atualizado_em).getTime() };
      });
      // Imagens que deixaram de ser usadas (ex.: versão além da 4ª) saem do espaço de arquivos.
      const usados = new Set([refFoto, ...criativos.flatMap((k) => [k.foto, ...k.versoes.map((v) => v.foto)])].filter(Boolean));
      const sobras = [...new Set(antigos)].filter((p) => !usados.has(p));
      if (sobras.length && !(resultado as any).ignorada) await arquivos().remove(sobras).catch(() => {});
      return reply(200, { ...resultado, remap });
    }

    if (acao === "registrar_uso") {
      const camp = typeof b.campanha_id === "string" && UUID.test(b.campanha_id) ? b.campanha_id : null;
      const [daUnidade] = camp ? await sql`select 1 from agencia_estudio.campanhas where id = ${camp} and unidade = ${unidade}` : [];
      const int = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(Math.round(Number(v)), 2_000_000_000) : null);
      await sql`insert into agencia_estudio.uso_ia ${sql({ unidade, user_id: eu.user_id, campanha_id: daUnidade ? camp : null,
        acao: txt(b.acao_ia, 40) || "desconhecida", modelo: b.modelo ? txt(b.modelo, 80) : null, sucesso: !!b.sucesso,
        erro: b.erro ? txt(b.erro, 300) : null, duracao_ms: int(b.duracao_ms), tokens_entrada: int(b.tokens_entrada),
        tokens_saida: int(b.tokens_saida), imagens: int(b.imagens), custo_usd: null })}`;
      return reply(200, { ok: true });
    }

    throw new Falha(400, "Ação inválida");
  } catch (e) {
    if (e instanceof Falha) return reply(e.status, { erro: e.message });
    console.warn(JSON.stringify({ erro: String((e as Error)?.message ?? e).slice(0, 300) }));
    return reply(500, { erro: "Falha inesperada" });
  }
});
