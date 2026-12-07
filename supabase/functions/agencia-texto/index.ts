// agencia-texto (07/12/2026, Ana): motor de texto da Evah Agência com Claude Sonnet (a mesma IA da Evah Diretora).
// A API da Agência (Vercel) chama esta função com o login da pessoa para criar e ajustar peças, revisar a arte e conferir a foto.
// Resposta estruturada pela ferramenta "responder" (este modelo não aceita forçar a ferramenta: vai em auto + instrução; se vier texto, lê o JSON). Se esta função falhar, a Agência volta ao modelo anterior.
// POST {unidade, acao, instrucoes, entrada, esquema, imagem?(data URL), max_tokens?}  → {resultado, uso, custo_usd}
// Limite de gasto: US$ 15 por unidade a cada 24 horas (agencia_estudio.ia_texto_uso).
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import postgres from "npm:postgres@3.4.4";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 5, max_lifetime: 60, connect_timeout: 10 });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
class Falha extends Error { constructor(public status: number, msg: string) { super(msg); } }
const SONNET = "claude-sonnet-5-5", PRECO = { e: 2, s: 10 }, LIMITE_DIA_USD = 15;
const ACOES = new Set(["creative", "design", "audit", "foto_texto", "revisao_texto", "lessons", "mensagens", "anuncios_meta", "teste"]);
const chave = () => Deno.env.get("evah_marketing_api_key_claude") || Deno.env.get("evah_consultora_api_key_claud") || "";
const custoDe = (u: any) => ((u?.input_tokens ?? 0) * PRECO.e + (u?.output_tokens ?? 0) * PRECO.s) / 1e6;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply(405, { erro: "Método não permitido" });
  const auth = req.headers.get("Authorization") || "";
  if (!/^Bearer [^\s]+$/.test(auth)) return reply(401, { erro: "Entre novamente." });
  let unidade = "", uid: string | null = null, acao = "";
  try {
    const { data: u, error: ue } = await admin.auth.getUser(auth.slice(7));
    if (ue || !u.user) throw new Falha(401, "Entre novamente.");
    const b = await req.json().catch(() => ({}));
    unidade = typeof b?.unidade === "string" && /^[a-z0-9_]{1,60}$/.test(b.unidade) ? b.unidade : "";
    acao = String(b?.acao ?? "");
    const [eu] = await sql`select pe.user_id from contas.pessoas pe join contas.acessos a on a.user_id = pe.user_id
      join contas.unidades un on un.slug = ${unidade} and un.ativo
      where pe.user_id = ${u.user.id} and pe.ativo and not pe.trocar_senha and a.ativo and a.sistema = 'agencia'
        and (a.unidade = ${unidade} or a.papel = 'rede') limit 1`;
    if (!unidade || !eu) throw new Falha(403, "Sem acesso a esta unidade.");
    uid = eu.user_id;
    if (!ACOES.has(acao)) throw new Falha(400, "Ação inválida");
    if (typeof b.instrucoes !== "string" || !b.instrucoes.trim() || b.instrucoes.length > 60000) throw new Falha(400, "Instruções inválidas");
    if (!b.esquema || typeof b.esquema !== "object") throw new Falha(400, "Esquema inválido");
    const entrada = typeof b.entrada === "string" ? b.entrada : JSON.stringify(b.entrada ?? {});
    if (entrada.length > 200000) throw new Falha(400, "Entrada grande demais");
    const [g] = await sql`select coalesce(sum(custo_usd), 0)::float d from agencia_estudio.ia_texto_uso where unidade = ${unidade} and em > now() - interval '24 hours'`;
    if (g.d > LIMITE_DIA_USD) throw new Falha(429, "Limite diário de uso da IA de texto atingido.");
    const content: any[] = [];
    if (typeof b.imagem === "string" && b.imagem) {
      const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(b.imagem);
      if (!m || b.imagem.length > 6_500_000) throw new Falha(400, "Imagem inválida");
      content.push({ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } });
    }
    content.push({ type: "text", text: entrada });
    const k = chave();
    if (!k) throw new Falha(500, "Chave da Claude não configurada");
    let j: any = null;
    for (let t = 0; t < 3; t++) {
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
        headers: { "x-api-key": k, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: SONNET, max_tokens: Math.min(Number(b.max_tokens) || 3000, 6000),
          system: b.instrucoes + "\n\nEntregue a resposta SEMPRE chamando a ferramenta responder, uma única vez, com todos os campos preenchidos. Não escreva nada fora dela.",
          messages: [{ role: "user", content }],
          tools: [{ name: "responder", description: "Entregue a resposta completa neste formato.", input_schema: b.esquema }],
          tool_choice: { type: "auto" } }),
        signal: AbortSignal.timeout(110000) });
      if (r.status === 429 || r.status === 529 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 1500 * (t + 1))); continue; }
      j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Falha(502, `Claude: ${j?.error?.message ?? r.status}`);
      break;
    }
    if (!j) throw new Falha(503, "IA ocupada agora");
    const uso = j.usage ?? {}, custo = custoDe(uso);
    let ferramenta = (j.content ?? []).find((c: any) => c.type === "tool_use" && c.name === "responder");
    if (!ferramenta) { // sem a ferramenta: tenta ler um JSON no texto
      const t = (j.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
      const m = t.match(/\{[\s\S]*\}/);
      try { if (m) ferramenta = { input: JSON.parse(m[0]) }; } catch { /* segue sem */ }
    }
    await sql`insert into agencia_estudio.ia_texto_uso (unidade, user_id, acao, modelo, tokens_entrada, tokens_saida, custo_usd, ok, erro)
      values (${unidade}, ${uid}, ${acao}, ${j.model ?? SONNET}, ${uso.input_tokens ?? 0}, ${uso.output_tokens ?? 0}, ${custo}, ${!!ferramenta}, ${ferramenta ? null : "sem resposta estruturada"})`;
    if (!ferramenta) throw new Falha(502, "Resposta incompleta");
    return reply(200, { resultado: ferramenta.input, uso: { input_tokens: uso.input_tokens ?? 0, output_tokens: uso.output_tokens ?? 0 }, modelo: j.model ?? SONNET, custo_usd: custo });
  } catch (e) {
    const msg = e instanceof Falha ? e.message : String((e as Error)?.message ?? e).slice(0, 300);
    if (unidade && uid && !(e instanceof Falha && [401, 403, 429].includes(e.status)))
      await sql`insert into agencia_estudio.ia_texto_uso (unidade, user_id, acao, modelo, ok, erro) values (${unidade}, ${uid}, ${acao}, ${SONNET}, false, ${msg.slice(0, 300)})`.catch(() => {});
    if (e instanceof Falha) return reply(e.status, { erro: e.message });
    console.warn(JSON.stringify({ erro: msg }));
    return reply(500, { erro: "Falha inesperada" });
  }
});
