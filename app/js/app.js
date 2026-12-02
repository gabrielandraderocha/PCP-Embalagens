(function () {
  const P = window.PCP,
    { esc } = P.util;
  const SOMENTE_LEITURA = window.PCP_PAINEL_SOMENTE_LEITURA === true;
  const ROUTES = SOMENTE_LEITURA
    ? [
        ['ao-vivo', 'Produção ao Vivo'],
        ['indicadores', 'Indicadores'],
      ]
    : [
        ['programacao', 'Programação diária'],
        ['entregas', 'Programação de entregas'],
        ['chapas', 'Estoque de chapas'],
        ['indicadores', 'Indicadores'],
        ['producao-importada', 'Produção importada'],
        ['expedicao-pcp', 'Prontos / Saídas'],
        ['metas-peso', 'Metas em toneladas'],
        ['maquinas', 'Máquinas'],
        ['pedidos', 'Pedidos'],
        ['importar', 'Importar Excel'],
        ['exportar', 'Exportar Excel'],
        ['historico', 'Histórico'],
        ['sistema', 'Sistema'],
      ];
  const nav = document.getElementById('nav');
  let root = document.getElementById('view');
  const AUTH = () => P.auth || { modo: 'local', podeTela: () => true, editaTela: () => true, podeGravar: () => true };
  const rotas = () => {
    const a = AUTH();
    const r = ROUTES.filter(([k]) => a.podeTela(k));
    if (a.modo === 'servidor' && a.usuario && a.usuario.admin && !SOMENTE_LEITURA) r.push(['usuarios', 'Usuários']);
    return r;
  };
  async function route() {
    if (P.painelTimer) {
      clearInterval(P.painelTimer);
      P.painelTimer = null;
    }
    // "Produção ao Vivo" fica fora do menu até a produção ter acesso ao sistema; continua abrindo por #/ao-vivo.
    const OCULTAS = SOMENTE_LEITURA ? [] : [['ao-vivo', 'Produção ao Vivo']];
    const RT = rotas(),
      key = location.hash.replace(/^#\/?/, '') || RT[0][0],
      r = RT.find((x) => x[0] === key) || (AUTH().podeTela(key) ? OCULTAS.find((x) => x[0] === key) : null) || RT[0];
    nav.innerHTML = RT.map(([k, l]) => `<a href="#/${k}"${k === r[0] ? ' class="on"' : ''}>${l}</a>`).join('');
    nav.classList.remove('open');
    // Quem só visualiza a tela vê o aviso e não encontra os botões de alteração (o servidor também recusa a gravação).
    const ro = !AUTH().editaTela(r[0]);
    root.classList.toggle('somente-ver', ro);
    if (!SOMENTE_LEITURA && P.pesoAuto && AUTH().podeGravar('pedidos')) {
      try {
        await P.pesoAuto.preencherPedidos();
      } catch (e) {
        console.error('Peso automático:', e);
      }
    }
    if (ro && r[0] === 'importar') {
      root.innerHTML =
        '<h1>Importar Excel</h1><div class="srv-ro">👁 Você não tem permissão para importar a planilha de pedidos. Peça liberação ao administrador.</div>';
      return;
    }
    try {
      await P.modules[r[0]](root);
      if (ro)
        root.insertAdjacentHTML(
          'afterbegin',
          '<div class="srv-ro">👁 Você tem acesso só para <b>visualizar</b> esta tela. Para alterar, peça liberação ao administrador.</div>'
        );
    } catch (e) {
      console.error(e);
      root.innerHTML = `<div class="errbox">Erro ao abrir a tela: ${esc(e.message)}</div>`;
    }
  }
  P.app = {
    somenteLeitura: SOMENTE_LEITURA,
    refresh: route,
    who: () => {
      const w = document.getElementById('who'),
        a = AUTH();
      if (a.modo === 'servidor') {
        const sub = document.querySelector('.brand small');
        if (sub) sub.textContent = 'Programação · Entregas · Indicadores · servidor da rede';
        document.title = 'PCP Embalagens';
        w.innerHTML = `<span>${P.util.esc(P.session.usuario())}${a.usuario.admin ? ' · administrador' : ''}</span> <button class="ghost srv-btn" id="srvSenha">Trocar senha</button> <button class="ghost srv-btn" id="srvSair">Sair</button>`;
        w.querySelector('#srvSenha').onclick = () => a.trocarSenha();
        w.querySelector('#srvSair').onclick = () => a.sair();
        return;
      }
      w.textContent = P.session.usuario() + (P.storage.persistente === false ? ' · dados temporários' : '');
    },
  };
  document.getElementById('menuBtn').onclick = () => nav.classList.toggle('open');
  window.addEventListener('hashchange', () => {
    if (document.getElementById('view')) route();
  });
  (async () => {
    if (P.auth && !(await P.auth.iniciar())) return; // tela de login / criação do administrador
    root = document.getElementById('view');
    try {
      if (!SOMENTE_LEITURA && (AUTH().modo !== 'servidor' || AUTH().usuario.admin)) await P.seed.ensure();
    } catch (e) {
      console.error('Falha ao carregar dados TESTE:', e);
    }
    // Portfólio: no GitHub Pages (ou com ?demo=1) carrega dados fictícios para mostrar o sistema funcionando.
    try {
      if (P.demo && P.demo.ativo() && AUTH().modo !== 'servidor') {
        P.demo.faixa();
        if (await P.demo.carregar()) P.ui.toast('Demonstração carregada com dados fictícios.');
      }
    } catch (e) {
      console.error('Demonstração:', e);
    }
    try {
      P.app.who();
    } catch (e) {
      console.error(e);
    }
    if (P.storage.persistente === false)
      P.ui.toast('Armazenamento do navegador indisponível: os dados valem só até fechar esta aba.', 'err');
    route();
    // Estoque de chapas: não usa mais o MDMBox (o saldo vem do inventário). Para religar a leitura automática, descomente a linha abaixo.
    // try { if (!SOMENTE_LEITURA && P.mdmboxChapas) P.mdmboxChapas.iniciar(); } catch (e) { console.error('MDMBox chapas:', e); }
    try {
      if (!SOMENTE_LEITURA && P.mdmboxProducao) P.mdmboxProducao.iniciar();
    } catch (e) {
      console.error('MDMBox produção:', e);
    }
  })();
})();
