/* Armazenagem e Comercialização de Grãos | dados, regras e sincronização.
   Tudo é salvo primeiro no aparelho (funciona sem internet) e sincroniza com a nuvem (Supabase) quando há login e sinal. */
var Graos = (function () {
  var K = "agro-graos-v1", D, CFG = window.AGRO_CONFIG || {}, DIA = 86400000;
  var CULT = ["Soja", "Milho", "Trigo", "Sorgo", "Feijão", "Café", "Arroz", "Outra"];
  var TLOC = ["Silo", "Armazém", "Silo bolsa", "Armazém de terceiros"];
  var ROLES = { dono: "Dono", gerente: "Gerente", campo: "Recebimento" };
  var AV_LOTADO = 0.95, AV_UMID = 14, AV_UMID_DIAS = 15, AV_PARADO = 60;
  var estado = { sync: "", msg: "", rodando: false };

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
  }
  function novo() { return { cfg: { nome: "" }, locais: [], movimentos: [], outbox: [], lastSync: "", sess: null, modo: "" }; }
  function carregar() { try { var x = JSON.parse(localStorage.getItem(K)); if (x && x.cfg && Array.isArray(x.locais) && Array.isArray(x.movimentos)) { x.outbox = x.outbox || []; return x; } } catch (e) {} return novo(); }
  function salvar() { try { localStorage.setItem(K, JSON.stringify(D)); return true; } catch (e) { return false; } }
  D = carregar();

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function iso(ts) { var d = new Date(ts); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function hoje() { return iso(Date.now()); }
  function mais(data, dias) { return iso(new Date(data + "T12:00:00").getTime() + dias * DIA); }
  function dias(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / DIA); }
  function valida(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || "") && iso(new Date(s + "T12:00:00")) === s; }
  function dataBr(s) { return valida(s) ? s.slice(8) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : ""; }
  function curta(s) { return valida(s) ? s.slice(8) + "/" + s.slice(5, 7) : ""; }
  function num(v) { var t = String(v == null ? "" : v).trim(); if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", "."); else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); var n = parseFloat(t); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function rs(v) { v = r2(v); return (v < 0 ? "−" : "") + "R$ " + Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function fmt(v, c) { return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: c == null ? 1 : c }); }
  function pct(v) { return fmt(v * 100, 0) + "%"; }
  function mesNome(ym) { var n = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]; return n[+ym.slice(5) - 1] + " de " + ym.slice(0, 4); }

  /* ---------- perfil e permissões ---------- */
  function perfil() { return D.sess && D.sess.perfil ? D.sess.perfil : { role: "dono", nome: "", propriedade_id: "local" }; }
  function role() { return perfil().role; }
  function gestao() { var r = role(); return r === "dono" || r === "gerente"; }
  function pode(acao) { if (acao === "entrada") return true; return gestao(); }
  function propId() { return perfil().propriedade_id; }
  function nuvemConfigurada() { return !!(CFG.url && CFG.anon); }
  function logado() { return !!(D.sess && D.sess.token); }
  function modo() { return D.modo; }
  function setModo(m) { D.modo = m; salvar(); }
  function marca(tabela, id) { if (!D.outbox.some(function (o) { return o.t === tabela && o.id === id; })) D.outbox.push({ t: tabela, id: id }); }
  function agora() { return new Date().toISOString(); }



  /* ---------- cálculo: o estoque vem dos movimentos, nunca é gravado ---------- */
  var cache = null, cv = -1, ver = 0;
  function tocou() { ver++; }
  function locais(f) { f = f || {}; return D.locais.filter(function (l) { return !l.deleted && (f.ativo == null || !!l.ativo === f.ativo); }).sort(function (a, b) { return a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }); }); }
  function local(id) { return D.locais.find(function (l) { return l.id === id; }); }
  function vivo(id) { var l = local(id); return !!l && !l.deleted; }
  function movs(lid) { return D.movimentos.filter(function (m) { return !m.deleted && (!lid || m.local_id === lid) && vivo(m.local_id); }).sort(function (a, b) { return a.data !== b.data ? (a.data < b.data ? 1 : -1) : (a.updated_at < b.updated_at ? 1 : -1); }); }
  function sinal(m) { return m.tipo === "entrada" ? 1 : -1; }
  function calc() {
    if (cache && cv === ver) return cache;
    var est = {}, tot = {}, ult = {}, ent = {};
    locais().forEach(function (l) { est[l.id] = {}; tot[l.id] = 0; });
    D.movimentos.forEach(function (m) {
      if (m.deleted || !est[m.local_id]) return;
      est[m.local_id][m.cultura] = (est[m.local_id][m.cultura] || 0) + sinal(m) * m.sacas; tot[m.local_id] += sinal(m) * m.sacas;
      var k = m.local_id + "|" + m.cultura; if (!ult[k] || m.data > ult[k]) ult[k] = m.data;
    });
    Object.keys(est).forEach(function (id) { tot[id] = r2(tot[id]); Object.keys(est[id]).forEach(function (c) { est[id][c] = r2(est[id][c]); }); });
    cache = { est: est, tot: tot, ult: ult }; cv = ver; return cache;
  }
  function estoque(lid, cult) { var e = calc().est[lid]; return e ? (e[cult] || 0) : 0; }
  function total(lid) { return calc().tot[lid] || 0; }
  function porCultura(lid) { var e = calc().est[lid] || {}; return Object.keys(e).filter(function (c) { return e[c] > 0.005; }).sort().map(function (c) { return { cultura: c, sacas: e[c] }; }); }
  function ocupacao(lid) { var l = local(lid); return l && l.capacidade > 0 ? total(lid) / l.capacidade : 0; }
  function lotes() { var c = calc(), L = []; locais().forEach(function (l) { Object.keys(c.est[l.id]).forEach(function (cu) { if (c.est[l.id][cu] > 0.005) L.push({ local: l, cultura: cu, sacas: c.est[l.id][cu], ult: c.ult[l.id + "|" + cu] }); }); }); return L; }
  function painel() {
    var ym = hoje().slice(0, 7), tot = 0, cap = 0, pc = {}, c = calc();
    locais({ ativo: true }).forEach(function (l) { cap += l.capacidade; });
    locais().forEach(function (l) { tot += c.tot[l.id]; Object.keys(c.est[l.id]).forEach(function (cu) { if (c.est[l.id][cu] > 0.005) pc[cu] = r2((pc[cu] || 0) + c.est[l.id][cu]); }); });
    var m = mes(ym);
    return { total: r2(tot), capacidade: cap, ocupacao: cap > 0 ? tot / cap : 0, porCultura: pc, vendidoMes: m.sacasVendidas, receitaMes: m.receita };
  }
  function meses() { var s = {}; s[hoje().slice(0, 7)] = 1; movs().forEach(function (m) { s[m.data.slice(0, 7)] = 1; }); return Object.keys(s).sort().reverse(); }
  function mes(ym) {
    var o = { sacasVendidas: 0, receita: 0, entradas: 0, perdas: 0, porCultura: {}, vendas: [] };
    movs().forEach(function (m) {
      if (m.data.slice(0, 7) !== ym) return;
      if (m.tipo === "entrada") o.entradas += m.sacas; else if (m.tipo === "perda") o.perdas += m.sacas;
      else { var v = m.sacas * m.preco; o.sacasVendidas += m.sacas; o.receita += v; o.vendas.push(m); var x = o.porCultura[m.cultura] || (o.porCultura[m.cultura] = { sacas: 0, receita: 0 }); x.sacas += m.sacas; x.receita += v; }
    });
    o.sacasVendidas = r2(o.sacasVendidas); o.receita = r2(o.receita); o.entradas = r2(o.entradas); o.perdas = r2(o.perdas);
    o.preco = o.sacasVendidas > 0 ? r2(o.receita / o.sacasVendidas) : null;
    Object.keys(o.porCultura).forEach(function (k) { var x = o.porCultura[k]; x.sacas = r2(x.sacas); x.receita = r2(x.receita); x.preco = r2(x.receita / x.sacas); });
    return o;
  }
  function alertas() {
    var h = hoje(), L = [];
    locais({ ativo: true }).forEach(function (l) { var oc = ocupacao(l.id); if (oc >= AV_LOTADO) L.push({ tipo: "lotado", local_id: l.id, nome: l.nome, ordem: -oc, texto: "Ocupado em " + pct(oc) + " da capacidade (livre " + fmt(Math.max(0, l.capacidade - total(l.id)), 0) + " sc)" }); });
    movs().forEach(function (m) { if (m.tipo === "entrada" && m.umidade > AV_UMID && dias(m.data, h) <= AV_UMID_DIAS && local(m.local_id).ativo) L.push({ tipo: "umidade", local_id: m.local_id, nome: local(m.local_id).nome, ordem: -m.umidade, texto: m.cultura + ": entrada de " + curta(m.data) + " com " + fmt(m.umidade, 1) + "% de umidade (referência " + AV_UMID + "%). Confira a secagem e o grão armazenado" }); });
    lotes().forEach(function (b) { var d = b.ult ? dias(b.ult, h) : 0; if (d >= AV_PARADO) L.push({ tipo: "parado", local_id: b.local.id, nome: b.local.nome, ordem: -d, texto: b.cultura + ": " + fmt(b.sacas, 0) + " sc sem movimento há " + d + " dias" }); });
    var pr = { lotado: 0, umidade: 1, parado: 2 };
    return L.sort(function (a, b) { return pr[a.tipo] - pr[b.tipo] || a.ordem - b.ordem; });
  }

  /* ---------- cadastro e movimentos ---------- */
  function dadosLocal(d) { return { nome: String(d.nome || "").trim().slice(0, 40), tipo: TLOC.indexOf(d.tipo) >= 0 ? d.tipo : "Armazém", capacidade: num(d.capacidade), obs: String(d.obs || "").trim().slice(0, 200) }; }
  function checaLocal(x, id) {
    if (!x.nome) return "Digite o nome do local.";
    if (!(x.capacidade > 0 && x.capacidade <= 5000000)) return "Digite a capacidade em sacas de 60 kg.";
    if (locais().some(function (l) { return l.id !== id && l.nome.toLowerCase() === x.nome.toLowerCase(); })) return "Já existe " + x.nome + ".";
    if (id && x.capacidade < total(id)) return "A capacidade não pode ser menor que o estoque atual (" + fmt(total(id), 0) + " sc).";
    return "";
  }
  function localAdd(d) {
    if (!pode("editar")) return { erro: "Só dono ou gerente cadastra locais." };
    var x = dadosLocal(d), er = checaLocal(x, ""); if (er) return { erro: er };
    var l = { id: uuid(), propriedade_id: propId(), nome: x.nome, tipo: x.tipo, capacidade: x.capacidade, ativo: true, obs: x.obs, deleted: false, updated_at: agora() };
    D.locais.push(l); marca("locais", l.id); tocou(); salvar(); return { local: l };
  }
  function localUpd(id, d) {
    if (!pode("editar")) return { erro: "Seu perfil não pode editar locais." };
    var l = local(id); if (!l || l.deleted) return { erro: "Local não encontrado." };
    var x = dadosLocal(d), er = checaLocal(x, id); if (er) return { erro: er };
    l.nome = x.nome; l.tipo = x.tipo; l.capacidade = x.capacidade; l.obs = x.obs; l.updated_at = agora(); marca("locais", id); tocou(); salvar(); return { local: l };
  }
  function localAtivo(id, a) { if (!pode("editar")) return false; var l = local(id); if (!l) return false; l.ativo = !!a; l.updated_at = agora(); marca("locais", id); tocou(); salvar(); return true; }
  function localDel(id) {
    if (!pode("editar")) return { erro: "Só dono ou gerente exclui locais." }; var l = local(id); if (!l) return { erro: "Local não encontrado." };
    if (total(id) > 0.005) return { erro: "Ainda há " + fmt(total(id), 0) + " sc armazenadas. Venda ou registre a saída antes de excluir." };
    l.deleted = true; l.updated_at = agora(); marca("locais", id);
    D.movimentos.forEach(function (m) { if (m.local_id === id && !m.deleted) { m.deleted = true; m.updated_at = agora(); marca("movimentos", m.id); } });
    tocou(); salvar(); return { ok: true };
  }
  function movAdd(d) {
    var tipo = d.tipo; if (["entrada", "venda", "perda"].indexOf(tipo) < 0) return { erro: "Escolha o tipo do movimento." };
    if (tipo !== "entrada" && !pode("financeiro")) return { erro: "Só dono ou gerente lança vendas e perdas." };
    if (!valida(d.data)) return { erro: "Escolha a data." };
    if (d.data > hoje()) return { erro: "A data não pode ser no futuro." };
    var l = local(d.local); if (!l || l.deleted) return { erro: "Escolha o local." };
    var cu = CULT.indexOf(d.cultura) >= 0 ? d.cultura : ""; if (!cu) return { erro: "Escolha a cultura." };
    var s = num(d.sacas); if (!(s > 0 && s <= 5000000)) return { erro: "Digite as sacas (de 60 kg)." };
    var m = { id: uuid(), propriedade_id: propId(), local_id: l.id, tipo: tipo, data: d.data, cultura: cu, sacas: s, umidade: 0, preco: 0, comprador: "", doc: String(d.doc || "").trim().slice(0, 40), descricao: String(d.descricao || "").trim().slice(0, 100), obs: "", deleted: false, updated_at: agora() };
    if (tipo === "entrada") {
      if (!l.ativo) return { erro: l.nome + " está inativo. Reative antes de lançar entrada." };
      var u = String(d.umidade == null ? "" : d.umidade).trim(); if (u) { m.umidade = num(u); if (m.umidade > 40) return { erro: "Umidade inválida (máximo 40%)." }; }
      var livre = l.capacidade - total(l.id); if (s > livre + 0.005) return { erro: "Não cabe: " + l.nome + " tem " + fmt(Math.max(0, livre), 0) + " sc livres." };
    } else {
      var disp = estoque(l.id, cu); if (s > disp + 0.005) return { erro: "Só há " + fmt(disp, 0) + " sc de " + cu.toLowerCase() + " em " + l.nome + "." };
      if (tipo === "venda") { m.preco = num(d.preco); if (!(m.preco > 0 && m.preco <= 100000)) return { erro: "Digite o preço por saca." }; m.comprador = String(d.comprador || "").trim().slice(0, 60); }
      else if (!m.descricao) return { erro: "Informe o motivo da perda (ex.: quebra técnica, umidade)." };
    }
    D.movimentos.push(m); marca("movimentos", m.id); tocou(); salvar(); return { movimento: m };
  }
  function movDel(id) {
    if (!pode("editar")) return { erro: "Só dono ou gerente exclui movimentos." }; var m = D.movimentos.find(function (x) { return x.id === id; }); if (!m) return { erro: "Movimento não encontrado." };
    if (m.tipo === "entrada" && !m.deleted && estoque(m.local_id, m.cultura) - m.sacas < -0.005) return { erro: "Não dá para excluir esta entrada: o grão já saiu (venda ou perda). Exclua primeiro a saída." };
    m.deleted = true; m.updated_at = agora(); marca("movimentos", id); tocou(); salvar(); return { ok: true };
  }

  function planilha(L) { return "\ufeff" + L.map(function (r) { return r.map(function (c) { c = String(c); if (/^[=+\-@]/.test(c)) c = "'" + c; return '"' + c.replace(/"/g, '""') + '"'; }).join(";"); }).join("\r\n"); }
  function vir(n) { return n == null || n === "" ? "" : String(n).replace(".", ","); }
  function csvEstoque() {
    var L = [["Local", "Tipo", "Capacidade (sc)", "Cultura", "Estoque (sc)", "Ocupação do local"]];
    locais().forEach(function (l) { var pc = porCultura(l.id); if (!pc.length) L.push([l.nome, l.tipo, vir(l.capacidade), "", "0", vir(r1(ocupacao(l.id) * 100)) + "%"]); pc.forEach(function (x) { L.push([l.nome, l.tipo, vir(l.capacidade), x.cultura, vir(x.sacas), vir(r1(ocupacao(l.id) * 100)) + "%"]); }); });
    return planilha(L);
  }
  function csvMovimentos() {
    var T = { entrada: "Entrada", venda: "Venda", perda: "Perda" };
    var L = [["Data", "Tipo", "Local", "Cultura", "Sacas", "Umidade (%)", "Preço (R$/sc)", "Total (R$)", "Comprador", "Documento", "Descrição"]];
    movs().slice().reverse().forEach(function (m) { L.push([dataBr(m.data), T[m.tipo], local(m.local_id).nome, m.cultura, vir(m.sacas), vir(m.umidade || ""), vir(m.preco || ""), vir(m.tipo === "venda" ? r2(m.sacas * m.preco) : ""), m.comprador, m.doc, m.descricao]); });
    return planilha(L);
  }


  /* ---------- nuvem ---------- */
  function ping(m) { estado.msg = m; if (Graos.onEstado) Graos.onEstado(); }
  function http(met, caminho, corpo, extra, semAuth) {
    var h = { "apikey": CFG.anon, "Content-Type": "application/json" };
    if (!semAuth && D.sess) h.Authorization = "Bearer " + D.sess.token;
    Object.keys(extra || {}).forEach(function (k) { h[k] = extra[k]; });
    return fetch(CFG.url.replace(/\/$/, "") + caminho, { method: met, headers: h, body: corpo ? JSON.stringify(corpo) : undefined }).then(function (r) {
      return r.text().then(function (tx) { var j = null; try { j = tx ? JSON.parse(tx) : null; } catch (e) {} if (!r.ok) { var er = new Error((j && (j.msg || j.message || j.error_description || j.error)) || ("Erro " + r.status)); er.status = r.status; throw er; } return j; });
    });
  }
  function comRenovacao(f) {
    return f().catch(function (e) {
      if (e.status === 401 && D.sess && D.sess.refresh) return renovar().then(f);
      throw e;
    });
  }
  function renovar() {
    return http("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: D.sess.refresh }, null, true).then(function (j) { D.sess.token = j.access_token; D.sess.refresh = j.refresh_token || D.sess.refresh; salvar(); }).catch(function (e) { D.sess = null; salvar(); throw e; });
  }
  function carregarPerfil() {
    return http("GET", "/rest/v1/perfis?id=eq." + encodeURIComponent(D.sess.user.id) + "&select=nome,role,propriedade_id").then(function (l) {
      if (!l || !l[0]) throw new Error("Seu usuário ainda não está ligado a uma propriedade.");
      D.sess.perfil = l[0]; salvar();
      return http("GET", "/rest/v1/propriedades?id=eq." + l[0].propriedade_id + "&select=nome").then(function (p) { if (p && p[0]) { D.cfg.nome = p[0].nome; salvar(); } });
    });
  }
  function entrar(email, senha) {
    if (!nuvemConfigurada()) return Promise.reject(new Error("A nuvem ainda não foi configurada."));
    return http("POST", "/auth/v1/token?grant_type=password", { email: email, password: senha }, null, true).then(function (j) {
      D.sess = { token: j.access_token, refresh: j.refresh_token, user: { id: j.user.id, email: j.user.email } }; D.modo = "nuvem"; salvar();
      return carregarPerfil();
    }).then(function () { return sincronizar(); });
  }
  function criarConta(email, senha, nome) {
    if (!nuvemConfigurada()) return Promise.reject(new Error("A nuvem ainda não foi configurada."));
    return http("POST", "/auth/v1/signup", { email: email, password: senha, data: { nome: nome || "" } }, null, true).then(function (j) {
      if (!j || !j.access_token) throw new Error("Conta criada. Confirme o e-mail e depois entre.");
      D.sess = { token: j.access_token, refresh: j.refresh_token, user: { id: j.user.id, email: j.user.email } }; D.modo = "nuvem"; salvar();
      return carregarPerfil();
    }).then(function () { return sincronizar(); });
  }
  function sair() { D.sess = null; D.modo = ""; D.lastSync = ""; D.outbox = []; D.locais = []; D.movimentos = []; tocou(); salvar(); }
  function pendentes() { return D.outbox.length; }

  function empurrar(tabela) {
    var ids = D.outbox.filter(function (o) { return o.t === tabela; }).map(function (o) { return o.id; });
    if (!ids.length) return Promise.resolve();
    var lista = D[tabela].filter(function (r) { return ids.indexOf(r.id) >= 0; });
    var feitos = [];
    function lote(i) {
      if (i >= lista.length) return Promise.resolve();
      var parte = lista.slice(i, i + 50);
      return comRenovacao(function () { return http("POST", "/rest/v1/" + tabela + "?on_conflict=id", parte.map(function (r) { var c = {}; Object.keys(r).forEach(function (k) { if (k !== "updated_at") c[k] = r[k]; }); return c; }), { Prefer: "resolution=merge-duplicates,return=minimal" }); })
        .then(function () { parte.forEach(function (r) { feitos.push(r.id); }); return lote(i + 50); });
    }
    return lote(0).then(function () { D.outbox = D.outbox.filter(function (o) { return !(o.t === tabela && feitos.indexOf(o.id) >= 0); }); salvar(); });
  }
  function puxar(tabela) {
    var q = "/rest/v1/" + tabela + "?select=*&order=updated_at.asc&limit=1000" + (D.lastSync ? "&updated_at=gt." + encodeURIComponent(D.lastSync) : "");
    return comRenovacao(function () { return http("GET", q); }).then(function (linhas) {
      var maior = D.lastSync;
      (linhas || []).forEach(function (r) {
        if (r.updated_at > maior) maior = r.updated_at;
        if (D.outbox.some(function (o) { return o.t === tabela && o.id === r.id; })) return;
        if (tabela === "movimentos") { r.sacas = Number(r.sacas); r.umidade = Number(r.umidade); r.preco = Number(r.preco); } else r.capacidade = Number(r.capacidade);
        var i = D[tabela].findIndex(function (x) { return x.id === r.id; });
        if (i >= 0) D[tabela][i] = r; else D[tabela].push(r);
        tocou();
      });
      return { maior: maior, n: (linhas || []).length };
    });
  }
  function sincronizar() {
    if (!nuvemConfigurada() || !logado() || estado.rodando) return Promise.resolve(false);
    if (typeof navigator !== "undefined" && navigator.onLine === false) { estado.sync = "offline"; ping("Sem internet. Os dados ficam salvos neste aparelho."); return Promise.resolve(false); }
    estado.rodando = true; estado.sync = "sincronizando"; ping("Sincronizando...");
    return empurrar("locais").then(function () { return empurrar("movimentos"); })
      .then(function () { return puxar("locais"); }).then(function (a) { return puxar("movimentos").then(function (b) { var m = a.maior > b.maior ? a.maior : b.maior; if (m > D.lastSync) D.lastSync = m; salvar(); }); })
      .then(function () { tocou(); estado.sync = "ok"; estado.rodando = false; ping("Sincronizado"); return true; })
      .catch(function (e) { estado.rodando = false; estado.sync = "erro"; ping(e.status === 401 ? "Sessão expirada. Entre de novo." : "Não sincronizou: " + e.message); return false; });
  }




  /* ---------- exemplos (só modo local) ---------- */
  function demo() {
    function dd(n) { return iso(Date.now() - n * DIA); }
    var S1 = localAdd({ nome: "Silo 1", tipo: "Silo", capacidade: 20000 }).local, AC = localAdd({ nome: "Armazém Central", tipo: "Armazém", capacidade: 15000 }).local, SB = localAdd({ nome: "Silo bolsa A", tipo: "Silo bolsa", capacidade: 8000 }).local;
    function e(l, c, n, s, u, doc) { var r = movAdd({ tipo: "entrada", local: l.id, cultura: c, data: dd(n), sacas: s, umidade: u, doc: doc || "" }); return r; }
    e(S1, "Soja", 70, 6000, 13, "Rom. 0412"); e(S1, "Soja", 64, 6000, 12.8, "Rom. 0431");
    e(AC, "Milho", 30, 6000, 13.5, "Rom. 0502"); e(AC, "Soja", 40, 4000, 13, "Rom. 0470"); e(AC, "Trigo", 75, 1500, 12.5, "Rom. 0388");
    e(AC, "Milho", 6, 1500, 15.2, "Rom. 0561"); e(SB, "Milho", 20, 7700, 13.8, "Rom. 0533");
    movAdd({ tipo: "venda", local: S1.id, cultura: "Soja", data: dd(20), sacas: 5000, preco: "128,50", comprador: "Cooperativa Vale", doc: "Contrato 118" });
    movAdd({ tipo: "venda", local: S1.id, cultura: "Soja", data: dd(9), sacas: 3000, preco: "131,00", comprador: "Trading Sul", doc: "Contrato 131" });
    movAdd({ tipo: "venda", local: AC.id, cultura: "Milho", data: dd(4), sacas: 2000, preco: "58,00", comprador: "Cooperativa Vale", doc: "Contrato 124" });
    movAdd({ tipo: "perda", local: S1.id, cultura: "Soja", data: dd(15), sacas: 60, descricao: "Quebra técnica" });
    D.cfg.nome = D.cfg.nome || "Fazenda Santa Luzia"; salvar();
  }
  function limparTudo() { D = novo(); tocou(); salvar(); }

  return { CULT: CULT, TLOC: TLOC, ROLES: ROLES, AV_LOTADO: AV_LOTADO, AV_UMID: AV_UMID, AV_PARADO: AV_PARADO, esc: esc, hoje: hoje, valida: valida, dataBr: dataBr, curta: curta, num: num, rs: rs, fmt: fmt, pct: pct, mais: mais, dias: dias, mesNome: mesNome,
    D: function () { return D; }, salvar: salvar, estado: estado, perfil: perfil, role: role, pode: pode, nuvemConfigurada: nuvemConfigurada, logado: logado, modo: modo, setModo: setModo,
    locais: locais, local: local, movs: movs, estoque: estoque, total: total, porCultura: porCultura, ocupacao: ocupacao, lotes: lotes, painel: painel, meses: meses, mes: mes, alertas: alertas,
    localAdd: localAdd, localUpd: localUpd, localAtivo: localAtivo, localDel: localDel, movAdd: movAdd, movDel: movDel, csvEstoque: csvEstoque, csvMovimentos: csvMovimentos,
    entrar: entrar, criarConta: criarConta, sair: sair, sincronizar: sincronizar, pendentes: pendentes, demo: demo, limparTudo: limparTudo, onEstado: null,
    exportar: function () { return JSON.stringify({ cfg: D.cfg, locais: D.locais, movimentos: D.movimentos }); },
    importar: function (t) { var x = JSON.parse(t); if (!x || !Array.isArray(x.locais) || !Array.isArray(x.movimentos)) throw new Error("arquivo inválido"); D.locais = x.locais; D.movimentos = x.movimentos; D.cfg = x.cfg || D.cfg; D.outbox = []; D.locais.forEach(function (a) { marca("locais", a.id); }); D.movimentos.forEach(function (e) { marca("movimentos", e.id); }); tocou(); salvar(); } };
})();
