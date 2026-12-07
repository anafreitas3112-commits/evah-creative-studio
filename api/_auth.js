// Fase 1: confere o login do Agência antes de qualquer chamada à OpenAI.
// Fase 3: registra cada uso da IA em agencia_estudio.uso_ia (quem, unidade, campanha, ação,
// modelo, tempo, tokens e imagens).
// Arquivo com "_" no início: a Vercel não o publica como rota, só como módulo.
// A conferência é feita pela função agencia-conta (ação "eu"): token válido, pessoa ativa,
// acesso ativo ao Agência na unidade pedida. Sem cache, para que desativar alguém corte o acesso na hora.
const { AsyncLocalStorage } = require("node:async_hooks");
const BASE = "https://zqdyytelznxaceadtooh.supabase.co";
const KEY = "sb_publishable_TCz4U5qlzz1Sj64a9q2P8g_pXUKKs5s"; // pública por natureza
const als = new AsyncLocalStorage();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9_]{1,60}$/;

async function exigirLogin(req, res) {
  const auth = req.headers.authorization || "";
  if (!/^Bearer [^\s]+$/.test(auth) || auth.length > 4096) {
    res.status(401).json({ error: "Entre novamente no Agência." });
    return null;
  }
  const un = String(req.headers["x-evah-unidade"] || "");
  let r, j;
  try {
    r = await fetch(BASE + "/functions/v1/agencia-conta", {
      method: "POST",
      headers: { apikey: KEY, Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ acao: "eu", ...(SLUG.test(un) ? { unidade: un } : {}) }),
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
  const ctx = als.getStore();
  if (ctx) { ctx.conta = j; ctx.auth = auth; }
  return j;
}

// fetch que, dentro de uma chamada medida, soma tokens, imagens e o modelo das respostas da OpenAI.
async function fetchIA(url, opcoes) {
  const r = await fetch(url, opcoes);
  const ctx = als.getStore();
  if (ctx && String(url).includes("/functions/v1/agencia-texto")) {
    ctx.chamadas++;
    try { const j = await r.clone().json(); ctx.tokens_entrada += j.uso?.input_tokens || 0; ctx.tokens_saida += j.uso?.output_tokens || 0; if (j.modelo) ctx.modelo = j.modelo; } catch {}
  }
  if (ctx && String(url).startsWith("https://api.openai.com/")) {
    ctx.chamadas++;
    try {
      const j = await r.clone().json();
      const u = j.usage || {};
      ctx.tokens_entrada += u.input_tokens || u.prompt_tokens || 0;
      ctx.tokens_saida += u.output_tokens || u.completion_tokens || 0;
      if (Array.isArray(j.data)) ctx.imagens += j.data.length;
      if (j.model) ctx.modelo = j.model;
    } catch {}
  }
  return r;
}

// Envolve uma rota: mede a chamada e, se a OpenAI foi usada, grava o uso antes de responder.
function comUso(rota, acaoDe) {
  return async (req, res) => {
    const ctx = { inicio: Date.now(), chamadas: 0, tokens_entrada: 0, tokens_saida: 0, imagens: 0, modelo: null, conta: null, auth: null };
    let pendente = null;
    const jsonOriginal = res.json.bind(res);
    res.json = (corpo) => {
      if (ctx.conta && ctx.chamadas > 0 && !pendente) {
        const sucesso = res.statusCode < 400;
        const camp = String(req.headers["x-evah-campanha"] || "");
        let acao = "desconhecida";
        try { acao = acaoDe(req) || acao; } catch {}
        pendente = fetch(BASE + "/functions/v1/agencia-estudio", {
          method: "POST",
          headers: { apikey: KEY, Authorization: ctx.auth, "Content-Type": "application/json" },
          body: JSON.stringify({
            acao: "registrar_uso", unidade: ctx.conta.unidade, campanha_id: UUID.test(camp) ? camp : null,
            acao_ia: acao, modelo: ctx.modelo, sucesso, erro: sucesso ? null : String(corpo?.error || "").slice(0, 300),
            duracao_ms: Date.now() - ctx.inicio, tokens_entrada: ctx.tokens_entrada, tokens_saida: ctx.tokens_saida, imagens: ctx.imagens,
          }),
          signal: AbortSignal.timeout(5000),
        }).catch(() => {}).then(() => jsonOriginal(corpo));
        return res;
      }
      return jsonOriginal(corpo);
    };
    await als.run(ctx, () => rota(req, res));
    if (pendente) await pendente;
  };
}

module.exports = exigirLogin;
module.exports.fetchIA = fetchIA;
module.exports.comUso = comUso;
module.exports.ctx = () => als.getStore();
module.exports.BASE = BASE;
module.exports.KEY = KEY;
