// Evah Agência — campanhas na nuvem (Fase 3).
// Substitui o armazenamento do navegador (IndexedDB) pela função agencia-estudio:
// a página continua trabalhando com o mesmo objeto de campanha de antes, e este arquivo
// cuida de listar, abrir, salvar e subir as imagens (convertidas para WebP).
// Também oferece o envio das campanhas antigas que ficaram neste navegador.
(function () {
  "use strict";
  var BASE = "https://zqdyytelznxaceadtooh.supabase.co";
  var KEY = "sb_publishable_TCz4U5qlzz1Sj64a9q2P8g_pXUKKs5s";
  var PADRAO = { empresa: "", identidade_visual: "", objetivo: "Recomendar", divulgacao: "Orgânico e pago" };
  var perfil = null, lista = null, listaEm = 0, fila = Promise.resolve();

  function conta() { return window.evahAuth && evahAuth.conta(); }
  function unidade() { var c = conta(); return c && c.unidade; }

  async function chamar(acao, dados, funcao) {
    var r = await fetch(BASE + "/functions/v1/" + (funcao || "agencia-estudio"), {
      method: "POST",
      headers: { apikey: KEY, Authorization: "Bearer " + (await evahAuth.token()), "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ acao: acao, unidade: unidade() }, dados || {})),
    });
    var j = await r.json().catch(function () { return {}; });
    if (r.status === 401) { evahAuth.sair(); throw Error("Sessão expirada. Entre novamente."); }
    if (!r.ok) { var e = Error(j.erro || "Falha ao falar com a nuvem."); e.status = r.status; throw e; }
    return j;
  }

  // ---------- imagens ----------
  function blobParaDataURL(blob) {
    return new Promise(function (ok, erro) { var f = new FileReader(); f.onload = function () { ok(f.result); }; f.onerror = erro; f.readAsDataURL(blob); });
  }
  async function paraDataURL(url) {
    var r = await fetch(url);
    if (!r.ok) throw Error("Não foi possível baixar uma imagem.");
    return blobParaDataURL(await r.blob());
  }
  function paraWebp(dataURL) {
    return new Promise(function (ok) {
      var im = new Image();
      im.onload = function () {
        try {
          var c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
          c.getContext("2d").drawImage(im, 0, 0);
          var w = c.toDataURL("image/webp", 0.9);
          ok(w.indexOf("data:image/webp") === 0 && w.length < dataURL.length ? w : dataURL);
        } catch (e) { ok(dataURL); }
      };
      im.onerror = function () { ok(dataURL); };
      im.src = dataURL;
    });
  }
  // Sobe a imagem do objeto se ela for nova (data URL ainda não enviado).
  async function subir(o, campoFoto, campoCaminho, campoOrigem, campanhaId) {
    var foto = o[campoFoto];
    if (!foto) { o[campoCaminho] = null; o[campoOrigem] = null; return; }
    if (foto === o[campoOrigem] && o[campoCaminho]) return;
    if (String(foto).indexOf("data:") !== 0) return; // link do banco ainda não convertido: já está guardada
    var w = await paraWebp(foto), m = /^data:([^;]+);base64,(.*)$/.exec(w);
    if (!m) return;
    var r = await chamar("subir_foto", { campanha_id: campanhaId, mime: m[1], base64: m[2] });
    o[campoCaminho] = r.caminho; o[campoOrigem] = foto;
  }
  async function fotoLocal(o) {
    if (o && o.photo && String(o.photo).indexOf("data:") !== 0) { o.photo = await paraDataURL(o.photo); o._fotoSrc = o.photo; }
    return o;
  }

  // ---------- resumo para a lista ----------
  function statusDe(c) {
    try { var copia = Object.assign({}, c); delete copia._status; return window.campaignStatus ? campaignStatus(copia) : undefined; } catch (e) { return undefined; }
  }
  function leve(c) {
    return { id: c.id, plan: c.plan ? { name: c.plan.name } : null, brief: { brand: c.brief.brand, request: c.brief.request },
      items: (c.items || []).map(function (v) { return { approved: !!v.approved }; }), approved: !!c.approved, archived: !!c.archived,
      updated: c.updated, versao: c.versao, _status: statusDe(c), _leve: true };
  }
  function atualizarLista(c) {
    if (!lista) return;
    var l = leve(c), i = lista.findIndex(function (x) { return x.id === c.id; });
    if (i >= 0) lista[i] = l; else lista.unshift(l);
  }

  // ---------- operações ----------
  async function listar() {
    if (lista && Date.now() - listaEm < 60000) return lista.slice();
    lista = (await chamar("listar")).campanhas; listaEm = Date.now();
    return lista.slice();
  }
  async function abrir(id) {
    var c;
    try { c = (await chamar("abrir", { id: id })).campanha; }
    catch (e) { if (e.status === 404) return undefined; throw e; }
    await Promise.all((c.items || []).map(fotoLocal));
    if (c.reference && String(c.reference).indexOf("data:") !== 0) { c.reference = await paraDataURL(c.reference); c._referenciaSrc = c.reference; }
    return c;
  }
  function trocarCaminhos(c, remap) {
    if (!remap || !Object.keys(remap).length) return;
    var troca = function (o) { if (o && o._foto && remap[o._foto]) o._foto = remap[o._foto]; };
    if (c._referencia && remap[c._referencia]) c._referencia = remap[c._referencia];
    (c.items || []).forEach(function (v) { troca(v); (v.history || []).forEach(troca); });
  }
  async function gravar(c, opcoes) {
    opcoes = opcoes || {};
    await subir(c, "reference", "_referencia", "_referenciaSrc", c.id);
    for (var i = 0; i < (c.items || []).length; i++) {
      var v = c.items[i];
      await subir(v, "photo", "_foto", "_fotoSrc", c.id);
      for (var k = 0; k < (v.history || []).length; k++) await subir(v.history[k], "photo", "_foto", "_fotoSrc", c.id);
    }
    var sem = function (o) { var x = Object.assign({}, o); delete x.photo; delete x._fotoSrc; return x; };
    var envio = Object.assign({}, c, { _status: statusDe(c), items: (c.items || []).map(function (v) {
      return Object.assign(sem(v), { history: (v.history || []).map(sem) }); }) });
    delete envio.reference; delete envio._referenciaSrc;
    var r = await chamar("salvar", { campanha: envio, importacao: !!opcoes.importacao });
    if (!r.ignorada) { c.versao = r.versao; c.updated = r.atualizado; trocarCaminhos(c, r.remap); atualizarLista(c); }
    return r;
  }
  // Uma gravação por vez, na ordem em que foram pedidas.
  function put(c) {
    var p = fila.then(function () { return gravar(c); });
    fila = p.catch(function () {});
    return p.then(function () { return c.id; }, function (e) {
      if (e.status === 409) alert(e.message);
      throw e;
    });
  }

  // ---------- campanhas antigas deste navegador ----------
  function lerLocais() {
    return new Promise(function (ok) {
      if (!window.indexedDB) return ok([]);
      var req;
      try { req = indexedDB.open("evah-agency-31", 1); } catch (e) { return ok([]); }
      req.onupgradeneeded = function () { req.result.createObjectStore("campaigns", { keyPath: "id" }); };
      req.onerror = function () { ok([]); };
      req.onsuccess = function () {
        try {
          var t = req.result.transaction("campaigns", "readonly"), g = t.objectStore("campaigns").getAll();
          g.onsuccess = function () { ok(g.result || []); req.result.close(); };
          g.onerror = function () { ok([]); };
        } catch (e) { ok([]); }
      };
    });
  }
  async function pendentes() {
    var locais = (await lerLocais()).filter(function (c) { return c && c.id && c.brief; });
    if (!locais.length) return [];
    var ex = new Set((await chamar("existe", { ids: locais.map(function (c) { return c.id; }) })).existentes);
    return locais.filter(function (c) { return !ex.has(c.id); });
  }
  async function enviarAntigas(avisar) {
    var lst = await pendentes(), feitas = 0, criativos = 0, imagens = 0, erros = [];
    for (var i = 0; i < lst.length; i++) {
      var c = lst[i];
      avisar && avisar("Enviando campanha " + (i + 1) + " de " + lst.length + "…");
      try {
        delete c.versao; delete c._status;
        (c.items || []).forEach(function (v) { if (v.history && v.history.length > 4) v.history = v.history.slice(-4); });
        var r = await gravar(c, { importacao: true });
        if (!r.ignorada) {
          feitas++; criativos += (c.items || []).length;
          imagens += (c.reference ? 1 : 0) + (c.items || []).reduce(function (n, v) { return n + (v.photo ? 1 : 0) + (v.history || []).filter(function (h) { return h.photo; }).length; }, 0);
        }
      } catch (e) { erros.push((c.plan && c.plan.name || c.brief.request || c.id).slice(0, 60) + ": " + e.message); }
    }
    lista = null;
    return { campanhas: feitas, criativos: criativos, imagens: imagens, erros: erros, total: lst.length };
  }
  async function mostrarEnvio() {
    var lst;
    try { lst = await pendentes(); } catch (e) { return; }
    var antigo = document.getElementById("evahEnvio"); if (antigo) antigo.remove();
    if (!lst.length) return;
    var alvo = document.getElementById("pendencias") || document.getElementById("library"); if (!alvo) return;
    var box = document.createElement("div"); box.id = "evahEnvio";
    box.style.cssText = "border:1px dashed #173b34;border-radius:10px;padding:12px;margin:10px 0;background:#f3f7f4";
    var p = document.createElement("p"); p.style.margin = "0 0 8px";
    var nomeUn = ((conta().unidades || []).find(function (u) { return u.slug === unidade(); }) || {}).nome || unidade();
    p.textContent = "Encontramos " + lst.length + " campanha(s) salvas só neste computador. Envie para a nuvem da unidade " + nomeUn + " para não perder e para a equipe ver.";
    var b = document.createElement("button"); b.type = "button"; b.textContent = "Enviar campanhas deste computador para a nuvem";
    var res = document.createElement("small"); res.style.display = "block";
    b.onclick = async function () {
      if (!confirm("Enviar " + lst.length + " campanha(s) para a unidade " + nomeUn + "? Nada será apagado deste computador.")) return;
      b.disabled = true;
      try {
        var r = await enviarAntigas(function (t) { res.textContent = t; });
        res.textContent = r.campanhas + " campanha(s) enviada(s), " + r.criativos + " criativo(s), " + r.imagens + " imagem(ns)." +
          (r.erros.length ? " Não enviadas: " + r.erros.join(" | ") : "");
        if (window.library) await library();
        if (!r.erros.length) setTimeout(function () { box.remove(); }, 8000);
      } catch (e) { res.textContent = e.message; }
      finally { b.disabled = false; }
    };
    box.appendChild(p); box.appendChild(b); box.appendChild(res);
    alvo.parentNode.insertBefore(box, alvo);
  }

  async function todasCompletas() {
    var l = await listar(), out = [];
    for (var i = 0; i < l.length; i++) { var c = await abrir(l[i].id); if (c) out.push(c); }
    return out;
  }

  function esperarLogin() {
    return new Promise(function (ok) {
      if (conta()) return ok();
      document.addEventListener("evah-conta", function f() { document.removeEventListener("evah-conta", f); ok(); });
    });
  }
  async function iniciar() {
    await esperarLogin();
    try { perfil = await chamar("perfil"); } catch (e) { perfil = null; }
    setTimeout(mostrarEnvio, 500);
  }

  window.evahNuvem = {
    iniciar: iniciar,
    perfil: function () { return Object.assign({}, PADRAO, perfil || {}); },
    store: { getAll: listar, get: abrir, put: put },
    fotoLocal: fotoLocal,
    todasCompletas: todasCompletas,
    // Biblioteca de conteúdos: criativos de todas as campanhas ativas da unidade.
    // Regras aprendidas com o auditor (por unidade).
    aprendizado: function () { return chamar("aprendizado").then(function (j) { return j.regras || []; }); },
    salvarAprendizado: function (regras, origem, detalhe) { return chamar("aprendizado_salvar", { regras: regras, origem: origem, detalhe: detalhe }).then(function (j) { return j.regras || []; }); },
    biblioteca: function () { return chamar("biblioteca").then(function (j) { return j.itens || []; }); },
    // Biblioteca da equipe (07/12/2026): peças liberadas para cada pessoa usar no próprio WhatsApp (app Evah Atendimento).
    equipeItens: function () { return chamar("equipe_itens").then(function (j) { return j.itens || []; }); },
    equipeLiberar: function (dados) { return chamar("equipe_liberar", dados); },
    equipeRetirar: function (id) { return chamar("equipe_retirar", { id: id }); },
    equipeStatus: function () { return chamar("equipe_status"); },
    // Marca da unidade (07/12/2026, opcional): logotipo e texto legal.
    marca: function () { return chamar("marca"); },
    salvarMarca: function (dados) { return chamar("marca_salvar", dados); },
    // Status dos celulares (07/12/2026): postar a arte no status dos números da unidade (Stevo), escolhendo os números.
    status: function (acao, dados) { return chamar("status_" + acao, dados); },
    // Campanhas na Meta (07/12/2026): propor, aprovar (cria pausada), ativar dentro das travas, pausar; números por campanha.
    meta: function (acao, dados) { return chamar(acao, dados, "agencia-meta"); },
    // Fale com a Evah (07/12/2026): conversa que monta o briefing; cartões de ação executados pelo app.
    chat: function (acao, dados) { return chamar(acao, dados, "agencia-chat"); },
    // Estrategista (07/12/2026, opcional): conversa a partir da dor, com pesquisa e plano por fases; resposta em segundo plano (novas).
    estrategista: function (acao, dados) { return chamar(acao, dados, "agencia-estrategista"); },
    enviarAntigas: enviarAntigas,
  };
})();
