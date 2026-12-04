// agencia-meta-gateway (versão 3, Fase 4): conexão Meta por unidade, somente leitura.
// Sem conta ou unidade fixas no código: a conta vem de agencia_estudio.meta_contas (a principal ativa
// da unidade pedida) e o token vem de onde a conta indica:
//   origem 'evah'    -> cofre da Evah, pela clínica (dash.get_meta_token), conferindo que a conta é da clínica
//   origem 'propria' -> segredo próprio do Agência no cofre (nome começando com agencia_meta_)
// Quem pode: admin da unidade ou gestão da rede (contas.acessos, sistema agencia), com a senha própria criada.
// Sem unidade no pedido (página antiga): usa a única unidade com conta Meta a que a pessoa tem acesso; se houver mais de uma, pede a unidade.
// Versões anteriores (v1, v2) estão no histórico do repositório.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import postgres from "npm:postgres@3.4.4";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, idle_timeout: 5, max_lifetime: 60, connect_timeout: 10 });
const GRAPH = "https://graph.facebook.com/v25.0";
const reply = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  const auth = req.headers.get("Authorization") || "";
  if (!/^Bearer [^\s]+$/.test(auth)) return reply(401, { error: "unauthenticated" });
  try {
    const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return reply(503, { error: "configuration" });
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: user, error: ue } = await sb.auth.getUser(auth.slice(7));
    if (ue || !user.user) return reply(401, { error: "unauthenticated" });

    const b = await req.json().catch(() => ({}));
    let unidade = typeof b?.unidade === "string" && /^[a-z0-9_]{1,60}$/.test(b.unidade) ? b.unidade : "";
    if (!unidade) {
      const possiveis = await sql`select distinct m.unidade from agencia_estudio.meta_contas m
        join contas.acessos a on a.user_id = ${user.user.id} and a.sistema = 'agencia' and a.ativo
          and ((a.papel = 'admin' and a.unidade = m.unidade) or a.papel = 'rede')
        where m.ativo`;
      if (possiveis.length !== 1) return reply(400, { error: "unidade_obrigatoria" });
      unidade = possiveis[0].unidade;
    }

    const [ok] = await sql`select 1 from contas.pessoas pe join contas.acessos a on a.user_id = pe.user_id
      join contas.unidades un on un.slug = ${unidade} and un.ativo
      where pe.user_id = ${user.user.id} and pe.ativo and not pe.trocar_senha and a.ativo and a.sistema = 'agencia'
        and ((a.papel = 'admin' and a.unidade = ${unidade}) or a.papel = 'rede') limit 1`;
    if (!ok) return reply(403, { error: "forbidden" });

    const [conta] = await sql`select conta_id, nome, origem, evah_unidade, segredo from agencia_estudio.meta_contas
      where unidade = ${unidade} and ativo order by principal desc, id limit 1`;
    if (!conta) return reply(404, { error: "sem_conta_meta" });

    let token: string | null = null;
    if (conta.origem === "evah") {
      const [c] = await sql`select dash.get_meta_token(c."locationID") as t, c.ad_account_ids from public.clinicas c where c.shcema = ${conta.evah_unidade}`;
      if (!c?.ad_account_ids?.includes(conta.conta_id)) return reply(403, { error: "account_not_authorized" });
      token = c.t;
    } else if (typeof conta.segredo === "string" && conta.segredo.startsWith("agencia_meta_")) {
      const [s] = await sql`select decrypted_secret as t from vault.decrypted_secrets where name = ${conta.segredo}`;
      token = s?.t ?? null;
    }
    if (typeof token !== "string" || !token) return reply(503, { error: "credential_unavailable" });

    async function graph(path: string, fields: string) {
      const u = new URL(GRAPH + "/" + path); u.searchParams.set("fields", fields);
      const r = await fetch(u, { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10000) });
      const j = await r.json(); if (!r.ok || j.error) throw Error("meta_read_failed"); return j;
    }
    const a = await graph("act_" + conta.conta_id, "id,name,account_status,currency");
    if (a.id !== "act_" + conta.conta_id) return reply(502, { error: "account_mismatch" });
    const permissions = await Promise.allSettled([graph("me/permissions", "permission,status")]);
    const p0 = permissions[0];
    return reply(200, {
      unit: unidade,
      account: { id: a.id, name: a.name, account_status: a.account_status, currency: a.currency },
      permissions: p0.status === "fulfilled" ? (p0.value.data || []).filter((x: any) => x.status === "granted").map((x: any) => x.permission) : null,
      readOnly: true, publishingEnabled: false,
    });
  } catch { return reply(502, { error: "gateway_read_failed" }); }
});
