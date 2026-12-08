// agencia-meta (07/12/2026, Ana): campanhas na Meta dentro da Evah Agência.
// Mesmo fluxo e mesmas travas da Evah Marketing (agencia.propostas, agencia.travas, agencia.acoes, agencia.checar_acao):
//   a Agência PROPÕE a campanha com as peças aprovadas → a administradora APROVA (cria PAUSADA na conta do piloto)
//   → ATIVA só se passar nas travas → pode PAUSAR sempre. Nada vai ao ar sem os dois cliques dela.
// Também mostra os números da Meta por campanha (gasto, impressões, cliques, conversas, custo por conversa), lidos das tabelas
// que o meta-sync já atualiza. Não lê o CRM (análise de venda fica na Evah Marketing).
// Quem pode: administradora da unidade ou gestão da rede no login do Agência (contas.acessos, sistema agencia).
// Token da Meta: cofre do Supabase (dash.get_meta_token), pela clínica ligada à conta em agencia_estudio.meta_contas.
// POST {acao, unidade, ...}:
//   situacao                     → travas, gasto de hoje e do mês, o que está ativo agora na conta do piloto
//   numeros {de, ate}            → números da Meta por campanha (todas as contas da clínica) + avisos simples
//   propostas                    → campanhas propostas pela Agência e pela Evah Marketing, com as imagens
//   proposta_nova {nome, objetivo?, orcamento_diario, genero, idade_min, idade_max, mensagem_inicial?, saudacao?, campanha_id?,
//                  anuncios:[{criativo_id?, titulo, texto, png_base64 (feed 4:5), png_base64_vertical? (stories/reels/status 9:16)}]}
// 07/12/2026 (análise da 1ª campanha): posicionamentos só Facebook, Instagram e status do WhatsApp; cada anúncio com a arte 4:5 no feed
//   e a 9:16 em stories/reels/status (personalização por posicionamento); mensagem pronta no WhatsApp. Se a Meta recusar uma dessas
//   opções, cai para a mais simples e registra o aviso em meta.avisos (a campanha nunca fica pela metade).
// REGRA (07/12/2026, Ana): todo anúncio leva uma mensagem pronta no WhatsApp que fala DAQUELE anúncio, para a Evah Atendimento
//   identificar de onde a pessoa veio. Sem mensagem, usa 'Oi! Vi o anúncio "<título>" e quero saber mais.'. Se a Meta recusar a
//   mensagem pronta, o anúncio NÃO é criado sem ela: a campanha é desfeita e o erro aparece na tela.
//   proposta_aprovar {id} / proposta_ativar {id} / proposta_pausar {id} / proposta_recusar {id, obs?}
// PÚBLICOS (07/12/2026, Ana: o estrategista precisa montar públicos, inclusive a lista de clientes da casa):
//   publicos                     → públicos personalizados da conta (lista, semelhantes, engajamento…) + os criados pela Evah
//   publico_previa {grupo}       → quantos contatos entrariam (clientes | ex_clientes | clientes_e_ex), já sem banidos e sem quem pediu para sair
//   publico_clientes {grupo, nome?, semelhante?, confirmo_privacidade:true} → cria o público de lista na Meta e envia os contatos
//       (telefone e e-mail embaralhados em SHA-256 aqui, a Meta nunca recebe o dado aberto); semelhante = cria também o público semelhante 1% Brasil.
//   proposta_nova aceita incluir:[audience_id] e excluir:[audience_id] (só públicos da conta da unidade).
// CONTAS (07/12/2026, Ana: "como tenho 2 contas de anúncio, o ideal é ele perguntar em qual colocar"):
//   a conta do piloto (agencia.travas.contas_permitidas, a mesma da Evah Marketing) + contas extras de agencia_estudio.meta_contas_travas,
//   cada uma com o próprio teto (Andromeda: R$ 100/dia). contas → lista; situacao/publicos aceitam {conta}; proposta_nova e publico_clientes EXIGEM {conta}
//   quando há mais de uma. A trava da conta do piloto continua sendo agencia.checar_acao; a das extras é a mesma regra, aqui, com o teto da conta.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import postgres from "npm:postgres@3.4.4";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 5, max_lifetime: 60, connect_timeout: 10 });
const SB_URL = Deno.env.get("SUPABASE_URL")!, SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const BUCKET = "agencia-estudio", GRAPH = "https://graph.facebook.com/v21.0", TZ = "America/Sao_Paulo";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
class Falha extends Error { constructor(public status: number, msg: string) { super(msg); } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const brl = (v: any) => "R$ " + Number(v ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MAX_ANUNCIOS = 3;

// Dados fixos da publicação por unidade (página, Instagram, WhatsApp oficial e região). Hoje só Indaiatuba publica.
const PUBLICACAO: Record<string, any> = {
  // 07/12/2026 (Ana): o padrão é SÓ a cidade de Indaiatuba (chave da Meta 255192, sem raio). "regiao" = raio em Indaiatuba, Itupeva e Elias Fausto/Monte Mor.
  indaiatuba: { pagina: "267949363068451", instagram: "17841467084440948", whats: "5519986091238",
    cidade: { cities: [{ key: "255192" }], location_types: ["home", "recent"] }, nome_cidade: "Indaiatuba",
    geo: { custom_locations: [
      { latitude: -23.048893, longitude: -47.349701, radius: 7, distance_unit: "kilometer" },
      { latitude: -23.099682, longitude: -47.217865, radius: 12, distance_unit: "kilometer" },
      { latitude: -23.152094, longitude: -47.05616, radius: 10, distance_unit: "kilometer" }], location_types: ["home", "recent"] } },
};

async function links(caminhos: string[]) {
  const unicos = [...new Set(caminhos.filter(Boolean))];
  if (!unicos.length) return {} as Record<string, string>;
  const { data } = await admin.storage.from(BUCKET).createSignedUrls(unicos, 3600);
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
    const b = await req.json().catch(() => ({}));
    const unidade = typeof b?.unidade === "string" && /^[a-z0-9_]{1,60}$/.test(b.unidade) ? b.unidade : "";
    const [ok] = await sql`select pe.user_id from contas.pessoas pe join contas.acessos a on a.user_id = pe.user_id
      join contas.unidades un on un.slug = ${unidade} and un.ativo
      where pe.user_id = ${u.user.id} and pe.ativo and not pe.trocar_senha and a.ativo and a.sistema = 'agencia'
        and ((a.papel = 'admin' and a.unidade = ${unidade}) or a.papel = 'rede') limit 1`;
    if (!unidade || !ok) throw new Falha(403, "Campanhas na Meta são só para a administradora da unidade.");
    const eu = u.user.id;
    const [mc] = await sql`select conta_id, evah_unidade from agencia_estudio.meta_contas where unidade = ${unidade} and ativo and origem = 'evah' order by principal desc, id limit 1`;
    if (!mc) throw new Falha(404, "Esta unidade ainda não tem conta de anúncios ligada.");
    const sc = String(mc.evah_unidade);
    if (!/^[a-z_]{3,30}$/.test(sc)) throw new Falha(500, "Configuração inválida.");
    const [tr] = await sql`select * from agencia.travas where unidade = ${sc}`;
    const extras = await sql`select conta, nome, teto_diario, teto_mensal, conta_inteira from agencia_estudio.meta_contas_travas where unidade = ${unidade} and ativo`;
    const piloto: string[] = (tr?.contas_permitidas ?? []).map(String);
    const contasTodas = () => [
      ...piloto.map((c) => ({ conta: c, nome: null as string | null, piloto: true, teto_diario: Number(tr.teto_diario), teto_mensal: Number(tr.teto_mensal), conta_inteira: true })),
      ...extras.filter((e: any) => !piloto.includes(String(e.conta))).map((e: any) => ({ conta: String(e.conta), nome: e.nome as string | null, piloto: false,
        teto_diario: Number(e.teto_diario), teto_mensal: Number(e.teto_mensal), conta_inteira: !!e.conta_inteira }))];
    const contaInfo = (c: unknown) => contasTodas().find((x) => x.conta === String(c ?? "").replace("act_", ""));

    async function tokenMeta() {
      const [c] = await sql`select dash.get_meta_token(c."locationID") as t from public.clinicas c where c.shcema = ${sc} limit 1`;
      if (!c?.t) throw new Falha(500, "A ligação com a Meta não está configurada.");
      return String(c.t);
    }
    async function graph(caminho: string, params: Record<string, string> = {}, metodo = "GET") {
      const token = await tokenMeta();
      const url = new URL(`${GRAPH}/${caminho}`);
      const init: RequestInit = { method: metodo, signal: AbortSignal.timeout(20000) };
      if (metodo === "GET") { for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v); url.searchParams.set("access_token", token); }
      else init.body = new URLSearchParams({ ...params, access_token: token });
      const r = await fetch(url, init);
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || j?.error) {
        const e = j?.error ?? {};
        if ((e.code === 200 || e.code === 10 || /permission|ads_management/i.test(String(e.message ?? ""))) && metodo !== "GET")
          throw new Falha(502, "A ligação com a Meta só tem permissão de leitura. É preciso um token com ads_management no cofre.");
        throw new Falha(502, `Meta: ${e.error_user_msg || e.message || r.status}`);
      }
      return j;
    }
    async function situacaoConta(conta: string) {
      const f = JSON.stringify([{ field: "effective_status", operator: "IN", value: ["ACTIVE"] }]);
      const soEvah = contaInfo(conta)?.conta_inteira === false; // teto só das campanhas [EVAH] nesta conta
      let camps = (await graph(`act_${conta}/campaigns`, { fields: "id,name,daily_budget", filtering: f, limit: "200" })).data ?? [];
      let conjs = (await graph(`act_${conta}/adsets`, { fields: "id,daily_budget,campaign{name}", filtering: f, limit: "200" })).data ?? [];
      if (soEvah) { camps = camps.filter((c: any) => String(c.name).startsWith("[EVAH]")); conjs = conjs.filter((c: any) => String(c.campaign?.name ?? "").startsWith("[EVAH]")); }
      const orc = camps.reduce((a: number, c: any) => a + Number(c.daily_budget || 0), 0) + conjs.reduce((a: number, c: any) => a + Number(c.daily_budget || 0), 0);
      return { campanhas: camps.map((c: any) => ({ id: c.id, nome: c.name, diario: c.daily_budget ? Number(c.daily_budget) / 100 : null })), orcamento_diario: orc / 100 };
    }
    const travas = () => { if (!tr) throw new Falha(500, "Travas não configuradas para esta unidade."); return tr; };
    const conta = () => travas().contas_permitidas[0] as string;
    const contaEscolhida = (v: unknown, obrigatoria: boolean) => {
      if (v == null || v === "") {
        if (obrigatoria && contasTodas().length > 1) throw new Falha(400, "Escolha em qual conta de anúncios");
        return conta();
      }
      const i = contaInfo(v);
      if (!i) throw new Falha(400, "Essa conta não está liberada para a Evah");
      return i.conta;
    };
    // Mesma regra de agencia.checar_acao; para a conta do piloto usa a própria função, para as extras aplica o teto da conta.
    async function checar(ct: string, tipo: string, orcAtivo: number, delta: number): Promise<any> {
      const i = contaInfo(ct);
      if (!i) return { ok: false, motivo: "Essa conta não está liberada para a Evah" };
      if (i.piloto) { const [c] = await sql`select agencia.checar_acao(${sc}, ${ct}, ${tipo}, ${orcAtivo}, ${delta}) as r`; return c.r; }
      if (tipo === "pausar") return { ok: true };
      if (travas().parado) return { ok: false, motivo: "Botão de parar tudo está ligado" };
      const [n] = await sql`select count(*)::int n from agencia.acoes where unidade = ${sc} and status = 'executada'
        and tipo in ('ativar','orcamento','criar_campanha') and (criado_em at time zone ${TZ})::date = (now() at time zone ${TZ})::date`;
      if (n.n >= travas().max_mudancas_dia) return { ok: false, motivo: `Limite de ${travas().max_mudancas_dia} mudanças por dia atingido` };
      const novo = (Number(orcAtivo) || 0) + Math.max(Number(delta) || 0, 0);
      if (novo > i.teto_diario) return { ok: false, motivo: `Passaria do teto diário desta conta: ${brl(novo)} por dia (teto ${brl(i.teto_diario)})` };
      const [g] = await sql.unsafe(`select coalesce(sum(spend), 0)::float m,
          ((date_trunc('month', (now() at time zone '${TZ}')) + interval '1 month')::date - (now() at time zone '${TZ}')::date)::int dias
        from ${sc}.meta_anuncios_diario where ad_account_id in ($1, $2) and dia >= date_trunc('month', (now() at time zone '${TZ}'))::date
        ${i.conta_inteira ? "" : `and ad_id in (select ad_id from ${sc}.meta_anuncios where campaign_name like '[EVAH]%')`}`, [ct, "act_" + ct]);
      const proj = g.m + novo * g.dias;
      if (proj > i.teto_mensal) return { ok: false, motivo: `Passaria do teto do mês desta conta: gasto ${brl(g.m)} + ${brl(novo)} por dia até o fim do mês = ${brl(proj)} (teto ${brl(i.teto_mensal)})` };
      return { ok: true, orcamento_novo: novo, projecao_mes: Math.round(proj * 100) / 100, mudancas_hoje: n.n };
    }
    async function listaContas() {
      const out = [];
      for (const c of contasTodas()) {
        let nome = c.nome;
        if (!nome) { try { nome = (await graph(`act_${c.conta}`, { fields: "name" })).name ?? null; } catch { /* segue sem nome */ } }
        out.push({ conta: c.conta, nome: nome || `Conta ${c.conta}`, piloto: c.piloto, teto_diario: c.teto_diario, teto_mensal: c.teto_mensal, conta_inteira: c.conta_inteira });
      }
      return out;
    }
    async function proposta(id: unknown) {
      if (typeof id !== "string" || !UUID.test(id)) throw new Falha(400, "Proposta inválida");
      const [p] = await sql`select * from agencia.propostas where id = ${id} and unidade = ${sc}`;
      if (!p) throw new Falha(404, "Proposta não encontrada");
      return p;
    }
    async function comImagens(p: any) {
      const m = await links((p.anuncios ?? []).flatMap((a: any) => [a.imagem_path, a.imagem_path_vertical]));
      return { ...p, anuncios: (p.anuncios ?? []).map((a: any) => ({ ...a, imagem_url: a.imagem_path ? m[a.imagem_path] ?? null : null,
        imagem_url_vertical: a.imagem_path_vertical ? m[a.imagem_path_vertical] ?? null : null })) };
    }
    const publico = (p: any) => {
      const genero = ["masculino", "feminino"].includes(String(p?.genero)) ? String(p.genero) : "todos";
      let mi = Math.round(Number(p?.idade_min) || 24), ma = Math.round(Number(p?.idade_max) || 65);
      mi = Math.min(Math.max(mi, 18), 65); ma = Math.min(Math.max(ma, mi), 65);
      const mensagem_inicial = String(p?.mensagem_inicial ?? "").trim().slice(0, 160) || null, saudacao = String(p?.saudacao ?? "").trim().slice(0, 300) || null;
      const local = p?.local === "regiao" ? "regiao" : "cidade";
      const ids = (x: any) => (Array.isArray(x) ? x : []).map(String).filter((v: string) => /^\d{6,25}$/.test(v)).slice(0, 10);
      return { genero, idade_min: mi, idade_max: ma, mensagem_inicial, saudacao, local, incluir: ids(p?.incluir), excluir: ids(p?.excluir) };
    };
    const acao = String(b?.acao ?? "");

    if (acao === "situacao") {
      const t = travas(), ct = contaEscolhida(b.conta, false), ci = contaInfo(ct)!;
      const [g] = await sql.unsafe(`select coalesce(sum(spend) filter (where dia = (now() at time zone '${TZ}')::date), 0)::float hoje,
          coalesce(sum(spend) filter (where dia >= date_trunc('month', (now() at time zone '${TZ}'))::date), 0)::float mes
        from ${sc}.meta_anuncios_diario where ad_account_id in ($1, $2)`, [ct, "act_" + ct]);
      let ao_vivo: any = null, erro_meta: string | null = null;
      try { ao_vivo = await situacaoConta(ct); } catch (e) { erro_meta = (e as Error).message; }
      return reply(200, { conta: ct, teto_diario: ci.teto_diario, teto_mensal: ci.teto_mensal, conta_inteira: ci.conta_inteira, max_mudancas_dia: t.max_mudancas_dia,
        parado: t.parado, gasto: g, ao_vivo, erro_meta, publica: !!PUBLICACAO[sc], contas: await listaContas() });
    }

    if (acao === "contas") return reply(200, { contas: await listaContas() });

    if (acao === "numeros") {
      const de = DATA.test(String(b.de ?? "")) ? String(b.de) : null, ate = DATA.test(String(b.ate ?? "")) ? String(b.ate) : null;
      if (!de || !ate || ate < de) throw new Falha(400, "Período inválido");
      const linhas = await sql.unsafe(`select coalesce(m.campaign_id, 'sem') campanha_id, coalesce(max(m.campaign_name), 'Campanha sem nome') campanha,
          max(d.ad_account_id) conta, sum(d.spend)::float gasto, sum(d.impressoes)::int impressoes,
          sum(d.cliques)::int cliques, sum(d.conversas)::int conversas, bool_or(m.situacao = 'ACTIVE') ativa
        from ${sc}.meta_anuncios_diario d left join ${sc}.meta_anuncios m on m.ad_id = d.ad_id
        where d.dia between $1::date and $2::date group by 1 having sum(d.spend) > 0 order by sum(d.spend) desc limit 60`, [de, ate]);
      const tot = linhas.reduce((a: any, l: any) => ({ gasto: a.gasto + l.gasto, conversas: a.conversas + l.conversas, cliques: a.cliques + l.cliques, impressoes: a.impressoes + l.impressoes }),
        { gasto: 0, conversas: 0, cliques: 0, impressoes: 0 });
      const media = tot.conversas ? tot.gasto / tot.conversas : null;
      const out = linhas.map((l: any) => {
        const cpc = l.conversas ? l.gasto / l.conversas : null, avisos: string[] = [];
        if (!l.conversas && l.gasto >= 30) avisos.push(`gastou ${brl(l.gasto)} sem nenhuma conversa`);
        else if (cpc && media && cpc > media * 1.6 && l.gasto >= 30) avisos.push(`custo por conversa ${brl(cpc)}, bem acima da média (${brl(media)})`);
        else if (cpc && media && cpc < media * 0.7 && l.conversas >= 5) avisos.push(`custo por conversa abaixo da média: candidata a receber mais verba`);
        if (l.impressoes > 2000 && l.cliques / l.impressoes < 0.004) avisos.push("poucos cliques para tanta gente vendo: vale trocar o criativo");
        return { ...l, conta: String(l.conta || "").replace("act_", ""), custo_conversa: cpc, ctr: l.impressoes ? l.cliques / l.impressoes : null, avisos };
      });
      const [sync] = await sql.unsafe(`select max(sincronizado_em) em from ${sc}.meta_anuncios_diario`);
      return reply(200, { de, ate, campanhas: out, total: { ...tot, custo_conversa: media }, atualizado_em: sync?.em ?? null });
    }

    if (acao === "propostas") {
      const ps = await sql`select * from agencia.propostas where unidade = ${sc} order by criado_em desc limit 30`;
      const out = []; for (const p of ps) out.push(await comImagens(p));
      return reply(200, { propostas: out, teto_diario: tr ? Number(tr.teto_diario) : null, parado: tr?.parado ?? null, publica: !!PUBLICACAO[sc] });
    }

    if (acao === "proposta_nova") {
      const t = travas();
      if (!PUBLICACAO[sc]) throw new Falha(400, "Publicação ainda não configurada para esta unidade.");
      const nome = String(b.nome ?? "").trim().slice(0, 120);
      if (!nome) throw new Falha(400, "Dê um nome para a campanha");
      const ct = contaEscolhida(b.conta, true), ci = contaInfo(ct)!;
      const orc = Math.round(Number(b.orcamento_diario) * 100) / 100;
      if (!(orc >= 6)) throw new Falha(400, "Verba mínima de R$ 6 por dia");
      if (orc > ci.teto_diario) throw new Falha(400, `A verba passa do teto diário desta conta (${brl(ci.teto_diario)})`);
      const lista = (Array.isArray(b.anuncios) ? b.anuncios : []).slice(0, MAX_ANUNCIOS);
      if (!lista.length) throw new Falha(400, "Escolha pelo menos uma peça aprovada");
      const anuncios: any[] = [];
      for (const [i, a] of lista.entries()) {
        const titulo = String(a?.titulo ?? "").trim().slice(0, 60), texto = String(a?.texto ?? "").trim().slice(0, 2000);
        if (!titulo || !texto) throw new Falha(400, `O anúncio ${i + 1} precisa de título e texto`);
        if (typeof a.png_base64 !== "string" || !a.png_base64 || a.png_base64.length > 11_000_000) throw new Falha(400, `Falta a arte do anúncio ${i + 1}`);
        const subir = async (b64: string) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const caminho = `${unidade}/meta/${crypto.randomUUID()}.png`;
          const { error } = await admin.storage.from(BUCKET).upload(caminho, bytes, { contentType: "image/png", upsert: false });
          if (error) throw new Falha(500, "Não foi possível guardar a arte.");
          return caminho;
        };
        const vert = typeof a.png_base64_vertical === "string" && a.png_base64_vertical && a.png_base64_vertical.length < 11_000_000 ? await subir(a.png_base64_vertical) : null;
        const mensagem = String(a?.mensagem_inicial ?? "").trim().slice(0, 160) || `Oi! Vi o anúncio "${titulo}" e quero saber mais.`;
        anuncios.push({ titulo, texto, mensagem_inicial: mensagem, imagem_path: await subir(a.png_base64), imagem_path_vertical: vert, image_hash: null, image_hash_vertical: null,
          criativo_id: typeof a.criativo_id === "string" && UUID.test(a.criativo_id) ? a.criativo_id : null });
      }
      const pub = publico(b);
      if (pub.incluir.length || pub.excluir.length) {
        const daConta = new Set(((await graph(`act_${ct}/customaudiences`, { fields: "id", limit: "500" })).data ?? []).map((a: any) => String(a.id)));
        const fora = [...pub.incluir, ...pub.excluir].filter((id: string) => !daConta.has(id));
        if (fora.length) throw new Falha(400, "Algum público escolhido não é desta conta de anúncios.");
      }
      const justificativa = typeof b.campanha_id === "string" && UUID.test(b.campanha_id) ? `Peças da campanha da Evah Agência ${b.campanha_id}` : null;
      const [p] = await sql`insert into agencia.propostas (unidade, conta, nome, objetivo, justificativa, orcamento_diario, publico, anuncios, criado_por, usuario_id)
        values (${sc}, ${ct}, ${nome}, ${b.objetivo ? String(b.objetivo).slice(0, 1000) : null}, ${justificativa}, ${orc}, ${sql.json(pub)}, ${sql.json(anuncios)}, 'agencia', ${eu}) returning *`;
      return reply(200, { proposta: await comImagens(p) });
    }

    if (acao === "proposta_recusar") {
      const p = await proposta(b.id);
      if (!["aguardando", "erro"].includes(p.status)) throw new Falha(400, "Só dá para recusar antes de criar na Meta");
      await sql`update agencia.propostas set status = 'recusada', obs = ${b.obs ? String(b.obs).slice(0, 1000) : null}, atualizado_em = now() where id = ${p.id}`;
      return reply(200, { proposta: await comImagens(await proposta(p.id)) });
    }

    if (acao === "proposta_aprovar") {
      const p = await proposta(b.id), t = travas(), pubCfg = PUBLICACAO[sc];
      if (!pubCfg) throw new Falha(400, "Publicação ainda não configurada para esta unidade.");
      if (!["aguardando", "erro"].includes(p.status)) throw new Falha(400, p.status === "recusada" ? "Essa proposta foi recusada" : "Essa campanha já foi criada");
      const pci = contaInfo(p.conta);
      if (!pci) throw new Falha(400, "Essa conta não está liberada para a Evah");
      if (t.parado) throw new Falha(400, "O parar tudo está ligado. Desligue na Evah Marketing (aba Segurança) para criar campanhas.");
      if (Number(p.orcamento_diario) > pci.teto_diario) throw new Falha(400, `A verba passa do teto diário desta conta (${brl(pci.teto_diario)})`);
      const chk = { r: await checar(p.conta, "criar_campanha", 0, 0) };
      if (!chk.r?.ok) throw new Falha(400, chk.r?.motivo ?? "Barrado pela trava");
      const sem = (p.anuncios ?? []).findIndex((a: any) => !a.imagem_path);
      if (sem >= 0) throw new Falha(400, `Falta a imagem do anúncio ${sem + 1}`);
      const [lk] = await sql`update agencia.propostas set status = 'publicando', aprovado_por = ${eu}, aprovado_em = now(), erro = null, atualizado_em = now()
        where id = ${p.id} and status in ('aguardando','erro') returning id`;
      if (!lk) throw new Falha(409, "Essa proposta já está sendo criada");
      const meta: any = { ads: [] }, anuncios = [...p.anuncios], pub = publico(p.publico);
      try {
        const camp = await graph(`act_${p.conta}/campaigns`, { name: `[EVAH] ${p.nome}`, objective: "OUTCOME_ENGAGEMENT", status: "PAUSED",
          special_ad_categories: "[]", daily_budget: String(Math.round(Number(p.orcamento_diario) * 100)), bid_strategy: "LOWEST_COST_WITHOUT_CAP" }, "POST");
        meta.campaign_id = camp.id;
        const targeting: any = { geo_locations: pub.local === "regiao" ? pubCfg.geo : pubCfg.cidade, age_min: pub.idade_min, age_max: pub.idade_max, targeting_automation: { advantage_audience: 0 } };
        if (pub.genero !== "todos") targeting.genders = [pub.genero === "masculino" ? 1 : 2];
        if (pub.incluir.length) targeting.custom_audiences = pub.incluir.map((id: string) => ({ id }));
        if (pub.excluir.length) targeting.excluded_custom_audiences = pub.excluir.map((id: string) => ({ id }));
        meta.avisos = [];
        const comPosicoes = (whats: boolean) => ({ ...targeting, publisher_platforms: whats ? ["facebook", "instagram", "whatsapp"] : ["facebook", "instagram"],
          facebook_positions: ["feed", "story", "facebook_reels"], instagram_positions: ["stream", "story", "explore", "reels"], ...(whats ? { whatsapp_positions: ["status"] } : {}) });
        const criarConjunto = (tg: any) => graph(`act_${p.conta}/adsets`, { name: `[EVAH] ${p.nome} · ${pub.genero} ${pub.idade_min}-${pub.idade_max} · ${pub.local === "regiao" ? "região" : pubCfg.nome_cidade}`, campaign_id: camp.id, status: "ACTIVE",
          billing_event: "IMPRESSIONS", optimization_goal: "CONVERSATIONS", destination_type: "WHATSAPP",
          promoted_object: JSON.stringify({ page_id: pubCfg.pagina, whatsapp_phone_number: pubCfg.whats }), targeting: JSON.stringify(tg) }, "POST");
        let conj: any;
        try { conj = await criarConjunto(comPosicoes(true)); meta.posicionamentos = "facebook, instagram e status do WhatsApp"; }
        catch (e1) {
          console.warn("conjunto com whatsapp", (e1 as Error).message); meta.recusas = [`conjunto com status do WhatsApp: ${(e1 as Error).message}`.slice(0, 300)];
          try { conj = await criarConjunto(comPosicoes(false)); meta.posicionamentos = "facebook e instagram"; meta.avisos.push("Status do WhatsApp não aceito pela Meta nesta conta: ficou só Facebook e Instagram"); }
          catch (e2) { console.warn("conjunto com posições", (e2 as Error).message); conj = await criarConjunto(targeting); meta.posicionamentos = "automáticos"; meta.avisos.push("A Meta não aceitou escolher os posicionamentos: ficaram os automáticos"); }
        }
        meta.adset_id = conj.id;
        const comWhats = meta.posicionamentos === "facebook, instagram e status do WhatsApp";
        meta.recusas = meta.recusas || [];
        const subirHash = async (caminho: string) => {
          const { data: arq, error } = await admin.storage.from(BUCKET).download(caminho);
          if (error || !arq) throw new Falha(400, "A imagem do anúncio sumiu: proponha de novo");
          const buf = new Uint8Array(await arq.arrayBuffer());
          let bin = ""; for (let k = 0; k < buf.length; k += 0x8000) bin += String.fromCharCode(...buf.subarray(k, k + 0x8000));
          const j = await graph(`act_${p.conta}/adimages`, { bytes: btoa(bin), name: caminho.split("/").pop()! }, "POST");
          const img: any = Object.values(j?.images ?? {})[0];
          if (!img?.hash) throw new Falha(502, "A Meta não devolveu a imagem");
          return String(img.hash);
        };
        const boasVindasDe = (msg: string) => ({ type: "VISUAL_EDITOR", version: 2, landing_screen_type: "welcome_message", media_type: "text",
          text_format: { customer_action_type: "autofill_message", message: { text: pub.saudacao || "Olá! Que bom que você chamou. Como posso ajudar?", autofill_message: { content: msg } } } });
        for (let i = 0; i < anuncios.length; i++) {
          const a = anuncios[i];
          const hash = a.image_hash || await subirHash(a.imagem_path);
          const hashV = a.imagem_path_vertical ? (a.image_hash_vertical || await subirHash(a.imagem_path_vertical)) : null;
          anuncios[i] = { ...a, image_hash: hash, image_hash_vertical: hashV };
          const nomeCri = `[EVAH] ${p.nome} · ${i + 1}`;
          const mensagemAd = String(a.mensagem_inicial || pub.mensagem_inicial || `Oi! Vi o anúncio "${a.titulo}" e quero saber mais.`).slice(0, 160);
          anuncios[i].mensagem_inicial = mensagemAd;
          const boasVindas = boasVindasDe(mensagemAd);
          const simples = (bv: boolean) => ({ name: nomeCri, object_story_spec: JSON.stringify({ page_id: pubCfg.pagina, instagram_user_id: pubCfg.instagram,
            link_data: { message: a.texto, name: a.titulo, image_hash: hash, link: "https://api.whatsapp.com/send", ...(bv && boasVindas ? { page_welcome_message: JSON.stringify(boasVindas) } : {}),
              call_to_action: { type: "WHATSAPP_MESSAGE", value: bv ? { app_destination: "WHATSAPP" } : { link: "https://api.whatsapp.com/send" } } } }) });
          const porPosicao = (bv: boolean) => ({ name: nomeCri, object_story_spec: JSON.stringify({ page_id: pubCfg.pagina, instagram_user_id: pubCfg.instagram }),
            asset_feed_spec: JSON.stringify({
              images: [{ hash, adlabels: [{ name: "feed" }] }, { hash: hashV, adlabels: [{ name: "vertical" }] }],
              bodies: [{ text: a.texto }], titles: [{ text: a.titulo }], link_urls: [{ website_url: "https://api.whatsapp.com/send" }],
              call_to_action_types: ["WHATSAPP_MESSAGE"], ad_formats: ["SINGLE_IMAGE"], optimization_type: "PLACEMENT",
              ...(bv && boasVindas ? { additional_data: { page_welcome_message: JSON.stringify(boasVindas) } } : {}),
              asset_customization_rules: [
                { customization_spec: { publisher_platforms: comWhats ? ["facebook", "instagram", "whatsapp"] : ["facebook", "instagram"], facebook_positions: ["story", "facebook_reels"], instagram_positions: ["story", "reels"], ...(comWhats ? { whatsapp_positions: ["status"] } : {}) },
                  image_label: { name: "vertical" }, priority: 1 },
                { customization_spec: { publisher_platforms: ["facebook", "instagram"], facebook_positions: ["feed"], instagram_positions: ["stream", "explore"] },
                  image_label: { name: "feed" }, priority: 2 }] }) });
          // Regra: nunca sem a mensagem pronta do anúncio. Se a combinação feed+stories não passar, tenta uma arte só (sempre com a mensagem).
          const tentativas: [string, any][] = [];
          if (hashV) tentativas.push(["feed 4:5 + stories 9:16, com mensagem pronta", porPosicao(true)]);
          tentativas.push(["uma arte só, com mensagem pronta", simples(true)]);
          let cri: any = null, usado = "";
          for (const [rot, corpo] of tentativas) {
            try { cri = await graph(`act_${p.conta}/adcreatives`, corpo, "POST"); usado = rot; break; }
            catch (e) { console.warn("criativo", rot, (e as Error).message); meta.recusas.push(`${rot}: ${(e as Error).message}`.slice(0, 300)); }
          }
          if (!cri) throw new Falha(502, "A Meta recusou o anúncio " + (i + 1) + " com a mensagem pronta do WhatsApp. Nada foi criado. " + (meta.recusas.slice(-1)[0] || ""));
          if (usado !== tentativas[0][0]) meta.avisos.push(`Anúncio ${i + 1}: a Meta aceitou só "${usado}"`);
          const ad = await graph(`act_${p.conta}/ads`, { name: `[EVAH] ${p.nome} · ${i + 1}`, adset_id: conj.id, status: "ACTIVE", creative: JSON.stringify({ creative_id: cri.id }) }, "POST");
          meta.ads.push({ ad_id: ad.id, creative_id: cri.id, formato: usado, mensagem_inicial: mensagemAd });
        }
      } catch (e) {
        const msg = (e as Error).message;
        if (meta.campaign_id) { try { await graph(meta.campaign_id, { status: "DELETED" }, "POST"); } catch (x) { console.error("desfazer", String(x)); } }
        await sql`update agencia.propostas set status = 'erro', erro = ${msg}, anuncios = ${sql.json(anuncios)}, meta = ${sql.json(meta)}, atualizado_em = now() where id = ${p.id}`;
        await sql`insert into agencia.acoes (unidade, conta, tipo, alvo_tipo, alvo_nome, status, motivo, pedido_por, usuario_id, depois)
          values (${sc}, ${p.conta}, 'criar_campanha', 'campanha', ${p.nome}, 'erro', ${msg}, 'agencia', ${eu}, ${sql.json(meta)})`;
        throw new Falha(502, msg);
      }
      await sql`update agencia.propostas set status = 'publicada', meta = ${sql.json(meta)}, anuncios = ${sql.json(anuncios)}, atualizado_em = now() where id = ${p.id}`;
      await sql`insert into agencia.acoes (unidade, conta, tipo, alvo_tipo, alvo_id, alvo_nome, status, executado_em, motivo, pedido_por, usuario_id, depois)
        values (${sc}, ${p.conta}, 'criar_campanha', 'campanha', ${meta.campaign_id}, ${p.nome}, 'executada', now(), 'Criada pausada pela Evah Agência; ativa só com outro clique',
          'agencia', ${eu}, ${sql.json({ ...meta, orcamento_diario: Number(p.orcamento_diario) })})`;
      return reply(200, { proposta: await comImagens(await proposta(p.id)) });
    }

    if (acao === "proposta_ativar") {
      const p = await proposta(b.id);
      if (!["publicada", "pausada"].includes(p.status) || !p.meta?.campaign_id) throw new Falha(400, "Aprove a campanha antes de ativar");
      const s = await situacaoConta(p.conta);
      const c = { r: await checar(p.conta, "ativar", s.orcamento_diario, Number(p.orcamento_diario)) };
      if (!c.r?.ok) {
        await sql`insert into agencia.acoes (unidade, conta, tipo, alvo_tipo, alvo_id, alvo_nome, status, motivo, pedido_por, usuario_id, delta_diario)
          values (${sc}, ${p.conta}, 'ativar', 'campanha', ${p.meta.campaign_id}, ${p.nome}, 'bloqueada', ${c.r?.motivo ?? "Trava"}, 'agencia', ${eu}, ${Number(p.orcamento_diario)})`;
        throw new Falha(400, c.r?.motivo ?? "Barrado pela trava");
      }
      const r = await graph(p.meta.campaign_id, { status: "ACTIVE" }, "POST");
      await sql`insert into agencia.acoes (unidade, conta, tipo, alvo_tipo, alvo_id, alvo_nome, status, executado_em, pedido_por, usuario_id, delta_diario, antes, depois, resposta_meta)
        values (${sc}, ${p.conta}, 'ativar', 'campanha', ${p.meta.campaign_id}, ${p.nome}, 'executada', now(), 'agencia', ${eu}, ${Number(p.orcamento_diario)},
          ${sql.json({ status: "PAUSED", orcamento_ativo: s.orcamento_diario })}, ${sql.json({ status: "ACTIVE", orcamento_ativo: c.r.orcamento_novo })}, ${sql.json(r)})`;
      await sql`update agencia.propostas set status = 'ativa', ativado_por = ${eu}, ativado_em = now(), atualizado_em = now() where id = ${p.id}`;
      return reply(200, { proposta: await comImagens(await proposta(p.id)) });
    }

    if (acao === "proposta_pausar") {
      const p = await proposta(b.id);
      if (p.status !== "ativa" || !p.meta?.campaign_id) throw new Falha(400, "Essa campanha não está ativa");
      const r = await graph(p.meta.campaign_id, { status: "PAUSED" }, "POST");
      await sql`insert into agencia.acoes (unidade, conta, tipo, alvo_tipo, alvo_id, alvo_nome, status, executado_em, pedido_por, usuario_id, antes, depois, resposta_meta)
        values (${sc}, ${p.conta}, 'pausar', 'campanha', ${p.meta.campaign_id}, ${p.nome}, 'executada', now(), 'agencia', ${eu},
          ${sql.json({ status: "ACTIVE" })}, ${sql.json({ status: "PAUSED" })}, ${sql.json(r)})`;
      await sql`update agencia.propostas set status = 'pausada', atualizado_em = now() where id = ${p.id}`;
      return reply(200, { proposta: await comImagens(await proposta(p.id)) });
    }

    // ---------- Públicos ----------
    const GRUPOS: Record<string, { rotulo: string; situacoes: string[] }> = {
      clientes: { rotulo: "Clientes da casa (ativas)", situacoes: ["cliente"] },
      ex_clientes: { rotulo: "Ex-clientes", situacoes: ["ex_cliente"] },
      clientes_e_ex: { rotulo: "Clientes da casa e ex-clientes", situacoes: ["cliente", "ex_cliente"] },
    };
    async function contatosDoGrupo(grupo: string) {
      const g = GRUPOS[grupo]; if (!g) throw new Falha(400, "Grupo inválido");
      // Banidos e quem pediu para sair nunca entram.
      return await sql.unsafe(`select c.telefone, c.email from ${sc}.atd_contatos c
        where c.situacao = any($1::text[]) and c.telefone ~ '^\\+?55\\d{10,11}$'
          and not exists (select 1 from ${sc}.atd_banidos b where b.contato_id = c.id)
          and not exists (select 1 from ${sc}.atd_rec_optout o where o.contato_id = c.id)`, [g.situacoes]);
    }
    const sha = async (v: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))].map((x) => x.toString(16).padStart(2, "0")).join("");

    if (acao === "publicos") {
      const ct = contaEscolhida(b.conta, false);
      let meta: any[] = [], erro_meta: string | null = null;
      try {
        meta = (await graph(`act_${ct}/customaudiences`, { fields: "id,name,subtype,approximate_count_lower_bound,approximate_count_upper_bound,operation_status,time_created", limit: "200" })).data ?? [];
      } catch (e) { erro_meta = (e as Error).message; }
      const nossos = await sql`select audience_id, nome, tipo, grupo, enviados, criado_em from agencia_estudio.meta_publicos where unidade = ${unidade} order by criado_em desc`;
      const n = new Map(nossos.map((x: any) => [x.audience_id, x]));
      const lista = meta.map((a: any) => ({ id: a.id, nome: a.name, tipo: a.subtype, tamanho_min: a.approximate_count_lower_bound ?? null, tamanho_max: a.approximate_count_upper_bound ?? null,
        situacao: a.operation_status?.description ?? null, da_evah: n.has(a.id), grupo: n.get(a.id)?.grupo ?? null }));
      return reply(200, { conta: ct, publicos: lista, erro_meta, grupos: Object.entries(GRUPOS).map(([k, v]) => ({ id: k, rotulo: v.rotulo })) });
    }

    if (acao === "publico_previa") {
      const g = String(b.grupo ?? "");
      const lista = await contatosDoGrupo(g);
      return reply(200, { grupo: g, rotulo: GRUPOS[g].rotulo, contatos: lista.length, com_email: lista.filter((x: any) => x.email).length });
    }

    if (acao === "publico_clientes") {
      if (b.confirmo_privacidade !== true) throw new Falha(400, "Confirme que o aviso de privacidade da clínica prevê o uso dos contatos para anúncios.");
      const g = String(b.grupo ?? ""), ct = contaEscolhida(b.conta, true);
      const lista = await contatosDoGrupo(g);
      if (lista.length < 100) throw new Falha(400, "A Meta precisa de pelo menos 100 contatos para formar um público.");
      const nome = (String(b.nome ?? "").trim() || `[EVAH] ${GRUPOS[g].rotulo}`).slice(0, 100);
      let aud: any;
      try {
        aud = await graph(`act_${ct}/customaudiences`, { name: nome, subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY",
          description: `Criado pela Evah Agência em ${new Date().toLocaleDateString("pt-BR", { timeZone: TZ })}: ${GRUPOS[g].rotulo}, sem banidos e sem quem pediu para sair.` }, "POST");
      } catch (e) {
        const m = (e as Error).message;
        if (/terms|termos|tos/i.test(m)) throw new Falha(400, "A conta de anúncios ainda não aceitou os Termos de Público Personalizado da Meta. Aceite em business.facebook.com/ads/manage/customaudiences/tos.php e tente de novo.");
        throw e;
      }
      const linhas: string[][] = [];
      for (const x of lista) linhas.push([await sha(String(x.telefone).replace(/\D/g, "")), x.email ? await sha(String(x.email).trim().toLowerCase()) : ""]);
      let enviados = 0;
      try {
        for (let i = 0; i < linhas.length; i += 5000) {
          const parte = linhas.slice(i, i + 5000);
          await graph(`${aud.id}/users`, { payload: JSON.stringify({ schema: ["PHONE", "EMAIL"], data: parte }) }, "POST");
          enviados += parte.length;
        }
      } catch (e) {
        try { await graph(aud.id, {}, "DELETE"); } catch { /* segue */ }
        throw new Falha(502, "A Meta não aceitou a lista: " + (e as Error).message);
      }
      await sql`insert into agencia_estudio.meta_publicos (unidade, conta, audience_id, nome, tipo, grupo, enviados, criado_por)
        values (${unidade}, ${ct}, ${aud.id}, ${nome}, 'lista', ${g}, ${enviados}, ${eu})`; // registro: agencia_estudio.meta_publicos (quem, quando, quantos)
      let semelhante: any = null, aviso: string | null = null;
      if (b.semelhante === true) {
        try {
          const s2 = await graph(`act_${ct}/customaudiences`, { name: `[EVAH] Semelhante 1% · ${GRUPOS[g].rotulo}`.slice(0, 100), subtype: "LOOKALIKE", origin_audience_id: aud.id,
            lookalike_spec: JSON.stringify({ country: "BR", ratio: 0.01, type: "similarity" }) }, "POST");
          await sql`insert into agencia_estudio.meta_publicos (unidade, conta, audience_id, nome, tipo, grupo, origem_audience_id, criado_por)
            values (${unidade}, ${ct}, ${s2.id}, ${"[EVAH] Semelhante 1% · " + GRUPOS[g].rotulo}, 'semelhante', ${g}, ${aud.id}, ${eu})`;
          semelhante = { id: s2.id };
        } catch (e) { aviso = "O público de clientes foi criado, mas a Meta não aceitou o semelhante agora (tente de novo em algumas horas): " + (e as Error).message; }
      }
      return reply(200, { publico: { id: aud.id, nome, enviados }, semelhante, aviso,
        nota: "A Meta leva algumas horas para cruzar a lista. O tamanho aparece depois em Públicos." });
    }

    throw new Falha(400, "Ação inválida");
  } catch (e) {
    if (e instanceof Falha) return reply(e.status, { erro: e.message });
    console.warn(JSON.stringify({ erro: String((e as Error)?.message ?? e).slice(0, 300) }));
    return reply(500, { erro: "Falha inesperada" });
  }
});
