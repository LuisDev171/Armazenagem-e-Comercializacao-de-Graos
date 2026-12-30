(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = Graos.esc, rs = Graos.rs, fmt = Graos.fmt, pct = Graos.pct, app = $("#app");
  var S = { tab: "hoje", lid: null, form: null, lan: null, mes: Graos.hoje().slice(0, 7), toastT: null, syncT: null, auth: "entrar" };
  var TL = { entrada: "Entrada", venda: "Venda", perda: "Perda" };

  function toast(m) { var t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(S.toastT); S.toastT = setTimeout(function () { t.hidden = true; }, 3500); }
  function marca(tab) { $$("#abas button").forEach(function (b) { if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }); }
  function ir(tab) { S.tab = tab; S.lid = S.form = null; if (tab !== "lancar") S.lan = null; marca(tab); pinta(); window.scrollTo(0, 0); }
  function precisaLogin() { return Graos.nuvemConfigurada() && !Graos.logado() && Graos.modo() !== "local"; }
  function bloqueio(t) { app.innerHTML = '<div class="topo2"><h1>' + t + '</h1></div><div class="vazio"><b>Só para dono e gerente</b><p>Seu perfil lança a entrada de grão. Preços, vendas e perdas ficam com a gestão.</p></div>'; }
  function gestao() { return Graos.pode("editar"); }

  function pinta() {
    $("#negocio").textContent = Graos.D().cfg.nome || (Graos.logado() ? "" : "Neste aparelho");
    var n = Graos.alertas().length, b = $("#abas [data-tab=hoje]"); b.textContent = n ? "Estoque (" + n + ")" : "Estoque";
    chip();
    if (precisaLogin()) return telaLogin();
    if (S.form) return formLocal();
    if (S.lid) return telaLocal(Graos.local(S.lid));
    ({ hoje: telaEstoque, lancar: telaLancar, locais: telaLocais, mes: telaVendas, ajustes: telaAjustes })[S.tab]();
  }
  function chip() {
    var b = $("#sync"), e = Graos.estado;
    if (!Graos.logado()) { b.hidden = true; return; }
    var n = Graos.pendentes(), txt = e.sync === "sincronizando" ? "Sincronizando" : e.sync === "offline" ? "Sem internet" + (n ? " · " + n + " a enviar" : "") : e.sync === "erro" ? "Erro ao sincronizar" : n ? n + " a enviar" : "Sincronizado";
    b.hidden = false; b.className = "sync " + (e.sync || (n ? "offline" : "ok")); b.textContent = txt; b.title = e.msg || "";
  }
  Graos.onEstado = function () { chip(); if (!precisaLogin() && !S.form && !$("#app input:focus,#app select:focus,#app textarea:focus")) pinta(); };
  function agendaSync() { clearTimeout(S.syncT); if (Graos.logado()) S.syncT = setTimeout(function () { Graos.sincronizar(); }, 600); }

  /* ---------- login ---------- */
  function telaLogin() {
    var cria = S.auth === "criar";
    app.innerHTML = '<section class="bloco login"><h1>' + (cria ? "Criar conta da propriedade" : "Entrar") + '</h1><p class="sub">' + (cria ? "A primeira conta vira Dono e cria a propriedade. Gerentes e ordenhadores são convidados depois." : "Use o e-mail e a senha que o dono cadastrou para você.") + '</p><p class="erro" id="erro" role="alert"></p>' +
      (cria ? '<label>Seu nome<input id="l-nome" autocomplete="name"></label>' : "") +
      '<label>E-mail<input id="l-email" type="email" autocomplete="username" inputmode="email"></label><label>Senha<input id="l-senha" type="password" autocomplete="' + (cria ? "new-password" : "current-password") + '"></label>' +
      '<button type="button" class="btn primary block" data-entrar>' + (cria ? "Criar conta" : "Entrar") + '</button><button type="button" class="btn leve block" data-troca>' + (cria ? "Já tenho conta" : "Primeira vez? Criar conta") + '</button><button type="button" class="btn leve block" data-local-modo>Usar só neste aparelho</button><p class="dica">No modo "só neste aparelho" os dados não vão para a nuvem e não aparecem em outros celulares.</p></section>';
  }
  function fazLogin() {
    var em = $("#l-email").value.trim(), se = $("#l-senha").value, er = $("#erro"); er.textContent = "";
    if (!/^\S+@\S+\.\S+$/.test(em)) { er.textContent = "Digite um e-mail válido."; return; } if (se.length < 6) { er.textContent = "A senha precisa de pelo menos 6 caracteres."; return; }
    var b = $("[data-entrar]"); b.disabled = true; b.textContent = "Aguarde...";
    var p = S.auth === "criar" ? Graos.criarConta(em, se, ($("#l-nome") || {}).value) : Graos.entrar(em, se);
    p.then(function () { S.tab = "hoje"; marca("hoje"); pinta(); toast("Pronto, você está dentro."); }).catch(function (e) { er.textContent = e.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : e.message; b.disabled = false; b.textContent = S.auth === "criar" ? "Criar conta" : "Entrar"; });
  }

  function card(t, v, cls) { return '<div class="num ' + (cls || "") + '"><b>' + v + '</b><span>' + t + '</span></div>'; }
  function opts(L, sel) { return L.map(function (c) { return '<option' + (sel === c ? " selected" : "") + '>' + esc(c) + '</option>'; }).join(""); }
  function sc(v) { return fmt(v, 0) + " sc"; }
  function ton(v) { return fmt(v * 60 / 1000, 0) + " t"; }
  function blocoLocal(l, link) {
    var oc = Graos.ocupacao(l.id), pc = Graos.porCultura(l.id), cls = oc >= Graos.AV_LOTADO ? "r" : "";
    return '<div class="row"><button type="button" class="item" ' + (link ? 'data-local="' + l.id + '"' : "") + ' style="display:block;width:100%;text-align:left' + (link ? "" : ";cursor:default") + '"><span class="lin2" style="display:flex;justify-content:space-between"><b>' + esc(l.nome) + (l.ativo ? "" : ' <span class="tag">Inativo</span>') + '</b><span>' + sc(Graos.total(l.id)) + ' de ' + fmt(l.capacidade, 0) + '</span></span><span class="barra ' + cls + '" style="display:block"><i style="width:' + Math.min(100, Math.round(oc * 100)) + '%"></i></span><small style="display:block;margin-top:6px;color:var(--mut)">' + (pc.length ? pc.map(function (x) { return esc(x.cultura) + " " + fmt(x.sacas, 0); }).join(" · ") : "Vazio") + '</small></button></div>';
  }

  /* ---------- estoque ---------- */
  function telaEstoque() {
    var P = Graos.painel(), A = Graos.alertas(), g = gestao(), L = Graos.locais(), tit = { lotado: "Local quase cheio", umidade: "Entrada com umidade alta", parado: "Grão parado" };
    var grupo = function (k) { var X = A.filter(function (a) { return a.tipo === k; }); return X.length ? '<h2 class="sec ' + (k === "lotado" ? "bad" : "") + '">' + tit[k] + '</h2>' + X.map(function (a) { return '<div class="row"><button type="button" class="item" data-local="' + a.local_id + '"><span class="tx"><b>' + esc(a.nome) + '</b><small>' + esc(a.texto) + '</small></span></button></div>'; }).join("") : ""; };
    var pcs = Object.keys(P.porCultura).sort(function (a, b) { return P.porCultura[b] - P.porCultura[a]; });
    app.innerHTML = (!L.length ? '<div class="vazio"><b>' + (g ? "Cadastre os locais de armazenagem" : "Nenhum local cadastrado") + '</b><p>' + (g ? "Cadastre cada silo, armazém ou silo bolsa com a capacidade em sacas. Depois lance as entradas de grão e as vendas." : "Peça ao dono ou gerente para cadastrar os locais.") + '</p>' + (g ? '<div class="bt" style="justify-content:center"><button type="button" class="btn primary" data-tab="locais">Cadastrar locais</button>' + (Graos.logado() ? "" : '<button type="button" class="btn" data-demo>Ver com exemplos</button>') + '</div>' : "") + '</div>' :
      '<section class="cards">' + card("sacas armazenadas", sc(P.total)) + card("da capacidade ocupada", pct(P.ocupacao)) + (g ? card("vendido no mês", sc(P.vendidoMes)) : card("toneladas", ton(P.total))) + '</section>' +
      (pcs.length ? '<section class="bloco"><h2>Por cultura</h2>' + pcs.map(function (c) { return '<div class="lin" style="border:0;padding:6px 0"><span>' + esc(c) + '</span><b>' + sc(P.porCultura[c]) + ' <small style="color:var(--mut);font-weight:500">(' + ton(P.porCultura[c]) + ')</small></b></div>'; }).join("") + '</section>' : "") +
      '<h2 class="sec">Locais</h2>' + L.map(function (l) { return blocoLocal(l, true); }).join("") + (A.length ? grupo("lotado") + grupo("umidade") + grupo("parado") : '<div class="vazio"><b>Sem alertas</b><p>Nenhum local quase cheio, entrada úmida ou grão parado.</p></div>'));
  }

  /* ---------- lançar ---------- */
  function telaLancar() {
    var g = Graos.pode("financeiro"), r = S.lan || {}, tipo = r.tipo || "entrada"; if (tipo !== "entrada" && !g) tipo = "entrada";
    var v = function (k, d) { return esc(r[k] == null ? (d || "") : r[k]); }, L = tipo === "entrada" ? Graos.locais({ ativo: true }) : Graos.locais();
    var base = '<label>Local<select id="a-local"><option value="">Escolha...</option>' + L.map(function (x) { return '<option value="' + x.id + '"' + (r.local === x.id ? " selected" : "") + '>' + esc(x.nome) + '</option>'; }).join("") + '</select></label><div class="dupla"><label>Cultura<select id="a-cult"><option value="">Escolha...</option>' + Graos.CULT.map(function (c) { return '<option' + (r.cultura === c ? " selected" : "") + '>' + c + '</option>'; }).join("") + '</select></label><label>Sacas (60 kg)<input id="a-sacas" inputmode="decimal" value="' + v("sacas") + '"></label></div>', extra = "";
    if (tipo === "entrada") extra = '<div class="dupla"><label>Umidade (%)<input id="a-umid" inputmode="decimal" value="' + v("umidade") + '" placeholder="Ex.: 13,5"></label><label>Romaneio ou nota<input id="a-doc" maxlength="40" value="' + v("doc") + '"></label></div>';
    else if (tipo === "venda") extra = '<div class="dupla"><label>Preço (R$/saca)<input id="a-preco" inputmode="decimal" value="' + v("preco") + '"></label><label>Contrato ou nota<input id="a-doc" maxlength="40" value="' + v("doc") + '"></label></div><label>Comprador<input id="a-comp" maxlength="60" value="' + v("comprador") + '"></label>';
    else extra = '<label>Motivo<input id="a-desc" maxlength="100" value="' + v("descricao") + '" placeholder="Ex.: quebra técnica, grão ardido"></label>';
    app.innerHTML = '<div class="topo2"><h1>Lançar</h1></div><section class="bloco"><p class="erro" id="erro" role="alert"></p>' +
      (g ? '<div class="seg"><button type="button" data-ltipo="entrada" aria-pressed="' + (tipo === "entrada") + '">Entrada</button><button type="button" data-ltipo="venda" aria-pressed="' + (tipo === "venda") + '">Venda</button><button type="button" data-ltipo="perda" aria-pressed="' + (tipo === "perda") + '">Perda</button></div>' : "") +
      '<label>Data<input id="a-data" type="date" value="' + v("data", Graos.hoje()) + '" max="' + Graos.hoje() + '"></label>' + base + extra + '<button type="button" class="btn primary block" data-salvarmov>Salvar ' + TL[tipo].toLowerCase() + '</button></section>';
  }
  function lerLan() {
    var g = function (i) { var e = $(i); return e ? e.value : undefined; }, r = S.lan || {};
    return { tipo: r.tipo || "entrada", data: g("#a-data"), local: g("#a-local"), cultura: g("#a-cult"), sacas: g("#a-sacas"), umidade: g("#a-umid"), preco: g("#a-preco"), comprador: g("#a-comp"), doc: g("#a-doc"), descricao: g("#a-desc") };
  }
  function guardaLan() { if (S.tab === "lancar" && $("#a-data")) S.lan = lerLan(); }

  /* ---------- locais ---------- */
  function telaLocais() {
    var g = gestao(), L = Graos.locais();
    app.innerHTML = '<div class="topo2"><h1>Locais</h1>' + (g ? '<button type="button" class="btn primary" data-novolocal>Novo local</button>' : "") + '</div>' +
      (!L.length ? '<div class="vazio"><b>' + (g ? "Cadastre o primeiro local" : "Nenhum local cadastrado") + '</b><p>' + (g ? "Silo, armazém ou silo bolsa, com a capacidade em sacas de 60 kg." : "Peça ao dono ou gerente para cadastrar.") + '</p>' + (g ? '<div class="bt" style="justify-content:center"><button type="button" class="btn primary" data-novolocal>Novo local</button>' + (Graos.logado() ? "" : '<button type="button" class="btn" data-demo>Ver com exemplos</button>') + '</div>' : "") + '</div>' : L.map(function (l) { return blocoLocal(l, true); }).join(""));
  }
  function telaLocal(l) {
    if (!l || l.deleted) { S.lid = null; return pinta(); }
    var g = gestao(), M = Graos.movs(l.id).filter(function (m) { return g || m.tipo === "entrada"; });
    var linha = function (m) {
      var t = TL[m.tipo] + " · " + esc(m.cultura) + " · " + fmt(m.sacas, 0) + " sc" + (m.tipo === "entrada" && m.umidade ? " · " + fmt(m.umidade, 1) + "%" : "") + (m.tipo === "venda" ? " · " + rs(m.preco) + "/sc" : ""), sub = Graos.curta(m.data) + (m.comprador ? " · " + esc(m.comprador) : "") + (m.doc ? " · " + esc(m.doc) : "") + (m.descricao ? " · " + esc(m.descricao) : "");
      return '<div class="row"><div class="item" style="cursor:default"><span class="tx"><b>' + t + '</b><small>' + sub + '</small></span>' + (g ? '<button type="button" class="mini" data-delmov="' + m.id + '" aria-label="Excluir este movimento">Excluir</button>' : "") + '</div></div>';
    };
    app.innerHTML = '<div class="bar"><button type="button" class="btn" data-voltar>← Voltar</button></div><section class="bloco cab"><div class="topo2"><h1>' + esc(l.nome) + '</h1><span class="tag ' + (l.ativo ? "ok" : "") + '">' + (l.ativo ? "Ativo" : "Inativo") + '</span></div><p>' + esc(l.tipo) + ' · capacidade ' + sc(l.capacidade) + '</p>' + (l.obs ? '<p>' + esc(l.obs) + '</p>' : "") + '</section>' +
      '<section class="cards">' + card("armazenadas", sc(Graos.total(l.id))) + card("ocupação", pct(Graos.ocupacao(l.id))) + card("livre", sc(Math.max(0, l.capacidade - Graos.total(l.id)))) + '</section>' +
      blocoLocal(l, false) +
      (g ? '<div class="acoes" style="margin-top:12px"><button type="button" class="btn" data-ativar="' + (l.ativo ? "0" : "1") + '">' + (l.ativo ? "Marcar como inativo" : "Reativar") + '</button><button type="button" class="btn leve" data-editarlocal>Editar</button><button type="button" class="btn leve perigo" data-dellocal>Excluir</button></div>' : "") +
      '<h2 class="sec" style="margin-top:18px">Movimentos</h2>' + (M.length ? M.slice(0, 50).map(linha).join("") : '<div class="vazio"><p>Nenhum movimento ainda.</p></div>');
  }
  function formLocal() {
    var l = S.form.id ? Graos.local(S.form.id) : null;
    app.innerHTML = '<div class="bar"><button type="button" class="btn" data-cancelar>← Voltar</button></div><section class="bloco"><h1 style="margin-bottom:12px">' + (l ? "Editar local" : "Novo local") + '</h1><p class="erro" id="erro" role="alert"></p>' +
      '<label>Nome<input id="l-nome" maxlength="40" value="' + esc(l ? l.nome : "") + '" placeholder="Silo 1, Armazém Central..."></label><div class="dupla"><label>Tipo<select id="l-tipo">' + opts(Graos.TLOC, l ? l.tipo : "Silo") + '</select></label><label>Capacidade (sacas)<input id="l-cap" inputmode="decimal" value="' + esc(l ? String(l.capacidade).replace(".", ",") : "") + '"></label></div>' +
      '<label>Observação<textarea id="l-obs" rows="2" maxlength="200">' + esc(l ? l.obs : "") + '</textarea></label><button type="button" class="btn primary block" data-salvarlocal>Salvar local</button></section>';
  }

  /* ---------- vendas ---------- */
  function telaVendas() {
    if (!Graos.pode("financeiro")) return bloqueio("Vendas");
    var ms = Graos.meses(); if (ms.indexOf(S.mes) < 0) S.mes = ms[0]; var m = Graos.mes(S.mes), cs = Object.keys(m.porCultura).sort(function (a, b) { return m.porCultura[b].receita - m.porCultura[a].receita; });
    app.innerHTML = '<div class="topo2"><h1>Vendas</h1></div><label>Mês<select id="fmes">' + ms.map(function (x) { return '<option value="' + x + '"' + (x === S.mes ? " selected" : "") + '>' + Graos.mesNome(x) + '</option>'; }).join("") + '</select></label>' +
      '<section class="cards">' + card("sacas vendidas", sc(m.sacasVendidas)) + card("preço médio por saca", m.preco != null ? rs(m.preco) : "—") + card("receita das vendas", rs(m.receita), "ok") + '</section>' +
      '<p class="dica" style="margin:0 2px 12px">Entradas no mês: ' + sc(m.entradas) + '. Perdas registradas: ' + sc(m.perdas) + '.</p>' +
      (cs.length ? '<section class="bloco"><h2>Por cultura</h2>' + cs.map(function (c) { var x = m.porCultura[c]; return '<div class="lin" style="border:0;padding:6px 0"><span>' + esc(c) + ' · ' + sc(x.sacas) + ' a ' + rs(x.preco) + '</span><b>' + rs(x.receita) + '</b></div>'; }).join("") + '<p class="dica">O preço médio é ponderado pelas sacas de cada venda. Não desconta frete, funrural nem impostos.</p></section>' : "") +
      (m.vendas.length ? '<h2 class="sec">Vendas do mês</h2>' + m.vendas.map(function (v) { return '<div class="row"><div class="item" style="cursor:default"><span class="tx"><b>' + esc(v.cultura) + ' · ' + sc(v.sacas) + ' a ' + rs(v.preco) + '</b><small>' + Graos.curta(v.data) + ' · ' + esc(Graos.local(v.local_id).nome) + (v.comprador ? ' · ' + esc(v.comprador) : "") + (v.doc ? ' · ' + esc(v.doc) : "") + '</small></span><span class="tx" style="flex:none;text-align:right"><b>' + rs(v.sacas * v.preco) + '</b></span><button type="button" class="mini" data-delmov="' + v.id + '" aria-label="Excluir esta venda">Excluir</button></div></div>'; }).join("") : '<div class="vazio"><p>Nenhuma venda neste mês. Lance em Lançar.</p></div>');
  }

  /* ---------- ajustes ---------- */
  function telaAjustes() {
    var D = Graos.D(), p = Graos.perfil(), nuvem = Graos.logado(), vazio = !D.locais.filter(function (v) { return !v.deleted; }).length, g = gestao();
    app.innerHTML = '<div class="topo2"><h1>Ajustes</h1></div>' +
      (nuvem ? '<section class="bloco"><h2>Conta</h2><p><b>' + esc(D.sess.user.email) + '</b></p><p>Perfil: ' + esc(Graos.ROLES[p.role] || p.role) + '</p><p class="sync-i">' + esc(Graos.estado.msg || "") + (Graos.pendentes() ? " " + Graos.pendentes() + " alteração(ões) esperando envio." : "") + '</p><div class="acoes"><button type="button" class="btn primary" data-sync>Sincronizar agora</button><button type="button" class="btn leve" data-sair>Sair</button></div></section>' :
        '<section class="bloco"><h2>Dados neste aparelho</h2><p>' + (Graos.nuvemConfigurada() ? "Você está usando só neste aparelho." : "A nuvem ainda não foi configurada. Veja o README para ligar o Supabase.") + '</p>' + (Graos.nuvemConfigurada() ? '<button type="button" class="btn block" data-entrarnuvem>Entrar na nuvem</button>' : "") + '</section>') +
      (g && !nuvem ? '<section class="bloco"><h2>Propriedade</h2><label>Nome da propriedade<input id="x-nome" maxlength="50" value="' + esc(D.cfg.nome) + '"></label><button type="button" class="btn block" data-salvarnome>Salvar nome</button></section>' : "") +
      (g ? '<section class="bloco"><h2>Planilhas</h2><div class="acoes"><button type="button" class="btn" data-csv="estoque">Baixar estoque por local (CSV)</button><button type="button" class="btn" data-csv="movimentos">Baixar todos os movimentos (CSV)</button></div></section>' : "") +
      (!nuvem ? '<section class="bloco"><h2>Cópia de segurança</h2><div class="acoes"><button type="button" class="btn" data-exportar>Baixar cópia dos dados</button><label class="btn" style="margin:0;cursor:pointer">Restaurar cópia<input id="x-imp" type="file" accept="application/json,.json" hidden></label>' + (vazio ? '<button type="button" class="btn leve" data-demo>Carregar exemplos</button>' : '<button type="button" class="btn leve perigo" data-limpar>Apagar tudo deste aparelho</button>') + '</div></section>' : "") +
      '<p class="dica">O estoque de cada local é calculado: entradas − vendas − perdas. Tudo em sacas de 60 kg. O app não converte umidade, impureza nem desconto de classificação: lance as sacas já líquidas.</p>';
  }

  /* ---------- ações ---------- */
  function baixarArq(nome, txt, tipo) { var b = new Blob([txt], { type: tipo }), u = URL.createObjectURL(b), a = document.createElement("a"); a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 1000); }
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-tab],[data-local],[data-novolocal],[data-editarlocal],[data-dellocal],[data-delmov],[data-ativar],[data-voltar],[data-cancelar],[data-salvarlocal],[data-salvarmov],[data-ltipo],[data-demo],[data-limpar],[data-exportar],[data-csv],[data-sync],[data-sair],[data-entrar],[data-troca],[data-local-modo],[data-entrarnuvem],[data-salvarnome]"); if (!el) return;
    var d = el.dataset, r, has = function (k) { return el.hasAttribute(k); };
    if (d.tab) return ir(d.tab);
    if (d.local) { S.lid = d.local; S.tab = "locais"; marca("locais"); pinta(); return window.scrollTo(0, 0); }
    if (has("data-novolocal")) { S.form = {}; pinta(); return window.scrollTo(0, 0); }
    if (has("data-editarlocal")) { S.form = { id: S.lid }; pinta(); return window.scrollTo(0, 0); }
    if (has("data-voltar")) { S.lid = null; return pinta(); }
    if (has("data-cancelar")) { S.form = null; return pinta(); }
    if (d.ltipo) { guardaLan(); var dt = S.lan.data; S.lan = { tipo: d.ltipo, data: dt }; return pinta(); }
    if (has("data-salvarlocal")) {
      var gv = function (i) { return $(i).value; }, dd = { nome: gv("#l-nome"), tipo: gv("#l-tipo"), capacidade: gv("#l-cap"), obs: gv("#l-obs") };
      r = S.form.id ? Graos.localUpd(S.form.id, dd) : Graos.localAdd(dd); if (r.erro) { $("#erro").textContent = r.erro; return; }
      S.form = null; S.lid = r.local.id; S.tab = "locais"; marca("locais"); pinta(); toast("Local salvo."); return agendaSync();
    }
    if (d.ativar) { Graos.localAtivo(S.lid, d.ativar === "1"); pinta(); toast(d.ativar === "1" ? "Local reativado." : "Local marcado como inativo."); return agendaSync(); }
    if (has("data-dellocal")) { if (confirm("Excluir este local e o histórico dele?")) { r = Graos.localDel(S.lid); if (r.erro) return toast(r.erro); S.lid = null; pinta(); toast("Local excluído."); agendaSync(); } return; }
    if (d.delmov) { if (confirm("Excluir este movimento?")) { r = Graos.movDel(d.delmov); if (r.erro) return toast(r.erro); pinta(); toast("Movimento excluído."); agendaSync(); } return; }
    if (has("data-salvarmov")) {
      var x = lerLan(); r = Graos.movAdd(x); if (r.erro) { $("#erro").textContent = r.erro; return; }
      S.lan = { tipo: x.tipo, data: x.data, local: x.local, cultura: x.cultura }; pinta(); toast(TL[x.tipo] + " salva: " + fmt(r.movimento.sacas, 0) + " sc."); return agendaSync();
    }
    if (has("data-demo")) { Graos.demo(); pinta(); return toast("Exemplos carregados."); }
    if (has("data-limpar")) { if (confirm("Apagar todos os dados deste aparelho? Isso não pode ser desfeito.")) { Graos.limparTudo(); pinta(); toast("Dados apagados."); } return; }
    if (has("data-exportar")) return baixarArq("graos-copia.json", Graos.exportar(), "application/json");
    if (d.csv) return baixarArq(d.csv === "estoque" ? "estoque.csv" : "movimentos.csv", d.csv === "estoque" ? Graos.csvEstoque() : Graos.csvMovimentos(), "text/csv;charset=utf-8");
    if (has("data-sync")) { toast("Sincronizando..."); return Graos.sincronizar().then(function (ok) { pinta(); toast(ok ? "Sincronizado." : (Graos.estado.msg || "Não sincronizou.")); }); }
    if (has("data-sair")) { if (confirm("Sair da conta? Alterações ainda não enviadas serão perdidas neste aparelho.")) { Graos.sair(); S.lid = null; pinta(); } return; }
    if (has("data-troca")) { S.auth = S.auth === "criar" ? "entrar" : "criar"; return pinta(); }
    if (has("data-entrar")) return fazLogin();
    if (has("data-local-modo")) { Graos.setModo("local"); S.tab = "hoje"; return pinta(); }
    if (has("data-entrarnuvem")) { Graos.setModo(""); return pinta(); }
    if (has("data-salvarnome")) { Graos.D().cfg.nome = $("#x-nome").value.trim().slice(0, 50); Graos.salvar(); pinta(); return toast("Nome salvo."); }
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.id === "fmes") { S.mes = t.value; return pinta(); }
    if (t.id === "x-imp" && t.files && t.files[0]) { var fr = new FileReader(); fr.onload = function () { try { Graos.importar(fr.result); pinta(); toast("Cópia restaurada."); } catch (er) { toast("Arquivo inválido."); } }; fr.readAsText(t.files[0]); }
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.target.id === "l-senha" || e.target.id === "l-email")) { e.preventDefault(); fazLogin(); } });
  window.addEventListener("online", function () { Graos.sincronizar(); });
  setInterval(function () { if (!S.form && S.tab !== "lancar") Graos.sincronizar(); }, 60000);
  ir("hoje"); if (Graos.logado()) Graos.sincronizar();
})();
