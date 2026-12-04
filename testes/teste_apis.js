// Teste da Fase 1: as APIs de IA só chamam a OpenAI para quem está logado.
// Uso: node testes/teste_apis.js   (Supabase e OpenAI simulados; nada sai da máquina)
const path = require("path");
const api = (n) => require(path.join(__dirname, "..", "api", n));
process.env.OPENAI_API_KEY = "sk-teste";

let conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: false, unidade: "indaiatuba" } };
let chamadasOpenAI = 0, supabaseFora = false, usos = [];
global.fetch = async (url, op) => {
  if (url.includes("/functions/v1/agencia-conta")) {
    if (supabaseFora) throw new Error("rede");
    if (op.headers.Authorization !== "Bearer BOM") return resposta(401, { erro: "Entre novamente." });
    return resposta(conta.status, conta.corpo);
  }
  if (url.includes("/functions/v1/agencia-estudio")) { usos.push(JSON.parse(op.body)); return resposta(200, { ok: true }); }
  if (url.startsWith("https://api.openai.com/")) {
    chamadasOpenAI++;
    const texto = url.includes("responses") ? JSON.stringify(saidaOpenAI) : "";
    return resposta(200, { model: "modelo-teste", usage: { input_tokens: 100, output_tokens: 20 }, status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: textoSaida, annotations: [{ type: "url_citation", url: "https://ex.com", title: "Ex" }] }] }] });
  }
  throw new Error("URL inesperada: " + url);
};
let saidaOpenAI = {}, textoSaida = "Legenda revisada";
function resposta(status, corpo) { return { ok: status >= 200 && status < 300, status, json: async () => corpo, clone() { return this; } }; }
function chamar(mod, { auth, body, method = "POST", headers = {} } = {}) {
  return new Promise(async (ok) => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; },
      json(b) { ok({ code: this.statusCode, body: b }); return this; }, end() { ok({ code: this.statusCode }); return this; } };
    await mod({ method, headers: { ...(auth ? { authorization: auth } : {}), ...headers }, body }, res);
  });
}

const casos = [];
const caso = (n, f) => casos.push([n, f]);
const refine = () => api("refine-copy.js"), research = () => api("research.js"), agency = () => api("agency.js");
const corpoRefine = { consent: true, copy: "Texto", adjust: ["mais curto"] };

caso("refine-copy sem login: 401 e não chama a OpenAI", async () => {
  const n = chamadasOpenAI, r = await chamar(refine(), { body: corpoRefine });
  return r.code === 401 && chamadasOpenAI === n;
});
caso("research sem login: 401 e não chama a OpenAI", async () => {
  const n = chamadasOpenAI, r = await chamar(research(), { body: { consent: true, brief: { request: "x" } } });
  return r.code === 401 && chamadasOpenAI === n;
});
caso("agency (gerar imagem) sem login: 401 e não chama a OpenAI", async () => {
  const n = chamadasOpenAI, r = await chamar(agency(), { body: { consent: true, action: "image", visual: "foto" } });
  return r.code === 401 && chamadasOpenAI === n;
});
caso("token falso: 401 e não chama a OpenAI", async () => {
  const n = chamadasOpenAI, r = await chamar(refine(), { auth: "Bearer FALSO", body: corpoRefine });
  return r.code === 401 && chamadasOpenAI === n;
});
caso("cabeçalho malformado: 401", async () => (await chamar(refine(), { auth: "Basic abc", body: corpoRefine })).code === 401);
caso("pessoa desativada ou sem acesso (403): bloqueia com o motivo", async () => {
  conta = { status: 403, corpo: { erro: "Você não tem acesso ao Evah Agência." } };
  const n = chamadasOpenAI, r = await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine });
  conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: false, unidade: "indaiatuba" } };
  return r.code === 403 && /não tem acesso/.test(r.body.error) && chamadasOpenAI === n;
});
caso("senha provisória ainda não trocada: bloqueia", async () => {
  conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: true } };
  const n = chamadasOpenAI, r = await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine });
  conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: false, unidade: "indaiatuba" } };
  return r.code === 403 && chamadasOpenAI === n;
});
caso("Supabase fora do ar: 503 sem chamar a OpenAI (falha fechada)", async () => {
  supabaseFora = true; const n = chamadasOpenAI, r = await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine }); supabaseFora = false;
  return r.code === 503 && chamadasOpenAI === n;
});
caso("Supabase com erro 500: 503 sem chamar a OpenAI", async () => {
  conta = { status: 500, corpo: {} }; const n = chamadasOpenAI, r = await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine });
  conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: false, unidade: "indaiatuba" } };
  return r.code === 503 && chamadasOpenAI === n;
});
caso("logado: refine-copy funciona como antes", async () => {
  const r = await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine });
  return r.code === 200 && r.body.copy === "Legenda revisada";
});
caso("logado: research funciona como antes", async () => {
  const r = await chamar(research(), { auth: "Bearer BOM", body: { consent: true, brief: { request: "x" } } });
  return r.code === 200 && r.body.sources.length === 1;
});
caso("logado: agency valida o pedido como antes (pedido inválido = 400)", async () => {
  const r = await chamar(agency(), { auth: "Bearer BOM", body: { consent: false } });
  return r.code === 400;
});
caso("GET /api/agency (estado da configuração) continua aberto e sem custo", async () => {
  const n = chamadasOpenAI, r = await chamar(agency(), { method: "GET" });
  return r.code === 200 && r.body.configured === true && chamadasOpenAI === n;
});
caso("método não permitido continua 405 (sem consultar o login)", async () => (await chamar(refine(), { method: "PUT" })).code === 405);

caso("uso da IA: chamada logada fica registrada com unidade, campanha, ação, modelo e tokens", async () => {
  usos = [];
  const r = await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine, headers: { "x-evah-unidade": "indaiatuba", "x-evah-campanha": "22222222-2222-2222-2222-222222222222" } });
  const u = usos[0] || {};
  return r.code === 200 && usos.length === 1 && u.acao === "registrar_uso" && u.unidade === "indaiatuba" && u.campanha_id === "22222222-2222-2222-2222-222222222222"
    && u.acao_ia === "refine_copy" && u.modelo === "modelo-teste" && u.tokens_entrada === 100 && u.tokens_saida === 20 && u.sucesso === true;
});
caso("uso da IA: sem login não registra nada (e nem chama a OpenAI)", async () => {
  usos = []; const r = await chamar(refine(), { body: corpoRefine });
  return r.code === 401 && usos.length === 0;
});
caso("uso da IA: pedido inválido que não chega na OpenAI não registra", async () => {
  usos = []; const r = await chamar(agency(), { auth: "Bearer BOM", body: { consent: false } });
  return r.code === 400 && usos.length === 0;
});
caso("uso da IA: a ação do agency vem do pedido (pesquisa de referência, imagem…)", async () => {
  usos = []; const r = await chamar(research(), { auth: "Bearer BOM", body: { consent: true, brief: { request: "x" } }, headers: { "x-evah-unidade": "indaiatuba" } });
  return r.code === 200 && usos.length === 1 && usos[0].acao_ia === "research" && usos[0].campanha_id === null;
});
caso("uso da IA: campanha inválida no cabeçalho vira vazio", async () => {
  usos = []; await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine, headers: { "x-evah-campanha": "abc'; drop table" } });
  return usos.length === 1 && usos[0].campanha_id === null;
});

(async () => {
  let falhas = 0;
  for (const [n, f] of casos) {
    let ok = false; try { ok = await f(); } catch (e) { console.log("   erro:", e.message); }
    console.log((ok ? "ok      " : "FALHOU  ") + n); if (!ok) falhas++;
  }
  console.log(`\n${casos.length - falhas}/${casos.length} cenários ok`);
  process.exit(falhas ? 1 : 0);
})();
