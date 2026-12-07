// agencia-chat (07/12/2026, Ana): "Fale com a Evah" dentro da Evah Agência. Em vez de preencher o briefing, a administradora
// explica o que quer (texto ou áudio); a Evah (Claude, a mesma IA da Evah Diretora) confere o que falta, pergunta só o essencial
// e monta um resumo. Nada que gaste crédito ou mexa na Meta acontece pelo chat sozinho: a Evah devolve CARTÕES DE AÇÃO e quem
// executa é o app, quando a pessoa toca em Confirmar (o app já pede/mostra o custo e segue as mesmas travas).
// Fase 1: conversa, perguntas, resumo do briefing → cartão "Criar campanha e preparar a estratégia"; consulta campanhas e estratégia.
// POST {acao, unidade, ...} (login do Agência; só administradora da unidade ou gestão da rede):
//   inicio                       → histórico (últimas 60 mensagens)
//   falar {texto | audio_b64, mime, campanha_id?} → resposta da Evah (+ cartões de ação)
//   evento {texto, campanha_id?} → o app registra o que aconteceu (ex.: "estratégia pronta"), para a Evah saber no próximo turno
//   limpar                       → apaga a conversa desta pessoa nesta unidade
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import postgres from "npm:postgres@3.4.4";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 5, max_lifetime: 60, connect_timeout: 10 });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
class Falha extends Error { constructor(public status: number, msg: string) { super(msg); } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TZ = "America/Sao_Paulo";
const SONNET = "claude-sonnet-5-5", PRECO = { e: 2, s: 10 }, LIMITE_DIA_USD = 10, MAX_PASSOS = 8;
const chaveClaude = () => Deno.env.get("evah_marketing_api_key_claude") || Deno.env.get("evah_consultora_api_key_claud") || "";
const OBJETIVOS = ["Recomendar", "Captação de leads", "Vendas", "Engajamento", "Reconhecimento", "Reativação", "Fidelização"];
const CANAIS = ["Instagram", "Facebook", "Google Ads", "WhatsApp", "TikTok", "YouTube", "E-mail", "SMS", "Site", "Impresso"];
const DIVULGACAO = ["Orgânico e pago", "Orgânico", "Pago"];

async function claude(system: any, messages: any[], tools: any[]) {
  const chave = chaveClaude();
  if (!chave) throw new Falha(500, "A chave da Claude não está configurada no Supabase");
  for (let t = 0; t < 3; t++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
      headers: { "x-api-key": chave, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: SONNET, max_tokens: 3000, system, messages, tools }), signal: AbortSignal.timeout(120000) });
    if (r.status === 429 || r.status === 529 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 2000 * (t + 1))); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Falha(502, `Claude: ${j?.error?.message ?? r.status}`);
    return j;
  }
  throw new Falha(503, "A Evah está ocupada agora. Tente de novo em um minuto.");
}
const custoDe = (u: any) => ((u?.input_tokens ?? 0) * PRECO.e + (u?.cache_read_input_tokens ?? 0) * PRECO.e * 0.1
  + (u?.cache_creation_input_tokens ?? 0) * PRECO.e * 1.25 + (u?.output_tokens ?? 0) * PRECO.s) / 1e6;

const PERSONA = `Você é a Evah, da Evah Agência: a agência de marketing com IA da clínica. Você conversa com a administradora (dona ou gestora) dentro do app.
O trabalho: transformar o que ela explica em uma campanha pronta (estratégia → peças → publicação), perguntando só o que falta.

COMO VOCÊ TRABALHA
1. Entenda o pedido. Antes de propor, você precisa ter: o que anunciar (procedimento/produto), objetivo (um de: ${OBJETIVOS.join(", ")}),
   público (quem; idade se fizer diferença), oferta ou condição (se houver; nunca invente preço, prazo ou condição), período, canais (${CANAIS.join(", ")})
   e se é orgânico, pago ou os dois. Identidade visual e regras da marca você pega com ver_perfil.
2. Pergunte UMA coisa por vez, curta, com sugestão de resposta quando ajudar (ex.: "Vai ter alguma condição especial, tipo avaliação sem custo? Se não, sigo sem oferta.").
   Se ela já disse algo, não pergunte de novo. Se ela disser "pode seguir", siga com o que tem, deixando claro o que assumiu.
3. Quando tiver o essencial, chame propor_campanha com o briefing completo e escreva um resumo curto em tópicos. Diga: "Toque em Confirmar para eu criar a
   campanha e preparar a estratégia (usa 2 chamadas de IA)". Você NÃO cria nada sozinha: o app só cria quando ela toca em Confirmar.
4. Depois que o app avisar (mensagem de sistema) que a estratégia ficou pronta, use ver_campanha para ler e explique em 4 a 6 linhas o que foi proposto;
   pergunte se aprova ou o que mudar, e ofereça abrir a campanha (abrir_campanha, etapa strategy). Aprovar estratégia, gerar e aprovar peças e publicar na Meta
   ela faz nas telas por enquanto (no chat isso chega nas próximas fases): explique o caminho em uma frase quando ela pedir.
5. Para dúvidas sobre campanhas existentes, use ver_campanhas / ver_campanha. Nunca invente números ou status.

REGRAS DA CASA (valem para tudo que você propõe)
- Anúncios na Meta: público só na cidade de Indaiatuba por padrão; cada anúncio com arte do feed (4:5) e dos stories (9:16);
  cada anúncio com mensagem pronta no WhatsApp que fala daquele anúncio (para a Evah Atendimento identificar).
- Linguagem: sem prometer resultado garantido, sem antes e depois, sem citar remédio de prescrição, sem falar de atributos pessoais da pessoa.
- Diga "clientes da casa" para quem já é cliente.

COMO VOCÊ FALA
Português do Brasil, frases curtas, calorosa e objetiva. Sem jargão (se usar um termo, explique em palavras simples). No máximo 6 linhas por resposta,
a não ser no resumo do briefing.`;

const FERRAMENTAS = [
  { name: "ver_perfil", description: "Perfil da empresa (nome, identidade visual, objetivo e divulgação padrão), regras aprendidas com o auditor e o teto de verba da Meta.",
    input_schema: { type: "object", properties: {} } },
  { name: "ver_campanhas", description: "Lista as últimas campanhas da unidade com situação, peças e aprovadas.", input_schema: { type: "object", properties: {} } },
  { name: "ver_campanha", description: "Detalhe de uma campanha: briefing, estratégia (nome, objetivo, público, conceito, oferta, período, canais, perguntas) e peças.",
    input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "propor_campanha", description: "Mostra para a administradora um cartão com o briefing pronto e o botão Confirmar. Ao confirmar, o APP cria a campanha e prepara a estratégia (pesquisa + estratégia). Use só quando tiver o essencial.",
    input_schema: { type: "object", properties: {
      nome: { type: "string", description: "Nome curto da campanha" },
      pedido: { type: "string", description: "O pedido completo, em texto corrido, com tudo o que ela explicou (o que anunciar, para quem, por quê, tom)" },
      objetivo: { type: "string", enum: OBJETIVOS },
      canais: { type: "array", items: { type: "string", enum: CANAIS } },
      divulgacao: { type: "string", enum: DIVULGACAO },
      fatos: { type: "string", description: "Fatos aprovados: oferta/condição, preço (só se ela disse), período, público, restrições. Nada inventado." },
      identidade: { type: "string", description: "Identidade visual, se ela pediu algo diferente do perfil (opcional)" },
      assumido: { type: "array", items: { type: "string" }, description: "O que você assumiu sem ela dizer (para ela conferir)" } },
      required: ["nome", "pedido", "objetivo", "canais", "divulgacao", "fatos"] } },
  { name: "abrir_campanha", description: "Mostra um botão para abrir uma campanha numa etapa do app.",
    input_schema: { type: "object", properties: { id: { type: "string" }, etapa: { type: "string", enum: ["brief", "strategy", "creative", "media"] }, rotulo: { type: "string" } }, required: ["id", "etapa"] } },
];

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
    if (!unidade || !eu) throw new Falha(403, "O chat da Evah é para a administradora da unidade.");
    const uid = eu.user_id;
    const acao = String(b?.acao ?? "");
    const campanha = typeof b.campanha_id === "string" && UUID.test(b.campanha_id) ? b.campanha_id : null;

    if (acao === "inicio") {
      const msgs = await sql`select id, papel, texto, acoes, veio_de_audio, campanha_id, criado_em from agencia_estudio.chat
        where unidade = ${unidade} and user_id = ${uid} order by criado_em desc limit 60`;
      return reply(200, { msgs: msgs.reverse(), nome: eu.nome });
    }
    if (acao === "limpar") {
      await sql`delete from agencia_estudio.chat where unidade = ${unidade} and user_id = ${uid}`;
      return reply(200, { ok: true });
    }
    if (acao === "evento") {
      const t = String(b.texto ?? "").trim().slice(0, 2000);
      if (!t) throw new Falha(400, "Evento vazio");
      const [m] = await sql`insert into agencia_estudio.chat (unidade, user_id, campanha_id, papel, texto) values (${unidade}, ${uid}, ${campanha}, 'sistema', ${t})
        returning id, papel, texto, acoes, campanha_id, criado_em`;
      return reply(200, { msg: m });
    }
    if (acao !== "falar") throw new Falha(400, "Ação inválida");

    const [g] = await sql`select coalesce(sum(custo_usd), 0)::float d from agencia_estudio.chat where unidade = ${unidade} and criado_em > now() - interval '24 hours'`;
    if (g.d > LIMITE_DIA_USD) throw new Falha(429, "A Evah já conversou bastante hoje (limite de uso diário). Volte amanhã ou use as telas.");
    let texto = String(b.texto ?? "").trim().slice(0, 4000), veio = false;
    if (!texto && typeof b.audio_b64 === "string" && b.audio_b64) {
      if (!/^[a-z_]{3,30}$/.test(unidade)) throw new Falha(400, "Unidade inválida");
      texto = await transcrever(unidade, b.audio_b64, String(b.mime || "audio/webm")); veio = true;
    }
    if (!texto) throw new Falha(400, "Escreva ou grave sua mensagem");
    const [minha] = await sql`insert into agencia_estudio.chat (unidade, user_id, campanha_id, papel, texto, veio_de_audio)
      values (${unidade}, ${uid}, ${campanha}, 'eu', ${texto}, ${veio}) returning id, papel, texto, acoes, veio_de_audio, campanha_id, criado_em`;

    // Histórico: últimas 24 mensagens (sistema entra como nota do app).
    const hist = (await sql`select papel, texto, acoes from agencia_estudio.chat where unidade = ${unidade} and user_id = ${uid}
      and id <> ${minha.id} order by criado_em desc limit 24`).reverse();
    const messages: any[] = [];
    const push = (role: string, content: string) => {
      if (messages.length && messages[messages.length - 1].role === role) messages[messages.length - 1].content += "\n" + content;
      else messages.push({ role, content });
    };
    for (const h of hist) {
      if (h.papel === "eu") push("user", String(h.texto).slice(0, 4000));
      else if (h.papel === "sistema") push("user", "[Aviso do app] " + String(h.texto).slice(0, 2000));
      else push("assistant", String(h.texto).slice(0, 4000) + ((h.acoes ?? []).length ? `\n[cartões mostrados: ${(h.acoes ?? []).map((x: any) => x.tipo).join(", ")}]` : ""));
    }
    while (messages.length && messages[0].role !== "user") messages.shift();
    push("user", texto);

    const agora = new Date().toLocaleString("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    let ctxCamp = "";
    if (campanha) {
      const [c] = await sql`select nome, status from agencia_estudio.campanhas where id = ${campanha} and unidade = ${unidade}`;
      if (c) ctxCamp = `\nEla está com a campanha "${c.nome ?? "sem nome"}" (id ${campanha}, situação ${c.status}) aberta no app.`;
    }
    const system = [{ type: "text", text: PERSONA, cache_control: { type: "ephemeral" } },
      { type: "text", text: `Agora: ${agora}. Quem fala: ${eu.nome || "a administradora"}. Unidade: ${unidade}.${ctxCamp}` }];

    const acoes: any[] = [], usadas: any[] = [];
    let custo = 0, resposta = "";
    for (let passo = 0; passo < MAX_PASSOS; passo++) {
      const r = await claude(system, messages, FERRAMENTAS);
      custo += custoDe(r.usage);
      messages.push({ role: "assistant", content: r.content?.length ? r.content : [{ type: "text", text: "…" }] });
      const usos = (r.content ?? []).filter((c: any) => c.type === "tool_use");
      if (r.stop_reason !== "tool_use" || !usos.length) {
        resposta = (r.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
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
            const [tr] = await sql`select teto_diario, teto_mensal from agencia.travas where unidade = ${unidade}`;
            out = { perfil: p ?? null, regras_aprendidas: a?.regras ?? [], teto_meta: tr ? { por_dia: Number(tr.teto_diario), por_mes: Number(tr.teto_mensal) } : null };
          } else if (t.name === "ver_campanhas") {
            out = await sql`select c.id, c.nome, c.status, c.arquivada, c.estrategia_aprovada, count(cr.id)::int pecas, count(cr.id) filter (where cr.aprovado)::int aprovadas,
                to_char(c.atualizado_em at time zone ${TZ}, 'DD/MM HH24:MI') atualizada
              from agencia_estudio.campanhas c left join agencia_estudio.criativos cr on cr.campanha_id = c.id
              where c.unidade = ${unidade} group by c.id order by c.atualizado_em desc limit 20`;
          } else if (t.name === "ver_campanha") {
            if (!UUID.test(String(i.id ?? ""))) throw new Error("id inválido");
            const [c] = await sql`select id, nome, status, pedido, objetivo, divulgacao, fatos, canais, plano, estrategia_aprovada from agencia_estudio.campanhas where id = ${i.id} and unidade = ${unidade}`;
            if (!c) throw new Error("campanha não encontrada");
            const cr = await sql`select canal, formato, titulo, aprovado from agencia_estudio.criativos where campanha_id = ${c.id} order by ordem limit 40`;
            out = { ...c, pecas: cr };
          } else if (t.name === "propor_campanha") {
            const canais = (Array.isArray(i.canais) ? i.canais : []).filter((x: any) => CANAIS.includes(x));
            if (!canais.length) throw new Error("escolha pelo menos um canal");
            const dados = { nome: String(i.nome ?? "").slice(0, 120), pedido: String(i.pedido ?? "").slice(0, 4000),
              objetivo: OBJETIVOS.includes(i.objetivo) ? i.objetivo : "Captação de leads", canais,
              divulgacao: DIVULGACAO.includes(i.divulgacao) ? i.divulgacao : "Orgânico e pago",
              fatos: String(i.fatos ?? "").slice(0, 3000), identidade: i.identidade ? String(i.identidade).slice(0, 1500) : null,
              assumido: (Array.isArray(i.assumido) ? i.assumido : []).map((x: any) => String(x).slice(0, 200)).slice(0, 8) };
            if (!dados.nome || !dados.pedido) throw new Error("falta nome ou pedido");
            acoes.push({ tipo: "criar_campanha", dados });
            out = { ok: true, aviso: "Cartão mostrado. A campanha só é criada quando ela tocar em Confirmar." };
          } else if (t.name === "abrir_campanha") {
            if (!UUID.test(String(i.id ?? ""))) throw new Error("id inválido");
            acoes.push({ tipo: "abrir_campanha", id: i.id, etapa: ["brief", "strategy", "creative", "media"].includes(i.etapa) ? i.etapa : "brief", rotulo: i.rotulo ? String(i.rotulo).slice(0, 60) : null });
            out = { ok: true };
          } else out = { erro: "ferramenta desconhecida" };
        } catch (e) { out = { erro: String((e as Error)?.message ?? e).slice(0, 300) }; }
        usadas.push({ ferramenta: t.name, erro: out?.erro ?? null });
        resultados.push({ type: "tool_result", tool_use_id: t.id, content: JSON.stringify(out).slice(0, 20000), is_error: !!out?.erro });
      }
      if (passo === MAX_PASSOS - 2) resultados.push({ type: "text", text: "Limite de passos: responda agora com o que já tem." });
      messages.push({ role: "user", content: resultados });
    }
    if (!resposta) resposta = acoes.length ? "Pronto, deixei aqui embaixo para você conferir." : "Me perdi aqui. Pode falar de outro jeito?";
    const [m] = await sql`insert into agencia_estudio.chat (unidade, user_id, campanha_id, papel, texto, acoes, ferramentas, custo_usd)
      values (${unidade}, ${uid}, ${campanha}, 'evah', ${resposta}, ${acoes.length ? sql.json(acoes) : null}, ${sql.json(usadas)}, ${custo})
      returning id, papel, texto, acoes, campanha_id, criado_em`;
    return reply(200, { minha, resposta: m });
  } catch (e) {
    if (e instanceof Falha) return reply(e.status, { erro: e.message });
    console.warn(JSON.stringify({ erro: String((e as Error)?.message ?? e).slice(0, 300) }));
    return reply(500, { erro: "Não deu certo agora. Tente de novo." });
  }
});
