// agencia-conta: contas do Evah Agência (login próprio, separado do app Evah).
// Exige o token do Supabase Auth (verify_jwt ligado). Tudo é filtrado pela unidade
// de quem está logado, lida de agencia.usuarios; a unidade enviada pela página é ignorada.
//
// Ações (POST {acao, ...}):
//   eu                 -> dados do usuário logado (nome, unidade, papel, trocar_senha)
//   definir_senha      -> {senha} troca a própria senha e libera o acesso
//   equipe_listar      -> (admin) usuários da unidade
//   equipe_cadastrar   -> (admin) {nome, email} cria a conta e devolve a senha provisória
//   equipe_nova_senha  -> (admin) {user_id} gera nova senha provisória
//   equipe_ativo       -> (admin) {user_id, ativo} ativa ou desativa
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

class Falha extends Error { constructor(public status: number, msg: string) { super(msg); } }

// Senha provisória legível: sem letras/números que se confundem (0/O, 1/l/I).
function senhaProvisoria() {
  const letras = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const b = crypto.getRandomValues(new Uint8Array(10));
  return [...b].map((x) => letras[x % letras.length]).join("");
}
function senhaValida(s: unknown): s is string {
  return typeof s === "string" && s.length >= 8 && s.length <= 72 && /[A-Za-z]/.test(s) && /[0-9]/.test(s);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return reply(405, { erro: "Método não permitido" });
  const auth = req.headers.get("Authorization") || "";
  if (!/^Bearer [^\s]+$/.test(auth)) return reply(401, { erro: "Entre novamente." });
  try {
    const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) throw new Falha(503, "Configuração ausente");
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const ag = sb.schema("agencia");

    const { data: u, error: ue } = await sb.auth.getUser(auth.slice(7));
    if (ue || !u.user) throw new Falha(401, "Entre novamente.");
    const { data: eu, error: ee } = await ag.from("usuarios").select("*").eq("user_id", u.user.id).maybeSingle();
    if (ee) throw new Falha(500, "Falha ao ler o cadastro");
    if (!eu || !eu.ativo) throw new Falha(403, "Seu acesso ao Evah Agência não está ativo.");

    const b = await req.json().catch(() => ({}));
    const acao = b?.acao;

    if (acao === "eu") {
      await ag.from("usuarios").update({ ultimo_acesso: new Date().toISOString() }).eq("user_id", eu.user_id);
      return reply(200, { nome: eu.nome, email: eu.email, unidade: eu.unidade, papel: eu.papel, trocar_senha: eu.trocar_senha });
    }

    if (acao === "definir_senha") {
      if (!senhaValida(b.senha)) throw new Falha(400, "A senha precisa ter pelo menos 8 caracteres, com letras e números.");
      const { error } = await sb.auth.admin.updateUserById(eu.user_id, { password: b.senha });
      if (error) throw new Falha(400, "Não foi possível salvar a senha. Tente outra.");
      await ag.from("usuarios").update({ trocar_senha: false, atualizado_em: new Date().toISOString() }).eq("user_id", eu.user_id);
      return reply(200, { ok: true });
    }

    // Daqui para baixo: só admin, e sempre só a própria unidade.
    if (eu.trocar_senha) throw new Falha(403, "Crie sua senha antes de continuar.");
    if (eu.papel !== "admin") throw new Falha(403, "Apenas administradores.");

    async function daUnidade(id: unknown) {
      if (typeof id !== "string") throw new Falha(400, "Usuário inválido");
      const { data } = await ag.from("usuarios").select("*").eq("user_id", id).eq("unidade", eu.unidade).maybeSingle();
      if (!data) throw new Falha(404, "Usuário não encontrado nesta unidade.");
      return data;
    }

    if (acao === "equipe_listar") {
      const { data, error } = await ag.from("usuarios")
        .select("user_id,nome,email,papel,ativo,trocar_senha,criado_em,ultimo_acesso")
        .eq("unidade", eu.unidade).order("nome");
      if (error) throw new Falha(500, "Falha ao listar a equipe");
      return reply(200, { unidade: eu.unidade, usuarios: data });
    }

    if (acao === "equipe_cadastrar") {
      const nome = typeof b.nome === "string" ? b.nome.trim() : "";
      const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
      if (nome.length < 2 || nome.length > 120) throw new Falha(400, "Informe o nome.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Falha(400, "E-mail inválido.");
      const senha = senhaProvisoria();
      const { data: novo, error } = await sb.auth.admin.createUser({ email, password: senha, email_confirm: true, app_metadata: { sistema: "agencia" } });
      if (error || !novo.user) {
        const existe = /already|registered|exists/i.test(error?.message || "");
        throw new Falha(existe ? 409 : 400, existe ? "Este e-mail já tem conta. Use outro e-mail ou peça ao suporte." : "Não foi possível criar a conta.");
      }
      const { error: ie } = await ag.from("usuarios").insert({
        user_id: novo.user.id, unidade: eu.unidade, nome, email, papel: "admin", ativo: true, trocar_senha: true, criado_por: eu.user_id,
      });
      if (ie) { await sb.auth.admin.deleteUser(novo.user.id); throw new Falha(500, "Não foi possível cadastrar."); }
      return reply(200, { user_id: novo.user.id, email, senha_provisoria: senha });
    }

    if (acao === "equipe_nova_senha") {
      const alvo = await daUnidade(b.user_id);
      const senha = senhaProvisoria();
      const { error } = await sb.auth.admin.updateUserById(alvo.user_id, { password: senha });
      if (error) throw new Falha(500, "Não foi possível gerar a senha.");
      await ag.from("usuarios").update({ trocar_senha: true, atualizado_em: new Date().toISOString() }).eq("user_id", alvo.user_id);
      return reply(200, { email: alvo.email, senha_provisoria: senha });
    }

    if (acao === "equipe_ativo") {
      const alvo = await daUnidade(b.user_id);
      if (alvo.user_id === eu.user_id) throw new Falha(400, "Você não pode desativar a si mesmo.");
      const ativo = b.ativo === true;
      // Desativado: o corte é imediato, porque toda chamada (esta função, as APIs e a conexão Meta)
      // confere agencia.usuarios.ativo, mesmo que o token da pessoa ainda não tenha vencido.
      await ag.from("usuarios").update({ ativo, atualizado_em: new Date().toISOString() }).eq("user_id", alvo.user_id);
      return reply(200, { ok: true, ativo });
    }

    throw new Falha(400, "Ação inválida");
  } catch (e) {
    if (e instanceof Falha) return reply(e.status, { erro: e.message });
    console.warn(JSON.stringify({ erro: String((e as Error)?.message ?? e).slice(0, 200) }));
    return reply(500, { erro: "Falha inesperada" });
  }
});
