// Teste da Fase 1: as APIs de IA só chamam a OpenAI para quem está logado.
// Uso: node testes/teste_apis.js   (Supabase e OpenAI simulados; nada sai da máquina)
const path = require("path");
const api = (n) => require(path.join(__dirname, "..", "api", n));
process.env.OPENAI_API_KEY = "sk-teste";

let conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: false } };
let chamadasOpenAI = 0, supabaseFora = false;
global.fetch = async (url, op) => {
  if (url.includes("/functions/v1/agencia-conta")) {
    if (supabaseFora) throw new Error("rede");
    if (op.headers.Authorization !== "Bearer BOM") return resposta(401, { erro: "Entre novamente." });
    return resposta(conta.status, conta.corpo);
  }
  if (url.startsWith("https://api.openai.com/")) {
    chamadasOpenAI++;
    const texto = url.includes("responses") ? JSON.stringify(saidaOpenAI) : "";
    return resposta(200, { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: textoSaida, annotations: [{ type: "url_citation", url: "https://ex.com", title: "Ex" }] }] }] });
  }
  throw new Error("URL inesperada: " + url);
};
let saidaOpenAI = {}, textoSaida = "Legenda revisada";
function resposta(status, corpo) { return { ok: status >= 200 && status < 300, status, json: async () => corpo }; }
function chamar(mod, { auth, body, method = "POST" } = {}) {
  return new Promise(async (ok) => {
    const res = { code: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; },
      json(b) { ok({ code: this.code, body: b }); return this; }, end() { ok({ code: this.code }); return this; } };
    await mod({ method, headers: auth ? { authorization: auth } : {}, body }, res);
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
  conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: false } };
  return r.code === 403 && /não tem acesso/.test(r.body.error) && chamadasOpenAI === n;
});
caso("senha provisória ainda não trocada: bloqueia", async () => {
  conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: true } };
  const n = chamadasOpenAI, r = await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine });
  conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: false } };
  return r.code === 403 && chamadasOpenAI === n;
});
caso("Supabase fora do ar: 503 sem chamar a OpenAI (falha fechada)", async () => {
  supabaseFora = true; const n = chamadasOpenAI, r = await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine }); supabaseFora = false;
  return r.code === 503 && chamadasOpenAI === n;
});
caso("Supabase com erro 500: 503 sem chamar a OpenAI", async () => {
  conta = { status: 500, corpo: {} }; const n = chamadasOpenAI, r = await chamar(refine(), { auth: "Bearer BOM", body: corpoRefine });
  conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: false } };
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

(async () => {
  let falhas = 0;
  for (const [n, f] of casos) {
    let ok = false; try { ok = await f(); } catch (e) { console.log("   erro:", e.message); }
    console.log((ok ? "ok      " : "FALHOU  ") + n); if (!ok) falhas++;
  }
  console.log(`\n${casos.length - falhas}/${casos.length} cenários ok`);
  process.exit(falhas ? 1 : 0);
})();
