(function () {
  const P = window.PCP,
    U = P.util,
    S = P.producaoImportada,
    repo = P.repo('apontamentosImportados');
  const { esc, fmtNum, fmtDate } = U;
  let preview = null,
    fil = { date: '', machine: '', search: '', only: 'all' };
  const MAP_KEY = 'producao_mapa_maquinas_v1';
  const mapRead = async () => {
    const cfg = await P.storage.load('config');
    return { ...(cfg.find((x) => x.chave === MAP_KEY)?.valor || {}) };
  };
  const mapSave = async (map) => {
    const cfg = await P.storage.load('config');
    const index = cfg.findIndex((x) => x.chave === MAP_KEY);
    const value = { id: 'cfg_' + MAP_KEY, chave: MAP_KEY, valor: map };
    if (index >= 0) cfg[index] = { ...cfg[index], ...value };
    else cfg.push(value);
    await P.storage.save('config', cfg);
  };
  const fmt = (n) => (n == null ? '—' : fmtNum(n)),
    dateLabel = (x) => fmtDate(x) || x;
  const csvCell = (x) => '"' + String(x ?? '').replace(/"/g, '""') + '"';
  function exportCsv(rows) {
    const cols = [
      ['data', 'Data referência'],
      ['turno', 'Turno'],
      ['codigoMaquina', 'Código máquina origem'],
      ['maquina', 'Máquina'],
      ['numeroOF', 'Nº OF'],
      ['pedido', 'Qt pedido'],
      ['quantidade', 'Qt produzida'],
      ['refugo', 'Refugo'],
      ['inicio', 'Início'],
      ['fim', 'Fim'],
      ['tempo', 'Tempo'],
      ['chaveOrigem', 'Chave origem'],
      ['operador', 'Operador'],
      ['kgProduzido', 'Kg produzido'],
      ['m2Produzidos', 'M² produzidos'],
      ['cliente', 'Cliente'],
      ['referencia', 'Referência'],
    ];
    const data = [
      cols.map((x) => csvCell(x[1])).join(';'),
      ...rows.map((r) => cols.map(([k]) => csvCell(r[k])).join(';')),
    ].join('\r\n');
    U.download(new Blob(['\uFEFF' + data], { type: 'text/csv;charset=utf-8' }), 'pcp-producao-importada.csv');
  }
  function summary(rows) {
    const finais = rows.filter(S.isFinalizacao),
      operacoes = rows.filter((r) => !S.isFinalizacao(r));
    const sum = (items, key) => items.reduce((a, r) => a + (Number(r[key]) || 0), 0);
    return {
      entries: rows.length,
      ofs: new Set(rows.map((r) => r.numeroOF)).size,
      operacoes: sum(operacoes, 'quantidade'),
      finalizada: sum(finais, 'quantidade'),
      pontosOperacoes: operacoes.length,
      pontosFinalizados: finais.length,
      refugo: sum(operacoes, 'refugo'),
      refugoFinalizacao: sum(finais, 'refugo'),
    };
  }
  function kpis(x) {
    return `<div class="kpis"><div class="kpi"><b>${fmt(x.operacoes)}</b>Unidades nas máquinas (operações)</div><div class="kpi"><b>${fmt(x.finalizada)}</b>Produção finalizada — PCP</div><div class="kpi"><b>${x.ofs}</b>OFs distintas</div><div class="kpi"><b>${x.entries}</b>Apontamentos</div><div class="kpi"><b>${fmt(x.refugo)}</b>Refugo nas máquinas</div><div class="kpi"><b>${x.pontosFinalizados}</b>Lançamentos finais do PCP</div></div>${x.refugoFinalizacao ? `<p class="warnbox">${fmt(x.refugoFinalizacao)} unidade(s) de refugo constam no setor de finalização. Conferir classificação antes de consolidar perdas.</p>` : ''}`;
  }
  function table(rows, showIssues = false) {
    return `<div class="tw"><table><thead><tr>${showIssues ? '<th>Linha / revisão</th>' : ''}<th>Data</th><th>Máquina / Tipo</th><th>OF</th><th class="num">Pedida</th><th class="num">Produzida</th><th class="num">Diferença</th><th class="num">Refugo</th><th>Início</th><th>Fim</th><th>Cliente / Produto</th>${showIssues ? '<th>Conferência</th>' : ''}</tr></thead><tbody>${rows
      .map((r) => {
        const d = showIssues ? r.data : r;
        const delta = d.pedido == null ? null : d.quantidade - d.pedido;
        return `<tr class="${showIssues ? (r.errors.length ? 'err' : r.warnings.length ? 'warn' : '') : ''}">${showIssues ? `<td>${r.line} · ${r.duplicate ? 'Já importado' : r.errors.length ? 'Erro' : r.revisionId ? 'Revisão' : 'Novo'}</td>` : ''}<td>${esc(dateLabel(d.data))}</td><td>${esc(d.maquina)}<small class="mut" style="display:block">${S.isFinalizacao(d) ? 'FINALIZAÇÃO PCP' : 'OPERAÇÃO DE MÁQUINA'}</small>${d.maquinaId && showIssues ? '<small class="mut" style="display:block">Vinculada ao PCP</small>' : ''}</td><td><b>${esc(d.numeroOF)}</b></td><td class="num">${fmt(d.pedido)}</td><td class="num">${fmt(d.quantidade)}</td><td class="num">${delta == null ? '—' : fmt(delta)}</td><td class="num">${fmt(d.refugo)}</td><td>${esc(d.inicio?.slice(11) || '—')}</td><td>${esc(d.fim?.slice(11) || '—')}</td><td>${esc(d.cliente)}<small class="mut" style="display:block">${esc(d.referencia)}</small></td>${
          showIssues
            ? `<td>${
                r.errors
                  .concat(r.warnings)
                  .map((x) => `<div>${esc(x)}</div>`)
                  .join('') || '—'
              }</td>`
            : ''
        }</tr>`;
      })
      .join('')}</tbody></table></div>`;
  }
  async function render(root) {
    root.innerHTML = `<div class="av-heading"><div><p class="av-eyebrow">MÓDULO DE APONTAMENTOS</p><h1>Produção importada</h1><p class="sub">Excel/CSV do programa da fábrica · dados locais neste navegador</p></div><div class="av-tools"><button id="pi-export" class="ghost">Exportar CSV filtrado</button></div></div>
   <div class="av-notice"><b>Importante:</b> os dados importados ficam separados da produção manual. Não alteram pedidos, etapas concluídas nem o painel ao vivo. O código 8 (ACABAMENTO/EXP) é confirmação administrativa de produção finalizada pelo PCP e fica separado das operações das máquinas. Não somamos os dois indicadores.</div>
   <section class="pi-panel"><h2>Importar relatório de produção</h2><p class="sub">Aceita o relatório original do sistema de produção (<b>.xls</b>), XLSX ou CSV, sem modificar colunas. Confirme a prévia antes de gravar; a coluna Chave origem permite detectar revisões.</p><div class="bar"><input type="file" id="pi-file" accept=".csv,.xlsx,.xls"><button id="pi-model" class="ghost">Baixar modelo CSV</button></div><div id="pi-preview"></div></section>
   <section class="pi-panel"><div class="av-heading"><h2>Histórico de apontamentos</h2><span id="pi-count" class="mut"></span></div><div class="pi-filters"><label>Data de referência<input type="date" id="pi-date" value="${esc(fil.date)}"></label><label>Máquina<select id="pi-machine"><option value="">Todas as máquinas</option></select></label><label>Buscar OF / cliente / produto<input id="pi-search" placeholder="Ex.: 3.189" value="${esc(fil.search)}"></label><label>Exibir<select id="pi-only"><option value="all">Todos os registros</option><option value="negative">Abaixo da quantidade pedida</option><option value="final">Somente finalizações PCP</option><option value="operacoes">Somente operações de máquinas</option><option value="outside">Execução fora da data de referência</option></select></label></div><div id="pi-dashboard"></div><div id="pi-ofs"></div><div id="pi-history"></div></section>`;
    const [entries, orders, moves] = await Promise.all([
        repo.list(),
        P.repo('pedidos').list(),
        P.repo('saidasPCP').list(),
      ]),
      all = [...entries].sort(
        (a, b) => (b.data || '').localeCompare(a.data || '') || (a.maquina || '').localeCompare(b.maquina || '')
      );
    const machineSelect = root.querySelector('#pi-machine');
    [...new Set(all.map((r) => r.maquina))].sort().forEach((m) => {
      const el = document.createElement('option');
      el.value = m;
      el.textContent = m;
      machineSelect.appendChild(el);
    });
    machineSelect.value = fil.machine;
    root.querySelector('#pi-only').value = fil.only;
    const refresh = () => {
      fil = {
        date: root.querySelector('#pi-date').value,
        machine: machineSelect.value,
        search: root.querySelector('#pi-search').value,
        only: root.querySelector('#pi-only').value,
      };
      const text = U.norm(fil.search);
      const subset = all.filter(
        (r) =>
          (!fil.date || r.data === fil.date) &&
          (!fil.machine || r.maquina === fil.machine) &&
          (!text || [r.numeroOF, r.cliente, r.referencia].some((x) => U.norm(x).includes(text))) &&
          (fil.only !== 'negative' || (r.pedido != null && r.quantidade < r.pedido)) &&
          (fil.only !== 'outside' ||
            (r.inicio && r.inicio.slice(0, 10) !== r.data) ||
            (r.fim && r.fim.slice(0, 10) !== r.data)) &&
          (fil.only !== 'final' || S.isFinalizacao(r)) &&
          (fil.only !== 'operacoes' || !S.isFinalizacao(r))
      );
      root.querySelector('#pi-count').textContent = `${subset.length} registro(s) exibido(s) de ${all.length}`;
      root.querySelector('#pi-dashboard').innerHTML = kpis(summary(subset));
      const operacoes = subset.filter((r) => !S.isFinalizacao(r));
      const machines = [...new Set(operacoes.map((r) => r.maquina))];
      root.querySelector('#pi-dashboard').insertAdjacentHTML(
        'beforeend',
        `<h3>Produção por máquina (sem finalização administrativa)</h3><div class="pi-bars">${
          machines
            .map((m) => {
              const v = operacoes.filter((r) => r.maquina === m).reduce((a, r) => a + r.quantidade, 0);
              return `<div class="pi-bar"><span>${esc(m)}</span><div><i style="width:${Math.max(0, (100 * v) / Math.max(1, ...machines.map((x) => subset.filter((r) => r.maquina === x).reduce((a, r) => a + r.quantidade, 0))))}%"></i></div><strong>${fmt(v)}</strong></div>`;
            })
            .join('') || '<p class="mut">Nenhuma produção no filtro selecionado.</p>'
        }</div>`
      );
      // Consolidação é recalculada de TODOS os apontamentos por OF; filtrar a data
      // desta tela não pode zerar o acumulado histórico de um pedido.
      const consolidado = P.consolidacaoOF.consolidate(entries, orders, moves);
      const q = U.norm(fil.search);
      const visible = consolidado.filter(
        (g) => !q || [g.of, g.cliente, g.referencia].some((v) => U.norm(v).includes(q))
      );
      const statuses = {
        SEM_META: 'Pedido não informado',
        SEM_FINALIZACAO: 'Sem finalização PCP',
        PARCIAL: 'Parcial (abaixo de 90%)',
        DENTRO_MARGEM: 'Dentro da margem (90–110%)',
        ACIMA_MARGEM: 'Acima de 110%',
      };
      root.querySelector('#pi-ofs').innerHTML =
        `<h3>Consolidado por OF — acumulado de todas as datas</h3><p class="sub">Cada OF aparece uma vez. Lançamentos da mesma OF são somados na etapa correta. A margem de ±10% incide sobre a quantidade finalizada pelo PCP, nunca sobre cada apontamento ou sobre a soma de máquinas.</p><div class="tw"><table><thead><tr><th>OF</th><th>Cliente</th><th class="num">Pedido</th><th class="num">Finalizado PCP</th><th class="num">Saídas</th><th class="num">Pronto na fábrica</th><th class="num">%</th><th>Situação</th><th>Apontamentos</th></tr></thead><tbody>${visible.map((g) => `<tr><td><b>${esc(g.of)}</b></td><td>${esc(g.cliente)}</td><td class="num">${fmt(g.pedido || null)}</td><td class="num">${fmt(g.finalizado)}</td><td class="num">${fmt(g.saidas)}</td><td class="num">${fmt(g.saldoPronto)}</td><td class="num">${g.percentual === null ? '—' : g.percentual.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%'}</td><td>${esc(statuses[g.status])}</td><td><details><summary>${g.registros.length} lançamento(s)</summary><div>${g.registros.map((r) => `<div>${esc(dateLabel(r.data))} · ${esc(r.maquina)} · ${fmt(r.quantidade)} un. ${S.isFinalizacao(r) ? '(Finalização PCP)' : '(Operação)'}</div>`).join('')}</div></details></td></tr>`).join('')}</tbody></table></div>`;
      root.querySelector('#pi-history').innerHTML = '<h3>Histórico detalhado de apontamentos</h3>' + table(subset);
      root.querySelector('#pi-export').onclick = () => exportCsv(subset);
    };
    ['pi-date', 'pi-machine', 'pi-search', 'pi-only'].forEach((k) =>
      root.querySelector('#' + k).addEventListener(k === 'pi-search' ? 'input' : 'change', refresh)
    );
    refresh();
    root.querySelector('#pi-model').onclick = () => {
      const sample =
        'Data referência;Turno;Maq;Nome maquina;Número OF;Qt pedido;Qt produzida;Diferença q;Refugo;Tempo;Início produção;Fim produção;Referência;Cliente\r\n09/11/2026;1;1;FLEXO 1830X6;3.129;500;504;4;4;01:27:19;09/11/2026 07:52:00;09/11/2026 09:19:19;CX.ALFA MODELO N08;CLIENTE ALFA';
      U.download(new Blob(['\uFEFF' + sample], { type: 'text/csv;charset=utf-8' }), 'modelo_producao_pcp.csv');
    };
    const previewEl = root.querySelector('#pi-preview');
    root.querySelector('#pi-file').onchange = async (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      preview = null;
      previewEl.innerHTML = '<p>Processando arquivo...</p>';
      try {
        if (file.size > 12 * 1024 * 1024)
          throw Error('Arquivo muito grande (limite 12 MB). Divida o relatório em períodos menores.');
        const [rows, previous, machines, orders, savedMap] = await Promise.all([
          S.read(file),
          repo.list({ inativos: true }),
          P.repo('maquinas').list(),
          P.repo('pedidos').list(),
          mapRead(),
        ]);
        const currentMap = { ...savedMap };
        const draw = () => {
          preview = S.parse(rows, { existing: previous, machines, orders, machineMap: currentMap });
          const sources = [...new Set(preview.rows.map((r) => r.data.maquina))].filter(Boolean);
          const mappingBlock = `<section class="pi-panel"><h3>Relacionar máquinas do relatório ao cadastro do PCP</h3><p class="sub">Selecione a máquina correspondente uma única vez. Os nomes do relatório serão preservados; sua escolha ficará salva no backup JSON do PCP. Não utilize o número da coluna "Maq" como código interno.</p><div class="pi-map-grid">${sources
            .map((source, i) => {
              const id = currentMap[S.normalizeMachine(source)] || '';
              return `<label>${esc(source)}<select data-pi-map="${i}"><option value="">Não vincular por enquanto</option>${machines
                .filter((m) => m.ativo !== false)
                .map(
                  (m) =>
                    `<option value="${esc(m.id)}" ${m.id === id ? 'selected' : ''}>${esc(m.codigo)} — ${esc(m.nome)}</option>`
                )
                .join('')}</select></label>`;
            })
            .join(
              ''
            )}</div><p class="sub">${sources.filter((source) => !preview.rows.find((r) => r.data.maquina === source)?.data.maquinaId && !S.isFinalizacao(preview.rows.find((r) => r.data.maquina === source)?.data)).length} nome(s) ainda sem vínculo. Os apontamentos podem ser importados sem vínculo. ACABAMENTO/EXP é finalização administrativa e não precisa de máquina vinculada.</p></section>`;
          const novel = preview.rows.filter((r) => !r.errors.length && !r.duplicate),
            invalid = preview.rows.filter((r) => r.errors.length),
            duplicates = preview.rows.filter((r) => r.duplicate && !r.errors.length);
          previewEl.innerHTML = `${mappingBlock}${preview.fatal.map((e) => `<div class="errbox">${esc(e)}</div>`).join('')}<div class="kpis"><div class="kpi"><b>${preview.rows.length}</b>Linhas encontradas</div><div class="kpi"><b>${novel.length}</b>Novos registros válidos</div><div class="kpi"><b>${duplicates.length}</b>Já importados</div><div class="kpi"><b>${invalid.length}</b>Com erro</div></div>
     ${novel.length ? `<div class="bar"><button class="primary" id="pi-commit">Confirmar ${novel.length} apontamento(s) novo(s)/revisado(s)</button></div>` : ''}${table(preview.rows, true)}<p class="sub">Avisos não impedem a importação. Registros com erro não são gravados. As operações das máquinas e o código 8 (produção finalizada pelo PCP) serão contabilizados separadamente. O histórico anterior também será interpretado por esta regra.</p>`;
          previewEl.querySelectorAll('[data-pi-map]').forEach((el) =>
            el.addEventListener('change', () => {
              const source = sources[Number(el.dataset.piMap)];
              const key = S.normalizeMachine(source);
              if (el.value) currentMap[key] = el.value;
              else delete currentMap[key];
              draw();
            })
          );
          previewEl.querySelector('#pi-commit')?.addEventListener('click', async () => {
            const yes = await P.ui.confirm(
              'Importação de produção',
              `Importar ${novel.length} apontamento(s) do arquivo <b>${esc(file.name)}</b>? Os pedidos e a produção manual não serão modificados.`,
              'Importar'
            );
            if (!yes) return;
            try {
              // Rechecagem antes da gravação para evitar reimportação em cliques sucessivos.
              const latest = await repo.list({ inativos: true });
              const current = new Set(latest.map((x) => x.chave));
              const sourceIndex = new Map(latest.filter((x) => x.chaveOrigem).map((x) => [String(x.chaveOrigem), x]));
              const adding = novel
                .filter((r) => {
                  const prev = r.data.chaveOrigem && sourceIndex.get(r.data.chaveOrigem);
                  return prev ? S.fingerprint(prev) !== S.fingerprint(r.data) : !current.has(r.data.chave);
                })
                .map((r) => {
                  const prev = r.data.chaveOrigem && sourceIndex.get(r.data.chaveOrigem);
                  return { ...r, revisionId: prev ? prev.id : r.revisionId };
                });
              await mapSave(currentMap);
              if (adding.length)
                await repo.importMany(
                  adding.map((r) => ({
                    id: r.revisionId || undefined,
                    data: {
                      ...r.data,
                      arquivoOrigem: file.name,
                      importadoEm: U.nowISO(),
                      tipoApontamento: S.classify(r.data),
                      origem: 'EXCEL_CSV',
                      observacaoImportacao: r.warnings.join('; '),
                    },
                  })),
                  { motivo: 'Produção importada: ' + file.name }
                );
              preview = null;
              P.ui.toast(`${adding.length} registro(s) importado(s).`);
              await render(root);
            } catch (e) {
              P.ui.toast('Não foi possível gravar: ' + e.message, 'err');
            }
          });
        };
        draw();
      } catch (e) {
        previewEl.innerHTML = `<div class="errbox">${esc(e.message)}</div>`;
      }
    };
  }
  (P.modules = P.modules || {})['producao-importada'] = render;
})();
