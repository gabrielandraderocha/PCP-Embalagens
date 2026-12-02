(function () {
  const P = window.PCP,
    U = P.util,
    esc = U.esc,
    fmt = U.fmtNum,
    S = P.expedicaoPCP;
  const repo = P.repo('saidasPCP');
  let filtro = 'PENDENTES',
    search = '';
  const DATE = () => U.today();
  async function render(root) {
    const [points, moves, orders] = await Promise.all([
      P.repo('apontamentosImportados').list(),
      repo.list(),
      P.repo('pedidos').list(),
    ]);
    const groups = S.aggregate(points, moves);
    const orderMap = new Map(orders.filter((o) => o.numeroOF && o.ativo !== false).map((o) => [S.key(o.numeroOF), o]));
    const pendentes = groups.filter((g) => g.saldo > 0);
    const total = (arr) => arr.reduce((a, g) => a + g.saldo, 0);
    root.innerHTML = `<div class="av-heading"><div><p class="av-eyebrow">EXPEDIÇÃO · PCP</p><h1>Prontos para saída</h1><p class="sub">ACABAMENTO/EXP confirma a produção pronta. Entrega ou retirada precisa de baixa separada.</p></div></div>
  <div class="av-notice"><b>Regra:</b> importar ACABAMENTO/EXP não significa entregar. O saldo pronto é calculado por OF: finalizações importadas menos saídas confirmadas. Este módulo não altera automaticamente o status dos pedidos do PCP.</div>
  <div class="kpis"><div class="kpi"><b>${pendentes.length}</b>OFs aguardando saída</div><div class="kpi"><b>${fmt(total(pendentes))}</b>Unidades prontas no saldo</div><div class="kpi"><b>${fmt(groups.reduce((a, g) => a + g.finalizado, 0))}</b>Unidades finalizadas (histórico)</div><div class="kpi"><b>${fmt(groups.reduce((a, g) => a + g.saidas, 0))}</b>Unidades com saída registrada</div></div>
  <section class="pi-panel"><h2>Registrar entrega ou retirada</h2><p class="sub">Selecione uma OF com saldo pronto. Admite saída parcial; mantenha comprovante de transporte ou retirada.</p>
  <div class="pi-filters"><label>OF pronta<select id="ex-of"><option value="">Selecione a OF</option>${pendentes.map((g) => `<option value="${esc(g.key)}">OF ${esc(g.numeroOF)} · ${fmt(g.saldo)} disponíveis · ${esc(g.cliente)}</option>`).join('')}</select></label><label>Tipo de saída<select id="ex-tipo"><option value="ENTREGA">Saída para entrega</option><option value="RETIRADA">Coleta pelo cliente</option></select></label><label>Quantidade<input type="number" min="1" step="1" id="ex-quantidade" placeholder="Quantidade retirada"></label><label>Data<input type="date" id="ex-data" value="${DATE()}"></label><label>Responsável / transportadora<input id="ex-responsavel" maxlength="120" placeholder="Quem retirou / transportou"></label><label>Comprovante / observação<input id="ex-obs" maxlength="250" placeholder="Nº canhoto, NF ou observação"></label></div>
  <div class="bar"><button id="ex-save" class="primary" ${pendentes.length ? '' : 'disabled'}>Confirmar saída</button></div><div id="ex-feedback"></div></section>
  <section class="pi-panel"><div class="av-heading"><h2>Controle das OFs finalizadas</h2></div><div class="pi-filters"><label>Exibir<select id="ex-filter"><option value="PENDENTES">Aguardando saída</option><option value="TODAS">Todas</option><option value="DESPACHADO">Totalmente despachadas</option></select></label><label>Buscar OF / cliente / produto<input id="ex-search" placeholder="Ex.: 3.189" value="${esc(search)}"></label></div><div id="ex-table"></div></section>
  <section class="pi-panel"><h2>Histórico de saídas</h2><div class="tw"><table><thead><tr><th>Data</th><th>OF</th><th>Tipo</th><th>Quantidade</th><th>Responsável</th><th>Observação</th></tr></thead><tbody>${
    [...moves]
      .sort((a, b) => b.data.localeCompare(a.data))
      .map(
        (m) =>
          `<tr><td>${esc(U.fmtDate(m.data))}</td><td>${esc(m.numeroOF)}</td><td>${m.tipo === 'RETIRADA' ? 'Coleta pelo cliente' : 'Saída para entrega'}</td><td>${fmt(m.quantidade)}</td><td>${esc(m.responsavel)}</td><td>${esc(m.observacao)}</td></tr>`
      )
      .join('') || '<tr><td colspan="6">Nenhuma saída confirmada.</td></tr>'
  }</tbody></table></div></section>`;
    const qs = (s) => root.querySelector(s);
    qs('#ex-filter').value = filtro;
    const show = () => {
      filtro = qs('#ex-filter').value;
      search = qs('#ex-search').value;
      const sub = groups.filter(
        (g) =>
          (filtro === 'TODAS' ||
            (filtro === 'DESPACHADO' && g.saldo === 0) ||
            (filtro === 'PENDENTES' && g.saldo > 0)) &&
          U.norm([g.numeroOF, g.cliente, g.referencia].join(' ')).includes(U.norm(search))
      );
      qs('#ex-table').innerHTML =
        `<div class="tw"><table><thead><tr><th>OF</th><th>Cliente / Produto</th><th>Finalizado</th><th>Saiu</th><th>Saldo pronto</th><th>Situação</th><th>Data da última finalização</th><th>Pedido PCP</th></tr></thead><tbody>${sub.map((g) => `<tr><td><b>${esc(g.numeroOF)}</b></td><td>${esc(g.cliente)}<small class="mut" style="display:block">${esc(g.referencia)}</small></td><td>${fmt(g.finalizado)}</td><td>${fmt(g.saidas)}</td><td><b>${fmt(g.saldo)}</b></td><td>${g.saldo === 0 ? 'Saída concluída' : g.saidas ? 'Saída parcial · pronto para saída' : 'Pronto · aguardando saída'}</td><td>${esc(U.fmtDate(g.ultimaFinalizacao))}</td><td>${orderMap.has(g.key) ? 'Cadastrada' : 'Não cadastrada'}</td></tr>`).join('') || '<tr><td colspan="8">Nenhuma OF encontrada.</td></tr>'}</tbody></table></div>`;
    };
    qs('#ex-filter').onchange = show;
    qs('#ex-search').oninput = show;
    show();
    qs('#ex-of').onchange = () => {
      const g = groups.find((x) => x.key === qs('#ex-of').value);
      qs('#ex-quantidade').value = g ? g.saldo : '';
    };
    qs('#ex-save').onclick = async () => {
      const of = qs('#ex-of').value,
        tipo = qs('#ex-tipo').value,
        quantidade = Number(qs('#ex-quantidade').value),
        data = qs('#ex-data').value,
        responsavel = qs('#ex-responsavel').value.trim(),
        observacao = qs('#ex-obs').value.trim();
      try {
        S.validarSaida(of, quantidade, tipo, data, groups);
        if (!responsavel) throw Error('Informe quem retirou ou transportou.');
        const g = groups.find((x) => x.key === of);
        const confirm = await P.ui.confirm(
          'Confirmar saída',
          `Registrar ${fmt(quantidade)} unidade(s) da OF ${esc(g.numeroOF)} como ${tipo === 'RETIRADA' ? 'retiradas pelo cliente' : 'despachadas para entrega pela Embalagens Modelo'} em ${U.fmtDate(data)}? Essa operação não será revertida automaticamente.`,
          'Confirmar saída'
        );
        if (!confirm) return;
        // Revalidação na gravação, caso a tela tenha sido aberta antes de outra atualização.
        const [freshPoints, freshMoves] = await Promise.all([P.repo('apontamentosImportados').list(), repo.list()]);
        S.validarSaida(of, quantidade, tipo, data, S.aggregate(freshPoints, freshMoves));
        await repo.create(
          {
            numeroOF: g.numeroOF,
            tipo,
            quantidade,
            data,
            responsavel,
            observacao,
            registradoPor: P.session.usuario(),
            origem: 'BAIXA_MANUAL_PCP',
          },
          { motivo: 'Saída confirmada pelo PCP' }
        );
        P.ui.toast('Saída registrada com sucesso.');
        await render(root);
      } catch (e) {
        qs('#ex-feedback').innerHTML = `<div class="errbox">${esc(e.message)}</div>`;
      }
    };
  }
  (P.modules = P.modules || {})['expedicao-pcp'] = render;
})();
