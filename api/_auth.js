// Fase 1: confere o login do Agência antes de qualquer chamada à OpenAI.
// Arquivo com "_" no início: a Vercel não o publica como rota, só como módulo.
// A conferência é feita pela função agencia-conta (ação "eu"): token válido, pessoa ativa,
// acesso ativo ao Agência. Sem cache, para que desativar alguém corte o acesso na hora.
const BASE = "https://zqdyytelznxaceadtooh.supabase.co";
const KEY = "sb_publishable_TCz4U5qlzz1Sj64a9q2P8g_pXUKKs5s"; // pública por natureza

module.exports = async function exigirLogin(req, res) {
  const auth = req.headers.authorization || "";
  if (!/^Bearer [^\s]+$/.test(auth) || auth.length > 4096) {
    res.status(401).json({ error: "Entre novamente no Agência." });
    return null;
  }
  let r, j;
  try {
    r = await fetch(BASE + "/functions/v1/agencia-conta", {
      method: "POST",
      headers: { apikey: KEY, Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ acao: "eu" }),
      signal: AbortSignal.timeout(10000),
    });
    j = await r.json().catch(() => ({}));
  } catch {
    res.status(503).json({ error: "Não foi possível conferir o login. Tente de novo." });
    return null;
  }
  if (r.status === 401) { res.status(401).json({ error: "Sessão expirada. Entre novamente." }); return null; }
  if (r.status === 403) { res.status(403).json({ error: j.erro || "Sem acesso ao Evah Agência." }); return null; }
  if (!r.ok) { res.status(503).json({ error: "Não foi possível conferir o login. Tente de novo." }); return null; }
  if (j.trocar_senha) { res.status(403).json({ error: "Crie sua senha antes de continuar." }); return null; }
  return j;
};
