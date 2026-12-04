// agencia-conta: contas e equipe do Evah Agência.
// Uma conta (Supabase Auth) por pessoa; permissões em contas.acessos por sistema/unidade/papel.
// Exige o token do Supabase Auth. A unidade pedida pela página só vale se a pessoa tiver
// acesso a ela (papel rede = todas). Lê e grava o banco por conexão direta (schema contas
// não é exposto na API REST).
//
// Ações (POST {acao, unidade?, ...}):
//   eu                -> nome, e-mail, trocar_senha, papel na unidade e unidades disponíveis
//   definir_senha     -> {senha} primeiro acesso (senha provisória)
//   alterar_senha     -> {senha_atual, senha} troca voluntária
//   equipe_listar     -> (admin/rede) pessoas com acesso ao Agência na unidade
//   equipe_cadastrar  -> (admin/rede) {nome, email, papel} cria a conta com senha provisória
//                        ou, se a pessoa já tem conta, só adiciona o acesso
//   equipe_nova_senha -> (admin/rede) {user_id} gera nova senha provisória
//   equipe_ativo      -> (admin/rede) {user_id, ativo} liga/desliga o acesso ao Agência nesta unidade
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import postgres from "npm:postgres@3.4.4";

const SISTEMA = "agencia";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
class Falha extends Error { constructor(public status: number, msg: string) { super(msg); } }

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, idle_timeout: 5, max_lifetime: 60, connect_timeout: 10 });
const admin = createClient(URL_SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const publico = createClient(URL_SB, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });

function senhaProvisoria() {
  const letras = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem 0/O, 1/l/I
  return [...crypto.getRandomValues(new Uint8Array(10))].map((x) => letras[x % letras.length]).join("");
}
function exigirSenhaBoa(s: unknown): asserts s is string {
  if (typeof s !== "string" || s.length < 8 || s.length > 72 || !/[A-Za-z]/.test(s) || !/[0-9]/.test(s))
    throw new Falha(400, "A senha precisa ter pelo menos 8 caracteres, com letras e números.");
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
    const acessos = await sql`
      select a.unidade, a.papel from contas.acessos a
      left join contas.unidades un on un.slug = a.unidade
      where a.user_id = ${eu.user_id} and a.sistema = ${SISTEMA} and a.ativo and (a.unidade is null or un.ativo)`;
    if (!acessos.length) throw new Falha(403, "Você não tem acesso ao Evah Agência.");
    const ehRede = acessos.some((a) => a.papel === "rede");
    const unidades = ehRede
      ? await sql`select slug, nome from contas.unidades where ativo order by nome`
      : await sql`select slug, nome from contas.unidades where slug in ${sql(acessos.map((a) => a.unidade))} order by nome`;

    const b = await req.json().catch(() => ({}));
    const acao = b?.acao;
    // Unidade de trabalho: a pedida, se a pessoa tiver acesso; senão a primeira disponível.
    const unidade: string | null = unidades.some((x) => x.slug === b?.unidade) ? b.unidade : (unidades[0]?.slug ?? null);
    const papel: string = ehRede ? "rede" : (acessos.find((a) => a.unidade === unidade)?.papel ?? "equipe");

    if (acao === "eu") {
      await sql`update contas.pessoas set ultimo_acesso = now() where user_id = ${eu.user_id}`;
      return reply(200, { nome: eu.nome, email: eu.email, trocar_senha: eu.trocar_senha, unidade, papel, unidades });
    }

    if (acao === "definir_senha") {
      if (!eu.trocar_senha) throw new Falha(400, "Use a opção Alterar senha.");
      exigirSenhaBoa(b.senha);
      const { error } = await admin.auth.admin.updateUserById(eu.user_id, { password: b.senha });
      if (error) throw new Falha(400, "Não foi possível salvar a senha. Tente outra.");
      await sql`update contas.pessoas set trocar_senha = false, atualizado_em = now() where user_id = ${eu.user_id}`;
      return reply(200, { ok: true });
    }

    if (acao === "alterar_senha") {
      if (typeof b.senha_atual !== "string" || !b.senha_atual) throw new Falha(400, "Informe a senha atual.");
      exigirSenhaBoa(b.senha);
      const { error: le } = await publico.auth.signInWithPassword({ email: u.user.email!, password: b.senha_atual });
      if (le) throw new Falha(400, "A senha atual está incorreta.");
      const { error } = await admin.auth.admin.updateUserById(eu.user_id, { password: b.senha });
      if (error) throw new Falha(400, "Não foi possível salvar a senha. Tente outra.");
      await sql`update contas.pessoas set trocar_senha = false, atualizado_em = now() where user_id = ${eu.user_id}`;
      return reply(200, { ok: true });
    }

    // Daqui para baixo: gestão de equipe (admin da unidade ou rede).
    if (eu.trocar_senha) throw new Falha(403, "Crie sua senha antes de continuar.");
    if (!unidade || (papel !== "admin" && papel !== "rede")) throw new Falha(403, "Apenas administradores.");

    // Alguém de fora da rede não pode mexer na senha de quem tem acesso a outras unidades
    // ou sistemas (a senha é a mesma em todos): nesses casos, só a rede.
    async function alvoDaUnidade(id: unknown, paraSenha: boolean) {
      if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) throw new Falha(400, "Usuário inválido");
      if (id === eu.user_id) throw new Falha(400, "Para a sua própria conta, use Alterar senha.");
      const [p] = await sql`select pe.* from contas.pessoas pe join contas.acessos a on a.user_id = pe.user_id
        where pe.user_id = ${id} and a.sistema = ${SISTEMA} and a.unidade = ${unidade}`;
      if (!p) throw new Falha(404, "Pessoa não encontrada nesta unidade.");
      if (papel !== "rede") {
        const [fora] = paraSenha
          ? await sql`select 1 from contas.acessos where user_id = ${id}
              and (papel = 'rede' or unidade is distinct from ${unidade} or sistema <> ${SISTEMA}) limit 1`
          : await sql`select 1 from contas.acessos where user_id = ${id} and papel = 'rede' limit 1`;
        if (fora) throw new Falha(403, paraSenha
          ? "Esta pessoa usa a mesma senha em outras unidades ou sistemas. Peça à gestão da rede."
          : "Esta pessoa é da gestão da rede.");
      }
      return p;
    }

    if (acao === "equipe_listar") {
      const pessoas = await sql`
        select pe.user_id, pe.nome, pe.email, pe.trocar_senha, pe.ultimo_acesso,
               pe.ativo and a.ativo as ativo, a.papel
        from contas.acessos a join contas.pessoas pe on pe.user_id = a.user_id
        where a.sistema = ${SISTEMA} and a.unidade = ${unidade}
        order by pe.nome`;
      const [un] = await sql`select nome from contas.unidades where slug = ${unidade}`;
      return reply(200, { unidade, unidade_nome: un?.nome ?? unidade, papel, pessoas });
    }

    if (acao === "equipe_cadastrar") {
      const nome = typeof b.nome === "string" ? b.nome.trim() : "";
      const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
      const novoPapel = b.papel === "equipe" ? "equipe" : "admin";
      if (nome.length < 2 || nome.length > 120) throw new Falha(400, "Informe o nome.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Falha(400, "E-mail inválido.");

      const [existe] = await sql`select user_id from contas.pessoas where lower(email) = ${email}`;
      if (existe) {
        const [ja] = await sql`select 1 from contas.acessos where user_id = ${existe.user_id} and sistema = ${SISTEMA} and unidade = ${unidade}`;
        if (ja) throw new Falha(409, "Esta pessoa já tem acesso nesta unidade.");
        await sql`insert into contas.acessos (user_id, sistema, unidade, papel, criado_por) values (${existe.user_id}, ${SISTEMA}, ${unidade}, ${novoPapel}, ${eu.user_id})`;
        return reply(200, { email, ja_tinha_conta: true });
      }
      const senha = senhaProvisoria();
      const { data: novo, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
      if (error || !novo.user) {
        const ocupado = /already|registered|exists/i.test(error?.message || "");
        throw new Falha(ocupado ? 409 : 400, ocupado ? "Este e-mail já é usado por outro sistema. Fale com a gestão da rede." : "Não foi possível criar a conta.");
      }
      try {
        await sql.begin(async (t) => {
          await t`insert into contas.pessoas (user_id, nome, email, trocar_senha, criado_por) values (${novo.user.id}, ${nome}, ${email}, true, ${eu.user_id})`;
          await t`insert into contas.acessos (user_id, sistema, unidade, papel, criado_por) values (${novo.user.id}, ${SISTEMA}, ${unidade}, ${novoPapel}, ${eu.user_id})`;
        });
      } catch (e) {
        await admin.auth.admin.deleteUser(novo.user.id);
        throw e;
      }
      return reply(200, { email, senha_provisoria: senha });
    }

    if (acao === "equipe_nova_senha") {
      const alvo = await alvoDaUnidade(b.user_id, true);
      const senha = senhaProvisoria();
      const { error } = await admin.auth.admin.updateUserById(alvo.user_id, { password: senha });
      if (error) throw new Falha(500, "Não foi possível gerar a senha.");
      await sql`update contas.pessoas set trocar_senha = true, atualizado_em = now() where user_id = ${alvo.user_id}`;
      return reply(200, { email: alvo.email, senha_provisoria: senha });
    }

    if (acao === "equipe_ativo") {
      const alvo = await alvoDaUnidade(b.user_id, false);
      const ativo = b.ativo === true;
      // O corte é imediato: toda chamada confere contas.acessos, mesmo com o token ainda válido.
      await sql`update contas.acessos set ativo = ${ativo}, atualizado_em = now()
        where user_id = ${alvo.user_id} and sistema = ${SISTEMA} and unidade = ${unidade}`;
      return reply(200, { ok: true, ativo });
    }

    throw new Falha(400, "Ação inválida");
  } catch (e) {
    if (e instanceof Falha) return reply(e.status, { erro: e.message });
    console.warn(JSON.stringify({ erro: String((e as Error)?.message ?? e).slice(0, 300) }));
    return reply(500, { erro: "Falha inesperada" });
  }
});
