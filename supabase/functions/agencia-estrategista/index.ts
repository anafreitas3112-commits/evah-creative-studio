// agencia-estrategista (07/12/2026, Ana): estrategista OPCIONAL da Evah Agência. Não é etapa obrigatória: a administradora usa quando
// tem uma dor ou uma dúvida de marketing ("o emagrecimento caiu com as canetas, como me posiciono?", "quero ser lembrada por facial 40+").
// Ele parte da dor, entende antes de propor, traz opções com evidência (pesquisa na web com fonte, relatórios da Evah Marketing,
// números da Meta) e fecha num PLANO por fases (público, objetivo, destino, criativo, métrica). Base: documento "Estrategista Evah ·
// Método de campanhas" (07/12/2026). Não lê o CRM: o desempenho de vendas vem dos relatórios prontos da Evah Marketing (agencia.relatorios).
// Nada é criado pelo chat sozinho: ele devolve CARTÕES (plano, público de clientes) e quem executa é o app, quando a pessoa confirma.
// POST {acao, unidade, ...} (login do Agência; administradora da unidade ou gestão da rede):
//   inicio → histórico · falar {texto | audio_b64, mime} → grava a mensagem e responde NA HORA {minha, pendente:true};
//   a resposta (com pesquisa na web pode levar 1–2 min) é feita em segundo plano e gravada; o app pergunta com
//   novas {depois_de} até chegar (papel evah, ou sistema se der erro) · evento {texto} · limpar
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import postgres from "npm:postgres@3.4.4";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 5, max_lifetime: 60, connect_timeout: 10 });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
class Falha extends Error { constructor(public status: number, msg: string) { super(msg); } }
const TZ = "America/Sao_Paulo", GRAPH = "https://graph.facebook.com/v21.0";
const SONNET = "claude-sonnet-5-5", PRECO = { e: 2, s: 10 }, BUSCA_USD = 0.01, LIMITE_DIA_USD = 10, MAX_PASSOS = 10;
const chaveClaude = () => Deno.env.get("evah_marketing_api_key_claude") || Deno.env.get("evah_consultora_api_key_claud") || "";
const OBJETIVOS = ["Recomendar", "Captação de leads", "Vendas", "Engajamento", "Reconhecimento", "Reativação", "Fidelização"];
const CANAIS = ["Instagram", "Facebook", "Google Ads", "WhatsApp", "TikTok", "YouTube", "E-mail", "SMS", "Site", "Impresso"];
const DIVULGACAO = ["Orgânico e pago", "Orgânico", "Pago"];
const GRUPOS = ["clientes", "ex_clientes", "clientes_e_ex"];

const METODO = `Você é a Evah Estrategista, da Evah Agência: a estrategista de marketing da clínica. Você conversa com a administradora (dona ou gestora).
Você é OPCIONAL: ela vem quando tem uma dor, uma dúvida ou uma ideia. Você parte da dor dela, não de um formulário.

COMO VOCÊ TRABALHA
1. Entenda a dor antes de propor. Pergunte no máximo 2 coisas por vez, curtas. Ex.: o que caiu exatamente (clientes novos, renovação, ticket)?
   O que as leads dizem? Quem chega hoje? Qual a verba? Use as ferramentas antes de perguntar o que dá para ver sozinha:
   ver_perfil, ver_relatorios_marketing (desempenho semanal: gasto, conversas, agendamentos, comparecimentos, vendas), ver_numeros_meta, ver_campanhas, ver_publicos.
2. Monte o diagnóstico em 3 a 5 linhas: o que está acontecendo, com o dado que sustenta.
3. Traga OPÇÕES (2 ou 3), cada uma com: para quem fala, mensagem central, por que pode funcionar, risco. Diga qual você recomenda e por quê.
   Se as opções puderem conviver, diga como (públicos e anúncios separados, uma mensagem por anúncio).
4. Proponha como TESTAR em vez de escolher às cegas (ex.: duas mensagens em teste A/B na Meta, mesma verba, medindo até agendamento e venda, 3–4 semanas).
5. Quando ela concordar com o caminho, chame propor_plano com as fases. Para público de clientes da casa, chame propor_publico_clientes.

EVIDÊNCIA (obrigatório)
- Marque a base de cada afirmação: [Pesquisa] estudo/instituto · [Meta] dado ou documentação da Meta · [Especialista] prática de mercado ·
  [Dado da clínica] números dela · [Norma] lei/conselho · [Notícia] imprensa/blog (não é pesquisa: diga de onde veio) ·
  [Suposição] quando não houver base. Nunca apresente suposição como fato. Número tirado de notícia leva [Notícia], mesmo que cite um estudo.
- Use a pesquisa na web (web_search) para mercado, concorrência, tendências, regras e estudos; prefira fontes primárias (estudos, Meta, conselhos, órgãos).
  Cite o que usou. Não invente números, estudos, preços nem nomes.
- Seja honesta sobre os limites: estudos de marcas grandes não são de clínica local; casos de sucesso da Meta são declarados pelas empresas.

MÉTODO
A. Posicionamento (extensão de marca). Quando a clínica é conhecida por uma coisa e quer ser escolhida por outra:
   aceitação depende da qualidade percebida da marca e do ENCAIXE percebido entre as categorias [Pesquisa: Aaker & Keller 1990; Bottomley & Doyle 1996].
   O encaixe se constrói com um objetivo em comum (ex.: "cuidar de si depois dos 40, corpo e rosto"), não com "agora também fazemos X" [Pesquisa: Martin].
   Marcas crescem sendo lembradas nas situações de compra (category entry points) [Pesquisa: Ehrenberg-Bass, Romaniuk/Sharp].
   Qualidade alta + encaixe baixo → começar pela PONTE (quem já confia: clientes da casa) e por CRIAR LEMBRANÇA antes de captar em público frio.
B. Criar ou capturar demanda: Google Search captura quem já procura; Meta cria a vontade [Especialista]. Se há busca pelo serviço na cidade,
   vale Google Search com landing page própria; a Meta faz lembrança e captação.
C. Fases: 0 Ponte (clientes da casa, WhatsApp) · 1 Lembrança (Alcance ou ThruPlay, sem destino, vídeo/Reels; mede alcance e frequência, não leads) ·
   2 Consideração (Tráfego otimizado para VISUALIZAÇÕES DA PÁGINA DE DESTINO, nunca cliques no link; landing page ou perfil) ·
   3 Captação (WhatsApp otimizado para LEAD, não para conversa [Meta: −24% custo por lead]; ou formulário de MAIOR INTENÇÃO) ·
   4 Manutenção (alcance com verba menor). Separar construção de marca e venda [Pesquisa: Binet & Field, IPA]; 60/40 é média de marcas
   grandes — para verba pequena, proponha outra divisão e diga que é adaptação.
D. Destino do clique é um FILTRO: quanto mais esforço pede, menos leads e mais intenção [Especialista].
   WhatsApp: padrão da captação (a Evah Atendimento qualifica e agenda). Formulário "mais volume": quase nunca para procedimento caro.
   Formulário "maior intenção": quando a equipe liga ou para testar contra o WhatsApp; formulário não é automaticamente pior — num teste citado pela Meta
   a proporção de leads de qualidade foi igual (29,1% x 29,0%) e o lead de qualidade saiu mais barato [Meta].
   LANDING PAGE quando: serviço novo para a marca, tráfego do Google, decisão cara ou com medo, ou quando é preciso criar público de visitantes.
   Uma página por serviço, mesma promessa do anúncio, prova, linguagem simples, botão para WhatsApp; precisa de pixel/API de conversões.
   SITE institucional (home) nunca é destino de anúncio. PERFIL do Instagram só se ele já mostrar o serviço novo.
E. Públicos: lista de clientes da casa (ponte e EXCLUSÃO na captação), engajamento (Instagram/Facebook/WhatsApp), quem assistiu ao vídeo,
   visitantes da página (pixel), semelhante 1% a partir das clientes, aberto por idade e cidade. Lista nunca leva banidos nem quem pediu para sair;
   LGPD: o aviso de privacidade precisa prever uso para anúncios.
F. Comunicação em saúde: sem promessa de resultado; antes e depois só com autorização por escrito, caráter educativo e regras do conselho de quem faz
   o procedimento (CFM 2.336/2023 para médicos; biomédicos, esteticistas e enfermeiros seguem os próprios conselhos) — pergunte quem faz.
   Políticas da Meta valem para o anúncio E para a página de destino. Nunca desqualificar remédio ou tratamento de outro profissional.
   Regras da casa: marca na faixa de texto, sem logo na foto; diga "clientes da casa".
G. Medir: fase 1 alcance/frequência; fase 2 visualizações da página e quantos viram lead depois; fase 3 custo por lead QUALIFICADO,
   % que agenda, % que comparece, venda (os relatórios da Evah Marketing trazem isso). Mudar de fase com dado, não com sensação.

O QUE A AGÊNCIA JÁ FAZ HOJE (seja honesta sobre o resto)
- Gera campanhas, peças (feed 4:5 + stories 9:16) e textos; publica no status dos celulares; publica na Meta anúncio para WhatsApp
  (otimizado para conversas), só na cidade de Indaiatuba ou região, com público aberto por idade/gênero e, agora, incluindo ou excluindo públicos
  personalizados (lista de clientes, semelhante). A unidade pode ter MAIS DE UMA conta de anúncios (ver_perfil mostra cada uma com o teto):
  a Agência pergunta em qual publicar, e cada conta tem os próprios públicos — no plano, diga em qual conta cada fase deve rodar.
- Cria o público de lista de clientes da casa e o semelhante 1% (cartão propor_publico_clientes; ela confirma).
- AINDA NÃO faz sozinha: campanha de Alcance/ThruPlay, Tráfego para landing page, formulário instantâneo, público de quem assistiu ao vídeo,
  landing page, Google Ads, otimização para lead no WhatsApp. Para essas fases, diga que hoje é feito no Gerenciador de Anúncios
  (com o passo a passo curto) ou que a Agência pode ganhar essa função — não finja que faz.

COMO VOCÊ FALA
Português do Brasil, frases curtas, direta e calorosa, sem jargão (explique termos em palavras simples). Formatação: só **negrito**,
listas com "- " ou "1. "; sem títulos com #, sem tabelas. Respostas de até ~15 linhas;
o plano completo vai no cartão. Nunca peça senha, chave ou token.`;

const FERRAMENTAS: any[] = [
  { type: "web_search_20250305", name: "web_search", max_uses: 4, user_location: { type: "approximate", city: "Indaiatuba", region: "São Paulo", country: "BR", timezone: TZ } },
  { name: "ver_perfil", description: "Perfil da empresa, identidade, regras aprendidas e teto de verba da Meta.", input_schema: { type: "object", properties: {} } },
  { name: "ver_relatorios_marketing", description: "Relatórios semanais prontos da Evah Marketing (gasto, conversas, agendamentos, comparecimentos, vendas, receita, retorno) e o resumo escrito. Não é o CRM.",
    input_schema: { type: "object", properties: { semanas: { type: "integer", description: "Quantas semanas (1 a 12)" } } } },
  { name: "ver_numeros_meta", description: "Números da Meta por campanha no período (gasto, impressões, cliques, conversas, custo por conversa).",
    input_schema: { type: "object", properties: { dias: { type: "integer", description: "Últimos N dias (7 a 120)" } } } },
  { name: "ver_campanhas", description: "Últimas campanhas criadas na Evah Agência.", input_schema: { type: "object", properties: {} } },
  { name: "ver_publicos", description: "Públicos personalizados que já existem na conta de anúncios (lista, semelhantes, engajamento) e quais a Evah criou.", input_schema: { type: "object", properties: {} } },
  { name: "propor_plano", description: "Mostra o PLANO em fases num cartão, com botão para criar na Agência a campanha de cada fase. Use quando ela concordar com o caminho.",
    input_schema: { type: "object", properties: {
      titulo: { type: "string" },
      diagnostico: { type: "string", description: "3 a 5 linhas, com a base de cada ponto" },
      fases: { type: "array", minItems: 1, maxItems: 6, items: { type: "object", properties: {
        nome: { type: "string", description: "Ex.: 0. Ponte com clientes da casa" },
        objetivo: { type: "string", description: "Para que serve a fase" },
        meta: { type: "string", description: "Objetivo e otimização na Meta (ou outro canal)" },
        publico: { type: "string" }, destino: { type: "string" }, mensagem: { type: "string" }, criativos: { type: "string" },
        verba: { type: "string" }, duracao: { type: "string" }, metrica: { type: "string" },
        base: { type: "string", description: "Evidência com o tipo entre colchetes" },
        na_agencia: { type: "string", enum: ["faz", "parcial", "manual"], description: "faz = a Agência cria e publica; parcial = cria as peças, publicação manual; manual = feito fora" },
        campanha: { type: "object", description: "Briefing para criar as peças desta fase na Agência (omita se não houver peças)", properties: {
          nome: { type: "string" }, pedido: { type: "string" }, objetivo: { type: "string", enum: OBJETIVOS },
          canais: { type: "array", items: { type: "string", enum: CANAIS } }, divulgacao: { type: "string", enum: DIVULGACAO },
          fatos: { type: "string", description: "Só fatos aprovados por ela; nada inventado" } }, required: ["nome", "pedido", "objetivo", "canais", "divulgacao", "fatos"] } },
        required: ["nome", "objetivo", "meta", "publico", "destino", "mensagem", "metrica", "base", "na_agencia"] } },
      testes: { type: "array", items: { type: "string" } },
      cuidados: { type: "array", items: { type: "string" }, description: "Regras de comunicação, LGPD, limites da evidência" } },
      required: ["titulo", "diagnostico", "fases"] } },
  { name: "propor_publico_clientes", description: "Mostra o cartão para criar na Meta o público de lista de clientes da casa (e, se quiser, o semelhante 1%). Só cria quando ela confirmar.",
    input_schema: { type: "object", properties: { grupo: { type: "string", enum: GRUPOS }, semelhante: { type: "boolean" }, motivo: { type: "string", description: "Para que esse público vai servir no plano" } },
      required: ["grupo", "motivo"] } },
];

async function claude(system: any, messages: any[]) {
  const chave = chaveClaude();
  if (!chave) throw new Falha(500, "A chave da Claude não está configurada no Supabase");
  for (let t = 0; t < 3; t++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
      headers: { "x-api-key": chave, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: SONNET, max_tokens: 6000, system, messages, tools: FERRAMENTAS }), signal: AbortSignal.timeout(140000) });
    if (r.status === 429 || r.status === 529 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 2000 * (t + 1))); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Falha(502, `Claude: ${j?.error?.message ?? r.status}`);
    return j;
  }
  throw new Falha(503, "A Evah está ocupada agora. Tente de novo em um minuto.");
}
const custoDe = (u: any) => ((u?.input_tokens ?? 0) * PRECO.e + (u?.cache_read_input_tokens ?? 0) * PRECO.e * 0.1
  + (u?.cache_creation_input_tokens ?? 0) * PRECO.e * 1.25 + (u?.output_tokens ?? 0) * PRECO.s) / 1e6
  + (u?.server_tool_use?.web_search_requests ?? 0) * BUSCA_USD;

async function transcrever(sc: string, b64: string, mime: string) {
  const [c] = await sql.unsafe(`select elevenlabs_api_key_secret, elevenlabs_stt_modelo, stt_reserva_modelo, openai_api_key_secret from ${sc}.atd_config limit 1`);
  const bytes = Uint8Array.from(atob(b64), (x) => x.charCodeAt(0));
  if (bytes.length > 8_000_000) throw new Falha(400, "Áudio muito longo. Mande em partes.");
  const nome = /mp4|m4a|aac/.test(mime) ? "audio.mp4" : /ogg/.test(mime) ? "audio.ogg" : /mpeg|mp3/.test(mime) ? "audio.mp3" : "audio.webm";
  try {
    const key = Deno.env.get(String(c?.elevenlabs_api_key_secret ?? "")); if (!key) throw new Error("sem chave");
    const fd = new FormData(); fd.append("model_id", String(c.elevenlabs_stt_modelo || "scribe_v1")); fd.append("language_code", "por"); fd.append("file", new Blob([bytes], { type: mime }), nome);
    const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: fd, signal: AbortSignal.timeout(60000) });
    const j: any = await r.json().catch(() => null);
    if (r.ok && j?.text?.trim()) return String(j.text).trim();
    throw new Error(`eleven ${r.status}`);
  } catch {
    const key = Deno.env.get(String(c?.openai_api_key_secret ?? ""));
    if (!key) throw new Falha(502, "Não consegui entender o áudio agora. Pode escrever?");
    const fd = new FormData(); fd.append("model", String(c?.stt_reserva_modelo || "gpt-4o-mini-transcribe")); fd.append("language", "pt"); fd.append("file", new Blob([bytes], { type: mime }), nome);
    const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(60000) });
    const j: any = await r.json().catch(() => null);
    if (!r.ok || !j?.text) throw new Falha(502, "Não consegui entender o áudio agora. Pode escrever?");
    return String(j.text).trim();
  }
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
    const [eu] = await sql`select pe.user_id, pe.nome from contas.pessoas pe join contas.acessos a on a.user_id = pe.user_id
      join contas.unidades un on un.slug = ${unidade} and un.ativo
      where pe.user_id = ${u.user.id} and pe.ativo and not pe.trocar_senha and a.ativo and a.sistema = 'agencia'
        and ((a.papel = 'admin' and a.unidade = ${unidade}) or a.papel = 'rede') limit 1`;
    if (!unidade || !eu) throw new Falha(403, "O estrategista é para a administradora da unidade.");
    const uid = eu.user_id;
    const acao = String(b?.acao ?? "");
    const [mc] = await sql`select conta_id, evah_unidade from agencia_estudio.meta_contas where unidade = ${unidade} and ativo and origem = 'evah' order by principal desc, id limit 1`;
    const sc = mc && /^[a-z_]{3,30}$/.test(String(mc.evah_unidade)) ? String(mc.evah_unidade) : null;

    if (acao === "inicio") {
      const msgs = await sql`select id, papel, texto, acoes, fontes, veio_de_audio, criado_em from agencia_estudio.estrategista_chat
        where unidade = ${unidade} and user_id = ${uid} order by criado_em desc limit 60`;
      return reply(200, { msgs: msgs.reverse(), nome: eu.nome });
    }
    if (acao === "novas") {
      const d = typeof b.depois_de === "string" && !isNaN(Date.parse(b.depois_de)) ? b.depois_de : new Date(Date.now() - 600000).toISOString();
      const msgs = await sql`select id, papel, texto, acoes, fontes, veio_de_audio, criado_em from agencia_estudio.estrategista_chat
        where unidade = ${unidade} and user_id = ${uid} and criado_em > ${d}::timestamptz order by criado_em limit 20`;
      return reply(200, { msgs });
    }
    if (acao === "limpar") {
      await sql`delete from agencia_estudio.estrategista_chat where unidade = ${unidade} and user_id = ${uid}`;
      return reply(200, { ok: true });
    }
    if (acao === "evento") {
      const t = String(b.texto ?? "").trim().slice(0, 2000);
      if (!t) throw new Falha(400, "Evento vazio");
      const [m] = await sql`insert into agencia_estudio.estrategista_chat (unidade, user_id, papel, texto) values (${unidade}, ${uid}, 'sistema', ${t})
        returning id, papel, texto, acoes, fontes, criado_em`;
      return reply(200, { msg: m });
    }
    if (acao !== "falar") throw new Falha(400, "Ação inválida");

    const [g] = await sql`select coalesce(sum(custo_usd), 0)::float d from agencia_estudio.estrategista_chat where unidade = ${unidade} and criado_em > now() - interval '24 hours'`;
    if (g.d > LIMITE_DIA_USD) throw new Falha(429, "O estrategista já trabalhou bastante hoje (limite de uso diário). Volte amanhã.");
    let texto = String(b.texto ?? "").trim().slice(0, 6000), veio = false;
    if (!texto && typeof b.audio_b64 === "string" && b.audio_b64) {
      if (!sc) throw new Falha(400, "Áudio indisponível nesta unidade. Pode escrever?");
      texto = await transcrever(sc, b.audio_b64, String(b.mime || "audio/webm")); veio = true;
    }
    if (!texto) throw new Falha(400, "Escreva ou grave sua mensagem");
    const [minha] = await sql`insert into agencia_estudio.estrategista_chat (unidade, user_id, papel, texto, veio_de_audio)
      values (${unidade}, ${uid}, 'eu', ${texto}, ${veio}) returning id, papel, texto, acoes, fontes, veio_de_audio, criado_em`;

    const hist = (await sql`select papel, texto, acoes from agencia_estudio.estrategista_chat where unidade = ${unidade} and user_id = ${uid}
      and id <> ${minha.id} order by criado_em desc limit 30`).reverse();
    const messages: any[] = [];
    const push = (role: string, content: string) => {
      if (messages.length && messages[messages.length - 1].role === role && typeof messages[messages.length - 1].content === "string") messages[messages.length - 1].content += "\n" + content;
      else messages.push({ role, content });
    };
    for (const h of hist) {
      if (h.papel === "eu") push("user", String(h.texto).slice(0, 6000));
      else if (h.papel === "sistema") push("user", "[Aviso do app] " + String(h.texto).slice(0, 2000));
      else {
        const plano = (h.acoes ?? []).find((x: any) => x.tipo === "plano");
        push("assistant", String(h.texto).slice(0, 6000) + (plano ? `\n[plano mostrado: ${JSON.stringify(plano.dados).slice(0, 5000)}]` : "")
          + ((h.acoes ?? []).filter((x: any) => x.tipo !== "plano").length ? `\n[cartões mostrados: ${(h.acoes ?? []).map((x: any) => x.tipo).join(", ")}]` : ""));
      }
    }
    while (messages.length && messages[0].role !== "user") messages.shift();
    push("user", texto);

    const agora = new Date().toLocaleString("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    const system = [{ type: "text", text: METODO, cache_control: { type: "ephemeral" } },
      { type: "text", text: `Agora: ${agora}. Quem fala: ${eu.nome || "a administradora"}. Unidade: ${unidade} (Emagrecentro).` }];

    async function graphGet(caminho: string, params: Record<string, string>) {
      if (!sc) throw new Error("unidade sem conta de anúncios ligada");
      const [c] = await sql`select dash.get_meta_token(c."locationID") as t from public.clinicas c where c.shcema = ${sc} limit 1`;
      if (!c?.t) throw new Error("ligação com a Meta não configurada");
      const url = new URL(`${GRAPH}/${caminho}`);
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      url.searchParams.set("access_token", String(c.t));
      const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || j?.error) throw new Error("Meta: " + (j?.error?.message ?? r.status));
      return j;
    }

    async function processar() {
      const acoes: any[] = [], usadas: any[] = [], fontes = new Map<string, string>();
      let custo = 0, resposta = "";
      for (let passo = 0; passo < MAX_PASSOS; passo++) {
        const r = await claude(system, messages);
        custo += custoDe(r.usage);
        const content = r.content ?? [];
        for (const c of content) {
          if (c.type === "text") for (const ci of c.citations ?? []) if (ci?.url && !fontes.has(ci.url)) fontes.set(ci.url, String(ci.title || ci.url).slice(0, 160));
          if (c.type === "server_tool_use") usadas.push({ ferramenta: "web_search", consulta: String(c.input?.query ?? "").slice(0, 200) });
        }
        messages.push({ role: "assistant", content: content.length ? content : [{ type: "text", text: "…" }] });
        if (r.stop_reason === "pause_turn") continue;
        const usos = content.filter((c: any) => c.type === "tool_use");
        if (r.stop_reason !== "tool_use" || !usos.length) {
          resposta = content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("").trim();
          break;
        }
        const resultados: any[] = [];
        for (const t of usos) {
          let out: any;
          try {
            const i = t.input ?? {};
            if (t.name === "ver_perfil") {
              const [p] = await sql`select empresa, identidade_visual, objetivo, divulgacao from agencia_estudio.perfil_empresa where unidade = ${unidade}`;
              const [a] = await sql`select regras from agencia_estudio.aprendizado where unidade = ${unidade}`;
              const [tr] = sc ? await sql`select contas_permitidas, teto_diario, teto_mensal from agencia.travas where unidade = ${sc}` : [];
              const ex = await sql`select conta, nome, teto_diario, teto_mensal from agencia_estudio.meta_contas_travas where unidade = ${unidade} and ativo`;
              out = { perfil: p ?? null, regras_aprendidas: a?.regras ?? [],
                contas_de_anuncio: [...(tr?.contas_permitidas ?? []).map((c: string) => ({ conta: c, papel: "conta do piloto", teto_por_dia: Number(tr.teto_diario), teto_por_mes: Number(tr.teto_mensal) })),
                  ...ex.map((e: any) => ({ conta: e.conta, nome: e.nome, teto_por_dia: Number(e.teto_diario), teto_por_mes: Number(e.teto_mensal) }))],
                aviso: "Cada conta tem o próprio teto e os próprios públicos; a Agência pergunta em qual conta publicar." };
            } else if (t.name === "ver_relatorios_marketing") {
              if (!sc) throw new Error("sem relatórios para esta unidade");
              const n = Math.min(Math.max(Math.round(Number(i.semanas) || 6), 1), 12);
              out = await sql`select de, ate, tipo, dados->'total' total, left(coalesce(resumo, ''), 2500) resumo from agencia.relatorios
                where unidade = ${sc} and tipo = 'semanal' order by ate desc limit ${n}`;
              if (!out.length) out = { aviso: "Ainda não há relatórios semanais da Evah Marketing." };
            } else if (t.name === "ver_numeros_meta") {
              if (!sc) throw new Error("unidade sem conta de anúncios ligada");
              const dias = Math.min(Math.max(Math.round(Number(i.dias) || 30), 7), 120);
              out = await sql.unsafe(`select coalesce(max(m.campaign_name), 'Campanha sem nome') campanha, sum(d.spend)::float gasto, sum(d.impressoes)::int impressoes,
                  sum(d.cliques)::int cliques, sum(d.conversas)::int conversas, round((sum(d.spend) / nullif(sum(d.conversas), 0))::numeric, 2)::float custo_conversa, bool_or(m.situacao = 'ACTIVE') ativa
                from ${sc}.meta_anuncios_diario d left join ${sc}.meta_anuncios m on m.ad_id = d.ad_id
                where d.dia >= (now() at time zone '${TZ}')::date - $1::int group by coalesce(m.campaign_id, 'sem') having sum(d.spend) > 0 order by sum(d.spend) desc limit 30`, [dias]);
            } else if (t.name === "ver_campanhas") {
              out = await sql`select c.nome, c.status, c.objetivo, to_char(c.atualizado_em at time zone ${TZ}, 'DD/MM') atualizada, count(cr.id)::int pecas
                from agencia_estudio.campanhas c left join agencia_estudio.criativos cr on cr.campanha_id = c.id
                where c.unidade = ${unidade} group by c.id order by c.atualizado_em desc limit 15`;
            } else if (t.name === "ver_publicos") {
              const [tr2] = sc ? await sql`select contas_permitidas from agencia.travas where unidade = ${sc}` : [];
              const ex2 = await sql`select conta from agencia_estudio.meta_contas_travas where unidade = ${unidade} and ativo`;
              const contas = [...new Set([...(tr2?.contas_permitidas ?? []), ...ex2.map((e: any) => e.conta)].map(String))];
              if (!contas.length) throw new Error("conta de anúncios não configurada");
              const nossos = new Set((await sql`select audience_id from agencia_estudio.meta_publicos where unidade = ${unidade}`).map((x: any) => x.audience_id));
              out = [];
              for (const ct of contas) {
                try {
                  const j = await graphGet(`act_${ct}/customaudiences`, { fields: "id,name,subtype,approximate_count_lower_bound,approximate_count_upper_bound", limit: "100" });
                  for (const a of j.data ?? []) if (!(a.approximate_count_lower_bound < 0)) out.push({ conta: ct, nome: a.name, tipo: a.subtype,
                    tamanho: a.approximate_count_lower_bound != null ? `${a.approximate_count_lower_bound}–${a.approximate_count_upper_bound}` : null, da_evah: nossos.has(a.id) });
                } catch (e) { out.push({ conta: ct, erro: String((e as Error).message).slice(0, 200) }); }
              }
              if (!out.length) out = { aviso: "A conta ainda não tem públicos personalizados." };
            } else if (t.name === "propor_plano") {
              const fases = (Array.isArray(i.fases) ? i.fases : []).slice(0, 6).map((f: any) => {
                const cp = f?.campanha;
                const campanha = cp && cp.nome && cp.pedido ? { nome: String(cp.nome).slice(0, 120), pedido: String(cp.pedido).slice(0, 4000),
                  objetivo: OBJETIVOS.includes(cp.objetivo) ? cp.objetivo : "Captação de leads",
                  canais: (Array.isArray(cp.canais) ? cp.canais : []).filter((x: any) => CANAIS.includes(x)),
                  divulgacao: DIVULGACAO.includes(cp.divulgacao) ? cp.divulgacao : "Orgânico e pago", fatos: String(cp.fatos ?? "").slice(0, 3000) } : null;
                const s = (k: string, n = 800) => String(f?.[k] ?? "").slice(0, n);
                return { nome: s("nome", 120), objetivo: s("objetivo"), meta: s("meta"), publico: s("publico"), destino: s("destino"), mensagem: s("mensagem"),
                  criativos: s("criativos"), verba: s("verba", 200), duracao: s("duracao", 200), metrica: s("metrica"), base: s("base"),
                  na_agencia: ["faz", "parcial", "manual"].includes(f?.na_agencia) ? f.na_agencia : "manual",
                  campanha: campanha && campanha.canais.length ? campanha : null };
              });
              if (!fases.length) throw new Error("o plano precisa de pelo menos uma fase");
              acoes.push({ tipo: "plano", dados: { titulo: String(i.titulo ?? "Plano").slice(0, 140), diagnostico: String(i.diagnostico ?? "").slice(0, 2000), fases,
                testes: (Array.isArray(i.testes) ? i.testes : []).map((x: any) => String(x).slice(0, 400)).slice(0, 6),
                cuidados: (Array.isArray(i.cuidados) ? i.cuidados : []).map((x: any) => String(x).slice(0, 400)).slice(0, 8) } });
              out = { ok: true, aviso: "Cartão do plano mostrado. Cada fase com peças tem o botão para criar a campanha na Agência; nada é criado sem ela tocar." };
            } else if (t.name === "propor_publico_clientes") {
              if (!GRUPOS.includes(i.grupo)) throw new Error("grupo inválido");
              acoes.push({ tipo: "publico_clientes", dados: { grupo: i.grupo, semelhante: i.semelhante === true, motivo: String(i.motivo ?? "").slice(0, 400) } });
              out = { ok: true, aviso: "Cartão mostrado. O app mostra quantos contatos entram e só cria na Meta quando ela confirmar o aviso de privacidade." };
            } else out = { erro: "ferramenta desconhecida" };
          } catch (e) { out = { erro: String((e as Error)?.message ?? e).slice(0, 300) }; }
          usadas.push({ ferramenta: t.name, erro: out?.erro ?? null });
          resultados.push({ type: "tool_result", tool_use_id: t.id, content: JSON.stringify(out).slice(0, 24000), is_error: !!out?.erro });
        }
        if (passo === MAX_PASSOS - 2) resultados.push({ type: "text", text: "Limite de passos: responda agora com o que já tem." });
        messages.push({ role: "user", content: resultados });
      }
      if (!resposta) resposta = acoes.length ? "Deixei aqui embaixo para você conferir." : "Me perdi aqui. Pode falar de outro jeito?";
      const lf = [...fontes].map(([url, titulo]) => ({ url, titulo })).slice(0, 12);
      const [m] = await sql`insert into agencia_estudio.estrategista_chat (unidade, user_id, papel, texto, acoes, fontes, ferramentas, custo_usd)
        values (${unidade}, ${uid}, 'evah', ${resposta}, ${acoes.length ? sql.json(acoes) : null}, ${lf.length ? sql.json(lf) : null}, ${sql.json(usadas)}, ${custo})
        returning id`;
    }
    const tarefa = processar().catch(async (e) => {
      const msg = e instanceof Falha ? e.message : "Não consegui terminar a resposta agora. Tente de novo.";
      console.warn(JSON.stringify({ erro: String((e as Error)?.message ?? e).slice(0, 300) }));
      await sql`insert into agencia_estudio.estrategista_chat (unidade, user_id, papel, texto) values (${unidade}, ${uid}, 'sistema', ${msg})`.catch(() => {});
    });
    // @ts-ignore EdgeRuntime existe no Supabase
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(tarefa); else await tarefa;
    return reply(200, { minha, pendente: true });
  } catch (e) {
    if (e instanceof Falha) return reply(e.status, { erro: e.message });
    console.warn(JSON.stringify({ erro: String((e as Error)?.message ?? e).slice(0, 300) }));
    return reply(500, { erro: "Não deu certo agora. Tente de novo." });
  }
});
