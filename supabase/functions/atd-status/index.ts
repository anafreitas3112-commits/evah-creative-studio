// EVAH · Postar no status do WhatsApp (07/12/2026, pedido da Ana).
// Só a gestão (papel admin) posta, sempre com o toque de uma pessoa: nada vai para o status sozinho.
// Usa o comando da Stevo POST {base_url}/send/status (status@broadcast). Quem vê segue a privacidade do celular.
// O número oficial (provedor meta) não posta status.
// POST /functions/v1/atd-status?u=<schema>   header x-sessao (sessão do app daquela unidade)
//   { acao: "status_numeros" }                       → números da unidade que podem postar
//   { acao: "status_postar", id, canais: [slug], legenda? } → posta a peça liberada (equipe_conteudos) nesses números
//   { acao: "status_historico" }                     → últimas postagens
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.4";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2, idle_timeout: 5, max_lifetime: 120, connect_timeout: 10 });
const SB_URL = Deno.env.get("SUPABASE_URL")!, SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BUCKET = "agencia-estudio";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-sessao", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
class Erro extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");

async function existe(sc: string, t: string) {
  const [r] = await sql`select to_regclass(${sc + "." + t}) is not null e`;
  return !!r.e;
}
async function link(caminho: string) {
  const r = await fetch(`${SB_URL}/storage/v1/object/sign/${BUCKET}/${caminho}`, { method: "POST",
    headers: { Authorization: `Bearer ${SB_KEY}`, apikey: SB_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 3600 }) });
  const j: any = await r.json().catch(() => ({}));
  return j?.signedURL ? `${SB_URL}/storage/v1${j.signedURL}` : null;
}
async function numeros(sc: string) {
  if (!(await existe(sc, "atd_canais"))) return [];
  return await sql.unsafe(`select slug, nome, numero, padrao, base_url, api_key_secret from ${sc}.atd_canais
    where ativo and provedor = 'stevo' order by padrao desc, slug`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "método" }, 405);
  try {
    const sc = (new URL(req.url).searchParams.get("u") || "indaiatuba").toLowerCase();
    if (!/^[a-z_]{3,30}$/.test(sc) || !(await existe(sc, "atd_sessoes"))) throw new Erro("Unidade inválida", 404);
    const body = await req.json().catch(() => null);
    if (!body) throw new Erro("JSON inválido");
    const token = req.headers.get("x-sessao") ?? "";
    const [u] = token ? await sql.unsafe(`select u.id, u.nome, u.papel from ${sc}.atd_sessoes s join ${sc}.atd_usuarios u on u.id = s.usuario_id
      where s.token_hash = $1 and s.expira_em > now() and u.ativo`, [await sha(token)]) : [];
    if (!u) return json({ erro: "Sessão expirada. Entre de novo." }, 401);
    if (u.papel !== "admin") return json({ erro: "Só a gestão posta no status." }, 403);
    const a = String(body.acao ?? "");

    if (a === "status_numeros") {
      const ns = await numeros(sc);
      return json({ numeros: ns.map((n: any) => ({ slug: n.slug, nome: n.nome, final: String(n.numero ?? "").slice(-4), padrao: n.padrao })) });
    }
    if (a === "status_historico") {
      const rows = await sql`select p.id, p.conteudo_id, e.titulo, p.canal_slug, right(p.numero, 4) final, p.situacao, p.legenda,
          p.pedido_por_nome, p.criado_em, p.postado_em
        from agencia_estudio.status_posts p left join agencia_estudio.equipe_conteudos e on e.id = p.conteudo_id
        where p.unidade = ${sc} order by p.criado_em desc limit 50`;
      return json({ itens: rows });
    }
    if (a === "status_postar") {
      const id = String(body.id ?? "");
      const canais: string[] = Array.isArray(body.canais) ? body.canais.map(String) : [];
      if (!UUID.test(id) || !canais.length || canais.length > 5) throw new Erro("Escolha a peça e pelo menos um número.");
      const [e] = await sql`select id, titulo, imagem_path from agencia_estudio.equipe_conteudos where id = ${id} and unidade = ${sc} and ativo`;
      if (!e) throw new Erro("Essa peça não está mais liberada", 404);
      if (!e.imagem_path) throw new Erro("Essa peça não tem arte para postar.");
      const legenda = String(body.legenda ?? e.titulo ?? "").trim().slice(0, 700);
      const url = await link(e.imagem_path);
      if (!url) throw new Erro("Não consegui abrir a arte agora. Tente de novo.", 502);
      const ns = await numeros(sc);
      const resultado: any[] = [];
      for (const slug of canais) {
        const n: any = ns.find((x: any) => x.slug === slug);
        if (!n) { resultado.push({ canal: slug, ok: false, erro: "Número não pode postar status" }); continue; }
        const chave = Deno.env.get(n.api_key_secret);
        const [p] = await sql`insert into agencia_estudio.status_posts (conteudo_id, unidade, canal_slug, numero, legenda, situacao, pedido_por, pedido_por_nome)
          values (${id}, ${sc}, ${slug}, ${n.numero}, ${legenda}, 'enviando', ${u.id}, ${u.nome}) returning id`;
        let ok = false, resp: any = null;
        if (!chave) resp = { erro: "chave do número não configurada" };
        else {
          try {
            const r = await fetch(`${String(n.base_url).replace(/\/$/, "")}/send/status`, { method: "POST",
              headers: { apikey: chave, "Content-Type": "application/json" },
              body: JSON.stringify({ type: "image", url, caption: legenda }), signal: AbortSignal.timeout(45000) });
            const t = await r.text();
            try { resp = JSON.parse(t); } catch { resp = { texto: t.slice(0, 500) }; }
            resp = { http: r.status, ...(typeof resp === "object" && resp ? resp : { valor: resp }) };
            ok = r.ok;
          } catch (err) { resp = { erro: String(err).slice(0, 300) }; }
        }
        await sql`update agencia_estudio.status_posts set situacao = ${ok ? "postado" : "falhou"}, resposta = ${sql.json(resp)},
          postado_em = ${ok ? sql`now()` : null} where id = ${p.id}`;
        if (ok) await sql`insert into agencia_estudio.equipe_uso (conteudo_id, unidade, usuario_id, usuario_nome, acao, versao)
          values (${id}, ${sc}, ${u.id}, ${u.nome + " (status " + String(n.numero).slice(-4) + ")"}, 'postei', null)`;
        resultado.push({ canal: slug, final: String(n.numero).slice(-4), ok, erro: ok ? null : (resp?.message || resp?.erro || resp?.error || `HTTP ${resp?.http ?? "?"}`) });
      }
      return json({ ok: resultado.every((r) => r.ok), resultado });
    }
    throw new Erro("Ação desconhecida");
  } catch (e) {
    if (e instanceof Erro) return json({ erro: e.message }, e.status);
    console.error("atd-status", String(e));
    return json({ erro: "Não deu certo agora. Tente de novo." }, 500);
  }
});
