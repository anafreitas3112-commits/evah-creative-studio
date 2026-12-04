// Evah Agência — login (Fase 2).
// Login próprio do Agência no Supabase Auth, separado do app Evah.
// - Mostra a tela de login antes do app; depois, se for o primeiro acesso, a tela "Crie sua senha".
// - Renova o token sozinho e o envia em toda chamada a /api/ (cabeçalho Authorization).
// - A chave abaixo é a publishable (pública por natureza); nenhuma senha é guardada.
(function () {
  "use strict";
  var BASE = "https://zqdyytelznxaceadtooh.supabase.co";
  var KEY = "sb_publishable_TCz4U5qlzz1Sj64a9q2P8g_pXUKKs5s";
  var STORE = "evah-agencia-sessao", STORE_UN = "evah-agencia-unidade";
  var sessao = null, conta = null, renovando = null;

  function ler() { try { return JSON.parse(localStorage.getItem(STORE) || "null"); } catch (e) { return null; } }
  function gravar(s) { sessao = s; try { s ? localStorage.setItem(STORE, JSON.stringify(s)) : localStorage.removeItem(STORE); } catch (e) {} }

  async function authReq(caminho, corpo) {
    var r = await fetch(BASE + "/auth/v1/" + caminho, {
      method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(corpo),
    });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok || !j.access_token) throw Error(r.status === 400 ? "E-mail ou senha incorretos." : "Não foi possível entrar. Tente de novo.");
    return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000 };
  }

  async function token() {
    if (!sessao) throw Error("Entre novamente.");
    if (sessao.expires_at - Date.now() > 60000) return sessao.access_token;
    // Outra aba pode já ter renovado (o Supabase troca o refresh token a cada renovação).
    var salvo = ler();
    if (salvo && salvo.refresh_token !== sessao.refresh_token) {
      sessao = salvo;
      if (sessao.expires_at - Date.now() > 60000) return sessao.access_token;
    }
    var usado = sessao.refresh_token;
    renovando = renovando || authReq("token?grant_type=refresh_token", { refresh_token: usado })
      .then(function (s) { gravar(s); return s.access_token; })
      .catch(function (e) {
        // Outra aba pode ter renovado ao mesmo tempo com o mesmo código: usa a sessão dela.
        var outra = ler();
        if (outra && outra.refresh_token !== usado && outra.expires_at > Date.now()) { sessao = outra; return outra.access_token; }
        sair(); throw e;
      })
      .finally(function () { renovando = null; });
    return renovando;
  }

  function unidadeSalva() { try { return localStorage.getItem(STORE_UN); } catch (e) { return null; } }
  async function chamarConta(corpo) {
    corpo = Object.assign({ unidade: (conta && conta.unidade) || unidadeSalva() }, corpo);
    var r = await fetch(BASE + "/functions/v1/agencia-conta", {
      method: "POST",
      headers: { apikey: KEY, Authorization: "Bearer " + (await token()), "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    var j = await r.json().catch(function () { return {}; });
    if (r.status === 401) { sair(); throw Error("Sessão expirada. Entre novamente."); }
    if (!r.ok) throw Error(j.erro || "Falha de comunicação.");
    return j;
  }

  function sair() {
    var s = sessao; gravar(null); conta = null;
    var box = document.getElementById("evahConta"); if (box) box.remove();
    if (s) fetch(BASE + "/auth/v1/logout", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + s.access_token } }).catch(function () {});
    mostrarLogin();
  }

  // Toda chamada do app a /api/ leva o token.
  var fetchOriginal = window.fetch.bind(window);
  window.fetch = async function (entrada, opcoes) {
    var url = typeof entrada === "string" ? entrada : (entrada && entrada.url) || "";
    var mesmoSite = url.indexOf("/api/") === 0 || url.indexOf(location.origin + "/api/") === 0;
    if (!mesmoSite || !sessao) return fetchOriginal(entrada, opcoes);
    opcoes = Object.assign({}, opcoes || {});
    var h = new Headers(opcoes.headers || (typeof entrada !== "string" && entrada.headers) || {});
    h.set("Authorization", "Bearer " + (await token()));
    // Fase 3: unidade e campanha em uso, para registrar o uso da IA no lugar certo.
    if (conta && conta.unidade) h.set("X-Evah-Unidade", conta.unidade);
    try { var camp = window.evahCampanhaAtual && window.evahCampanhaAtual(); if (camp) h.set("X-Evah-Campanha", camp); } catch (e) {}
    opcoes.headers = h;
    return fetchOriginal(entrada, opcoes);
  };

  // ---------- Telas ----------
  var css = "#evahAuth{position:fixed;inset:0;z-index:9999;background:#f5f5f0;display:flex;align-items:center;justify-content:center;padding:20px;font:15px system-ui;color:#173b34}#evahAuth[hidden]{display:none}" +
    "#evahAuth form{background:white;border:1px solid #dce2dc;border-radius:15px;padding:28px;width:100%;max-width:380px}" +
    "#evahAuth b.logo{font-size:30px;display:block;margin-bottom:4px}#evahAuth h2{margin:14px 0 6px}#evahAuth p{margin:6px 0 14px;line-height:1.45}" +
    "#evahAuth label{display:block;margin-top:8px}#evahAuth input{width:100%;font:inherit;border:1px solid #b9c9bf;border-radius:8px;padding:10px;margin:5px 0}" +
    "#evahAuth button{width:100%;margin-top:14px;background:#173b34;color:white;border:0;border-radius:8px;padding:11px;font:inherit;cursor:pointer}" +
    "#evahAuth button:disabled{opacity:.5;cursor:wait}#evahAuth .erro{color:#a12b2b;min-height:1.4em}#evahAuth small{color:#62776c}" +
    "#evahConta{display:flex;align-items:center;gap:10px;font-size:14px}#evahConta a,#evahConta button{color:white;background:transparent;border:1px solid #ffffff66;border-radius:8px;padding:6px 10px;font:inherit;cursor:pointer;text-decoration:none}";

  function camada() {
    var c = document.getElementById("evahAuth");
    if (!c) {
      var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
      c = document.createElement("div"); c.id = "evahAuth"; document.documentElement.appendChild(c);
    }
    c.hidden = false; c.replaceChildren(); return c;
  }
  function campo(form, rotulo, tipo, auto) {
    var l = document.createElement("label"); l.textContent = rotulo; form.appendChild(l);
    var i = document.createElement("input"); i.type = tipo; i.autocomplete = auto; i.required = true; form.appendChild(i); return i;
  }
  function el(tag, texto, pai, cls) { var x = document.createElement(tag); x.textContent = texto; if (cls) x.className = cls; pai.appendChild(x); return x; }

  function mostrarLogin(msg) {
    var f = document.createElement("form"); camada().appendChild(f);
    el("b", "evah.", f, "logo"); el("small", "Agência", f);
    el("h2", "Entrar", f);
    var email = campo(f, "E-mail", "email", "username");
    var senha = campo(f, "Senha", "password", "current-password");
    var erro = el("p", msg || "", f, "erro");
    var b = el("button", "Entrar", f); b.type = "submit";
    el("small", "Esqueceu a senha? Peça ao administrador da sua unidade uma senha provisória.", f);
    f.onsubmit = async function (ev) {
      ev.preventDefault(); b.disabled = true; erro.textContent = "";
      try { gravar(await authReq("token?grant_type=password", { email: email.value.trim(), password: senha.value })); await entrar(); }
      catch (e) { erro.textContent = e.message; gravar(null); }
      finally { senha.value = ""; b.disabled = false; }
    };
    email.focus();
  }

  function mostrarTrocaSenha() {
    var f = document.createElement("form"); camada().appendChild(f);
    el("b", "evah.", f, "logo");
    el("h2", "Crie sua senha", f);
    el("p", "Olá, " + conta.nome + ". Você entrou com uma senha provisória. Crie agora a sua senha pessoal para continuar.", f);
    var s1 = campo(f, "Nova senha", "password", "new-password");
    var s2 = campo(f, "Repita a nova senha", "password", "new-password");
    el("small", "Mínimo de 8 caracteres, com letras e números.", f);
    var erro = el("p", "", f, "erro");
    var b = el("button", "Salvar e continuar", f); b.type = "submit";
    f.onsubmit = async function (ev) {
      ev.preventDefault(); erro.textContent = "";
      if (s1.value !== s2.value) { erro.textContent = "As senhas não são iguais."; return; }
      if (s1.value.length < 8 || !/[A-Za-z]/.test(s1.value) || !/[0-9]/.test(s1.value)) { erro.textContent = "Use pelo menos 8 caracteres, com letras e números."; return; }
      b.disabled = true;
      try { await chamarConta({ acao: "definir_senha", senha: s1.value }); conta.trocar_senha = false; liberar(); }
      catch (e) { erro.textContent = e.message; }
      finally { s1.value = ""; s2.value = ""; b.disabled = false; }
    };
    s1.focus();
  }

  function mostrarAlterarSenha() {
    var f = document.createElement("form"); camada().appendChild(f);
    el("b", "evah.", f, "logo");
    el("h2", "Alterar senha", f);
    el("p", "Esta senha vale para todos os sistemas Evah em que você tem acesso.", f);
    var atual = campo(f, "Senha atual", "password", "current-password");
    var s1 = campo(f, "Nova senha", "password", "new-password");
    var s2 = campo(f, "Repita a nova senha", "password", "new-password");
    el("small", "Mínimo de 8 caracteres, com letras e números.", f);
    var erro = el("p", "", f, "erro");
    var b = el("button", "Salvar nova senha", f); b.type = "submit";
    var v = el("button", "Cancelar", f); v.type = "button"; v.style.background = "white"; v.style.color = "#173b34"; v.style.border = "1px solid #b9c9bf";
    v.onclick = function () { var c = document.getElementById("evahAuth"); c.hidden = true; c.replaceChildren(); };
    f.onsubmit = async function (ev) {
      ev.preventDefault(); erro.textContent = "";
      if (s1.value !== s2.value) { erro.textContent = "As senhas novas não são iguais."; return; }
      if (s1.value.length < 8 || !/[A-Za-z]/.test(s1.value) || !/[0-9]/.test(s1.value)) { erro.textContent = "Use pelo menos 8 caracteres, com letras e números."; return; }
      b.disabled = true;
      try {
        await chamarConta({ acao: "alterar_senha", senha_atual: atual.value, senha: s1.value });
        f.replaceChildren(); el("b", "evah.", f, "logo"); el("h2", "Senha alterada", f); el("p", "Sua nova senha já está valendo.", f);
        var ok = el("button", "Continuar", f); ok.type = "button"; ok.onclick = v.onclick;
      } catch (e) { erro.textContent = e.message; }
      finally { atual.value = ""; s1.value = ""; s2.value = ""; b.disabled = false; }
    };
    atual.focus();
  }

  function liberar() {
    var c = document.getElementById("evahAuth"); if (c) { c.hidden = true; c.replaceChildren(); }
    var header = document.querySelector("header");
    if (header && !document.getElementById("evahConta")) {
      var box = document.createElement("div"); box.id = "evahConta";
      el("span", conta.nome, box);
      if (conta.unidades && conta.unidades.length > 1) {
        var sel = document.createElement("select"); sel.title = "Unidade";
        sel.style.cssText = "width:auto;margin:0;padding:6px;border-radius:8px";
        conta.unidades.forEach(function (u) { var o = document.createElement("option"); o.value = u.slug; o.textContent = u.nome; sel.appendChild(o); });
        sel.value = conta.unidade;
        sel.onchange = function () { try { localStorage.setItem(STORE_UN, sel.value); } catch (e) {} location.reload(); };
        box.appendChild(sel);
      } else if (conta.unidades && conta.unidades[0]) el("small", conta.unidades[0].nome, box);
      if ((conta.papel === "admin" || conta.papel === "rede") && !/equipe\.html$/.test(location.pathname)) { var a = el("a", "Equipe", box); a.href = "/equipe.html"; }
      if (/equipe\.html$/.test(location.pathname)) { var v = el("a", "Campanhas", box); v.href = "/"; }
      var s = el("button", "Sair", box); s.type = "button"; s.onclick = sair;
      header.appendChild(box);
    }
    document.dispatchEvent(new CustomEvent("evah-conta", { detail: conta }));
  }

  async function entrar() {
    try { conta = await chamarConta({ acao: "eu" }); try { localStorage.setItem(STORE_UN, conta.unidade); } catch (e) {} }
    catch (e) { var m = e.message; gravar(null); mostrarLogin(m); return; }
    conta.trocar_senha ? mostrarTrocaSenha() : liberar();
  }

  window.evahAuth = { token: token, conta: function () { return conta; }, chamarConta: chamarConta, sair: sair, alterarSenha: mostrarAlterarSenha };

  // Mantém as abas em sintonia: renovação feita em outra aba e saída em outra aba.
  window.addEventListener("storage", function (e) {
    if (e.key !== STORE) return;
    var novo = ler();
    if (novo) { sessao = novo; return; }
    if (sessao) { sessao = null; conta = null; var box = document.getElementById("evahConta"); if (box) box.remove(); mostrarLogin("Você saiu em outra aba."); }
  });

  sessao = ler();
  // A tela de login cobre o app desde o primeiro instante.
  function iniciar() { if (sessao) { camada(); entrar(); } else mostrarLogin(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
