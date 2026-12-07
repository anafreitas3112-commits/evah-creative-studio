// Teste da Fase 1: as APIs de IA só chamam a OpenAI para quem está logado.
// Uso: node testes/teste_apis.js   (Supabase e OpenAI simulados; nada sai da máquina)
const path = require("path");
const api = (n) => require(path.join(__dirname, "..", "api", n));
process.env.OPENAI_API_KEY = "sk-teste";

let conta = { status: 200, corpo: { nome: "T", papel: "admin", trocar_senha: false, unidade: "indaiatuba" } };
let chamadasOpenAI = 0, supabaseFora = false, usos = [], pedidosMeta = [], metaStatus = 200;
global.fetch = async (url, op) => {
  if (url.includes("/functions/v1/agencia-conta")) {
    if (supabaseFora) throw new Error("rede");
    if (op.headers.Authorization !== "Bearer BOM") return resposta(401, { erro: "Entre novamente." });
    return resposta(conta.status, conta.corpo);
  }
  if (url.includes("/functions/v1/agencia-meta-gateway")) { pedidosMeta.push(JSON.parse(op.body)); return resposta(metaStatus, metaStatus === 200 ? { account: { id: "act_1", name: "C", account_status: 1, currency: "BRL" }, permissions: [] } : { error: "x" }); }
  if (url.includes("/functions/v1/agencia-texto")) { pedidosClaude.push(JSON.parse(op.body)); if (claudeFora) return resposta(503, { erro: "IA ocupada agora" }); return resposta(200, { resultado: claudeSaida, uso: { input_tokens: 50, output_tokens: 10 }, modelo: "claude-sonnet-5-5", custo_usd: 0.0002 }); }
  if (url.includes("/functions/v1/agencia-estudio")) { usos.push(JSON.parse(op.body)); return resposta(200, { ok: true }); }
  if (url.startsWith("https://api.openai.com/")) {
    chamadasOpenAI++;
    const texto = url.includes("responses") ? JSON.stringify(saidaOpenAI) : "";
    return resposta(200, { model: "modelo-teste", usage: { input_tokens: 100, output_tokens: 20 }, status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: filaIA.length ? JSON.stringify(filaIA.shift()) : textoSaida, annotations: [{ type: "url_citation", url: "https://ex.com", title: "Ex" }] }] }] });
  }
  throw new Error("URL inesperada: " + url);
};
let pedidosClaude = [], claudeFora = true, claudeSaida = {}; // os casos antigos simulam a Claude fora (segue no modelo anterior)
let saidaOpenAI = {}, textoSaida = "Legenda revisada", filaIA = [];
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

const LAYOUT_OK = { style: "overlay", headline: "Comece hoje", subheadline: "Avaliação", cta: "Agende", background: "#173b34", foreground: "#ffffff", accent: "#e0b04c" };
const criativo = (o = {}) => ({ headline: "Comece hoje", subheadline: "Avaliação", cta: "Agende", copy: "Legenda", visual: "foto", format: "Feed", channel: "Instagram", layout: LAYOUT_OK, notes: "", ...o });
const pedidoCriativo = { consent: true, action: "creative", channel: "Instagram", format: "Feed", brief: {}, plan: {} };
caso("criativo: resposta certa de primeira usa uma chamada só", async () => {
  filaIA = [criativo()]; const n = chamadasOpenAI, r = await chamar(agency(), { auth: "Bearer BOM", body: pedidoCriativo });
  return r.code === 200 && chamadasOpenAI - n === 1 && r.body.result.channel === "Instagram";
});
caso("criativo: canal e formato escritos de outro jeito não derrubam mais (usa os pedidos)", async () => {
  filaIA = [criativo({ channel: "Instagram Feed", format: "feed" })]; const n = chamadasOpenAI, r = await chamar(agency(), { auth: "Bearer BOM", body: pedidoCriativo });
  return r.code === 200 && chamadasOpenAI - n === 1 && r.body.result.channel === "Instagram" && r.body.result.format === "Feed";
});
caso("criativo: layout inválido na 1ª e certo na 2ª passa na segunda tentativa", async () => {
  filaIA = [criativo({ layout: { ...LAYOUT_OK, background: "verde" } }), criativo()]; const n = chamadasOpenAI, r = await chamar(agency(), { auth: "Bearer BOM", body: pedidoCriativo });
  return r.code === 200 && chamadasOpenAI - n === 2;
});
caso("criativo: legenda vazia duas vezes dá erro com o motivo e para na 2ª tentativa", async () => {
  filaIA = [criativo({ copy: " " }), criativo({ copy: "" })]; const n = chamadasOpenAI, r = await chamar(agency(), { auth: "Bearer BOM", body: pedidoCriativo });
  return r.code === 502 && /Entrega inconsistente: legenda vazia/.test(r.body.error) && chamadasOpenAI - n === 2;
});
caso("criativo: layout inválido duas vezes informa o motivo", async () => {
  filaIA = [criativo({ layout: { ...LAYOUT_OK, accent: "#zzz" } }), criativo({ layout: { ...LAYOUT_OK, headline: "x".repeat(150) } })];
  const r = await chamar(agency(), { auth: "Bearer BOM", body: pedidoCriativo });
  return r.code === 502 && /layout inválido/.test(r.body.error);
});
caso("criativo: as duas tentativas ficam somadas num único registro de uso", async () => {
  usos = []; filaIA = [criativo({ copy: "" }), criativo()];
  const r = await chamar(agency(), { auth: "Bearer BOM", body: pedidoCriativo, headers: { "x-evah-unidade": "indaiatuba" } });
  return r.code === 200 && usos.length === 1 && usos[0].acao_ia === "creative" && usos[0].tokens_entrada === 200 && usos[0].sucesso === true;
});

const meta = () => api("meta-connection.js");
caso("Meta: repassa a unidade em uso para o gateway", async () => {
  pedidosMeta = []; metaStatus = 200;
  const r = await chamar(meta(), { auth: "Bearer BOM", body: {}, headers: { "x-evah-unidade": "itu" } });
  return r.code === 200 && pedidosMeta[0].unidade === "itu";
});
caso("Meta: unidade inválida no cabeçalho não é repassada", async () => {
  pedidosMeta = []; metaStatus = 200;
  await chamar(meta(), { auth: "Bearer BOM", body: {}, headers: { "x-evah-unidade": "x'; drop" } });
  return pedidosMeta.length === 1 && !("unidade" in pedidosMeta[0]);
});
caso("Meta: unidade sem conta cadastrada mostra mensagem clara (404)", async () => {
  metaStatus = 404; const r = await chamar(meta(), { auth: "Bearer BOM", body: {}, headers: { "x-evah-unidade": "itu" } }); metaStatus = 200;
  return r.code === 404 && /ainda não tem conta de anúncios/.test(r.body.message);
});
caso("Meta: sem login nem chega no gateway", async () => {
  pedidosMeta = []; const r = await chamar(meta(), { body: {} });
  return r.code === 401 && pedidosMeta.length === 0;
});

const layoutRuim = { style: "minimal", headline: "bold", subheadline: "regular", cta: "1.2", background: "#ffffff", foreground: "#111111", accent: "#173b34", headlineScale: 1.4 };
caso("criação usa a Claude (agencia-texto) e não chama a OpenAI; título 'bold' vira o título da peça", async () => {
  claudeFora = false; pedidosClaude = [];
  claudeSaida = { headline: "Boca bonita, sem exagero", subheadline: "Avaliação com especialista", cta: "Quero minha avaliação", copy: "Legenda", visual: "foto", format: "Stories", channel: "Instagram", notes: "", layout: { ...layoutRuim } };
  const n = chamadasOpenAI, r = await chamar(agency(), { auth: "Bearer BOM", body: { consent: true, action: "creative", channel: "Instagram", format: "Stories", brief: { request: "x" } } });
  const L = r.body.result && r.body.result.layout;
  return r.code === 200 && chamadasOpenAI === n && pedidosClaude.length === 1 && pedidosClaude[0].acao === "creative" && pedidosClaude[0].unidade === "indaiatuba"
    && L.headline === "Boca bonita, sem exagero" && L.cta === "Quero minha avaliação" && L.subheadline === "Avaliação com especialista";
});
caso("Claude fora do ar: a criação segue no modelo anterior", async () => {
  claudeFora = true;
  filaIA = [{ headline: "Boca bonita", subheadline: "Avaliação", cta: "Quero minha avaliação", copy: "Legenda", visual: "foto", format: "Feed", channel: "Instagram", notes: "", layout: { ...layoutRuim, headline: "Boca bonita", subheadline: "Avaliação", cta: "Quero minha avaliação" } }];
  const n = chamadasOpenAI, r = await chamar(agency(), { auth: "Bearer BOM", body: { consent: true, action: "creative", channel: "Instagram", format: "Feed", brief: { request: "x" } } });
  claudeFora = false;
  return r.code === 200 && chamadasOpenAI === n + 1;
});
caso("ajuste (design) que devolve 'bold' no título mantém o título anterior", async () => {
  claudeFora = false; claudeSaida = { ...layoutRuim };
  const r = await chamar(agency(), { auth: "Bearer BOM", body: { consent: true, action: "design", adjust: "título maior", layout: { ...layoutRuim, headline: "Título que estava", subheadline: "Sub", cta: "Quero minha avaliação" } } });
  return r.code === 200 && r.body.result.headline === "Título que estava" && r.body.result.cta === "Quero minha avaliação";
});
caso("layout quebrado da Claude (texto no lugar do objeto, campos soltos) é remontado", async () => {
  claudeFora = false;
  claudeSaida = { headline: "Contorno e viço para os seus lábios", subheadline: "Hidrata com delicadeza", cta: "Quero minha avaliação", copy: "Legenda", visual: "foto", format: "Feed", channel: "Instagram", notes: "",
    layout: "<parameter name=\"style\">editorial", background: "#F6EFEA", foreground: "#3B2A2A", accent: "#9C4A5E", headlineScale: 1.3, textBox: "band" };
  const r = await chamar(agency(), { auth: "Bearer BOM", body: { consent: true, action: "creative", channel: "Instagram", format: "Feed", brief: { request: "x" } } });
  const L = r.body.result && r.body.result.layout;
  return r.code === 200 && L && L.style === "editorial" && L.headline === "Contorno e viço para os seus lábios" && L.background === "#F6EFEA";
});
caso("revisão de português vai para a Claude e devolve os quatro textos", async () => {
  claudeFora = false; pedidosClaude = [];
  claudeSaida = { titulo: "Lábios com viço", complemento: "Avaliação", botao: "Quero minha avaliação", legenda: "Rejuvenescer com naturalidade.", erros: ["rejuvenecer → rejuvenescer"] };
  const r = await chamar(agency(), { auth: "Bearer BOM", body: { consent: true, action: "revisao_texto", titulo: "Lábios com viço", complemento: "Avaliação", botao: "Quero minha avaliação", legenda: "Rejuvenecer com naturalidade." } });
  return r.code === 200 && r.body.result.legenda === "Rejuvenescer com naturalidade." && r.body.result.erros.length === 1 && pedidosClaude[0].acao === "revisao_texto";
});
caso("conferência da foto (foto_texto) vai para a Claude", async () => {
  claudeFora = false; pedidosClaude = []; claudeSaida = { tem_texto: true, onde: "logotipo embaixo" };
  const foto = "data:image/jpeg;base64," + "A".repeat(200);
  const r = await chamar(agency(), { auth: "Bearer BOM", body: { consent: true, action: "foto_texto", photo: foto } });
  return r.code === 200 && r.body.result.tem_texto === true && pedidosClaude[0].acao === "foto_texto" && pedidosClaude[0].imagem === foto;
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
