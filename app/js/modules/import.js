(function () {
  const P = window.PCP,
    { esc, fmtDate, fmtNum } = P.util,
    U = P.ui,
    repo = P.repo('pedidos'),
    mrepo = P.repo('maquinas');
  let cache = null; // {file, aoa}

  async function render(root) {
    root.innerHTML = `<h1>Importar pedidos (Excel)</h1><p class="sub">Use sua planilha habitual (.xlsx). O Nº da OF pode ficar em branco; nesse caso, a entrada será provisória. Nada é gravado sem sua confirmação.</p>${P.excel.aviso()}
      <div class="bar"><input type="file" id="f" accept=".xlsx,.xls"><label class="chk"><input type="checkbox" id="upd" checked> Atualizar OFs e registros provisórios já cadastrados</label><button id="tpl">Baixar modelo opcional</button></div><div id="out"></div>`;
    const out = root.querySelector('#out');
    const analyse = async () => {
      if (!cache) return;
      const [orders, machines] = await Promise.all([repo.list(), mrepo.list()]);
      const res = P.excel.parseOrders(cache.aoa, { orders, machines, atualizar: root.querySelector('#upd').checked });
      preview(out, res, cache.name);
    };
    root.querySelector('#tpl').onclick = () => {
      try {
        P.excel.save(P.excel.templateSheets(), 'modelo_importacao_pedidos.xlsx');
      } catch (e) {
        U.toast(e.message, 'err');
      }
    };
    root.querySelector('#upd').onchange = analyse;
    root.querySelector('#f').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const r = await P.excel.readFile(file);
        cache = { aoa: r.aoa, name: file.name };
        await analyse();
      } catch (err) {
        cache = null;
        out.innerHTML = U.errBox(['Não foi possível ler o arquivo: ' + err.message]);
      }
    };
    if (cache) analyse();
  }
  function preview(out, res, fileName) {
    const ok = res.rows.filter((r) => !r.errors.length),
      bad = res.rows.length - ok.length,
      warn = res.rows.filter((r) => !r.errors.length && r.warnings.length).length,
      semOF = ok.filter((r) => !r.show.numeroOF).length;
    const allErr = res.rows.flatMap((r) => r.errors.map((e) => `Erro na linha ${r.row}, campo ${e.campo}: ${e.msg}`));
    out.innerHTML = `${res.fatal.length ? U.errBox(res.fatal) : ''}${res.avisos.map((a) => `<div class="warnbox">${esc(a)}</div>`).join('')}
      ${
        res.rows.length
          ? `<div class="kpis"><div class="kpi"><b>${res.rows.length}</b>linhas lidas</div><div class="kpi"><b>${ok.length}</b>válidas${warn ? ` (${warn} com aviso)` : ''}</div><div class="kpi"><b>${bad}</b>com erro</div><div class="kpi"><b>${semOF}</b>sem Nº OF (provisórias)</div></div>
      ${
        bad
          ? `<div class="errbox"><b>${bad} linha(s) com erro não serão importadas:</b><ul>${allErr
              .slice(0, 40)
              .map((m) => `<li>${esc(m)}</li>`)
              .join(
                ''
              )}${allErr.length > 40 ? `<li>…e mais ${allErr.length - 40} erro(s). Veja a coluna “Mensagens”.</li>` : ''}</ul></div>`
          : ''
      }
      <div class="bar" style="margin-top:12px"><button class="primary" id="go" ${ok.length ? '' : 'disabled'}>Importar ${ok.length} linha(s) válida(s)</button></div>
      <div class="tw"><table><thead><tr><th>Linha</th><th>Situação</th><th>Nº OF</th><th>Pedido</th><th>Cliente</th><th>Produto</th><th class="num">Qtd.</th><th>Prazo / situação</th><th>Localidade</th><th>Prior.</th><th>Mensagens</th></tr></thead><tbody>${res.rows
        .map(
          (
            r
          ) => `<tr class="${r.errors.length ? 'err' : r.warnings.length ? 'warn' : ''}"><td>${r.row}</td><td>${r.errors.length ? '<b>Erro</b>' : r.action === 'atualizar' ? 'Atualizar' : 'Novo'}</td><td>${r.show.numeroOF ? esc(r.show.numeroOF) : '<strong class="mut">Pendente</strong>'}</td><td>${esc(r.show.numero)}</td><td>${esc(r.show.cliente)}</td><td>${esc(r.show.produto)}</td><td class="num">${fmtNum(r.show.qtdSolicitada)}</td><td>${fmtDate(r.show.prazoEntrega) || esc(r.show.situacaoInformada) || '<span class="mut">Pendente</span>'}</td><td>${esc(r.show.localidadeEntrega)}</td><td>${esc(r.show.prioridade)}</td>
      <td>${[...r.errors.map((e) => `<p class="msg"><b>${esc(e.campo)}:</b> ${esc(e.msg)}</p>`), ...r.warnings.map((w) => `<p class="msg">Aviso: ${esc(w)}</p>`)].join('')}</td></tr>`
        )
        .join('')}</tbody></table></div>`
          : ''
      }`;
    const go = out.querySelector('#go');
    if (!go) return;
    go.onclick = async () => {
      const okc = await U.confirm(
        'Confirmar importação',
        `Serão gravadas <b>${ok.length}</b> linha(s) (${ok.filter((r) => r.action === 'novo').length} novas, ${ok.filter((r) => r.action === 'atualizar').length} atualizações, ${semOF} provisórias sem Nº OF).${bad ? ` <b>${bad}</b> linha(s) com erro <b>não</b> serão importadas.` : ''}`,
        'Importar'
      );
      if (!okc) return;
      const n = await repo.importMany(
        ok.map((r) => ({ data: r.data, id: r.id })),
        { motivo: 'Importação Excel: ' + fileName }
      );
      cache = null;
      U.toast(`Importação concluída: ${n} registro(s) gravado(s).`);
      location.hash = '#/pedidos';
      P.app.refresh();
    };
  }
  (P.modules = P.modules || {}).importar = render;
})();
