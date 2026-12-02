/* Indicadores e exportações offline. Dados lançados manualmente pelo PCP. */
(function () {
  const P = window.PCP,
    U = P.util,
    I = P.indicadores,
    { esc, fmtNum, fmtDate, fmtDateTime } = U;
  const readOnly = () => !!P.app?.somenteLeitura;
  const num = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
  const pct = (v) => (v == null ? '—' : num(v) + '%');
  const signedPct = (v) => (v == null ? '—' : (v > 0 ? '+' : '') + num(v) + '%');
  const mLabel = (m) => (m ? `${m.codigo} — ${m.nome}` : 'Máquina não encontrada');
  const ofLabel = (o) =>
    o ? (o.numeroOF ? 'OF ' + o.numeroOF : 'OF pendente') + ' · Pedido ' + o.numero : 'Sem OF vinculada';
  const daysLabel = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const fmtMonth = (ym) => {
    const [y, m] = ym.split('-');
    return m + '/' + y;
  };
  const dowLabel = (a) => (a || []).map((x) => daysLabel[x]).join(', ') || 'Nenhum dia';
  const dateNow = () => U.today();
  const firstMonth = (d) => d.slice(0, 7) + '-01';
  const shiftMonths = (d, n) => {
    const [y, m] = d.split('-').map(Number);
    const x = new Date(Date.UTC(y, m - 1 + n, 1));
    return x.toISOString().slice(0, 10);
  };
  const startValue = () => firstMonth(dateNow());
  const filtro = { inicio: startValue(), fim: dateNow(), maquinaId: '' };
  let version = 0;
  const downloadsFile = 'dashboard-producao-pcp';
  async function load() {
    const [maquinas, registros, metas, pedidos, paradas] = await Promise.all([
      P.repo('maquinas').list({ inativos: true }),
      P.repo('producao').list(),
      P.repo('metasMaquinas').list(),
      P.repo('pedidos').list({ inativos: true }),
      P.repo('paradas').list(),
    ]);
    return { maquinas, registros, metas, pedidos, paradas };
  }
  const maquinasUsadas = (s) =>
    s.maquinas.filter((m) => m.ativo !== false || s.registros.some((r) => r.maquinaId === m.id));
  const errHTML = (arr) =>
    `<div class="errbox"><b>Confira as informações:</b><ul>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
  const machineOptions = (a, id = '') =>
    a
      .filter((m) => m.ativo !== false)
      .map((m) => `<option value="${esc(m.id)}"${m.id === id ? ' selected' : ''}>${esc(mLabel(m))}</option>`)
      .join('');
  const ordersOptions = (a, id = '') =>
    `<option value="">— Não vincular uma OF —</option>` +
    a
      .filter((o) => o.ativo !== false)
      .map(
        (o) =>
          `<option value="${esc(o.id)}"${id === o.id ? ' selected' : ''}>${esc(ofLabel(o))} · ${esc(o.produto || '')}</option>`
      )
      .join('');
  async function registrar(s, existing = null) {
    if (readOnly()) return;
    const machine =
      s.maquinas.find((m) => m.id === (existing?.maquinaId || filtro.maquinaId)) ||
      s.maquinas.find((m) => m.ativo !== false);
    const ms = machine ? I.metaNaData(s.metas, machine.id, existing?.data || dateNow()) : null;
    const unit = existing?.unidade || ms?.unidade || I.unidadeMaquina(machine) || '';
    const d = P.ui.open(`<form class="dlg pd-form" novalidate>
      <h2>${existing ? 'Corrigir apontamento' : 'Registrar produção realizada'}</h2>
      <p class="sub">Registre o que foi efetivamente produzido por esta máquina e nesta data. Não alteramos a quantidade acumulada no cadastro da OF automaticamente.</p>
      <label>Data da produção *<input name="data" type="date" required value="${esc(existing?.data || dateNow())}"></label>
      <label>Máquina *<select name="maquinaId" required><option value="">Selecione</option>${machineOptions(s.maquinas, existing?.maquinaId || machine?.id)}</select></label>
      <label>Quantidade produzida *<input name="quantidade" type="number" min="0" step="1" required placeholder="Ex.: 1250" value="${existing?.quantidade ?? ''}"></label>
      <label>Unidade *<input name="unidade" maxlength="45" required placeholder="Ex.: Caixas, Chapas" value="${esc(unit)}"></label>
      <label class="wide">OF relacionada (opcional)<select name="pedidoId">${ordersOptions(s.pedidos, existing?.pedidoId || '')}</select></label>
      <label>Operação<input name="operacao" maxlength="90" placeholder="Ex.: impressão, corte, vinco" value="${esc(existing?.operacao || '')}"></label>
      <label class="wide">Observações / motivo do zero<textarea name="observacao" rows="2" maxlength="500" placeholder="Ex.: parada, manutenção, setup, troca de OF">${esc(existing?.observacao || '')}</textarea></label>
      ${existing ? '<label class="wide">Motivo da correção *<input name="motivo" required maxlength="160" placeholder="Explique por que está corrigindo este apontamento"></label>' : ''}
      <p class="pd-alert">Atenção: produção na riscadeira e na impressora pode representar o mesmo lote em etapas diferentes. O dashboard não soma máquinas diferentes como se fossem caixas finais.</p>
      <div id="pd-errors" class="wide"></div>
      <div class="actions"><button type="button" data-fechar class="ghost">Cancelar</button><button type="submit" class="primary">${existing ? 'Salvar correção' : 'Registrar produção'}</button></div>
    </form>`);
    const f = d.querySelector('form');
    f.querySelector('[data-fechar]').onclick = P.ui.close;
    function syncUnit() {
      const m = s.maquinas.find((x) => x.id === f.elements.maquinaId.value),
        meta = I.metaNaData(s.metas, m?.id, f.elements.data.value);
      const auto = meta?.unidade || I.unidadeMaquina(m) || '';
      // Só sugere ao mudar máquina; jamais transforma quantidade registrada.
      if (!existing && auto) f.elements.unidade.value = auto;
      f.elements.unidade.title = meta ? 'Meta vigente: ' + meta.unidade : 'Unidade informada pelo PCP';
    }
    f.elements.maquinaId.onchange = syncUnit;
    f.elements.data.onchange = () => {
      const m = s.maquinas.find((x) => x.id === f.elements.maquinaId.value);
      const meta = I.metaNaData(s.metas, m?.id, f.elements.data.value);
      if (meta && !existing) f.elements.unidade.value = meta.unidade;
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const q = f.elements.quantidade.value.trim();
      const v = {
        data: f.elements.data.value,
        maquinaId: f.elements.maquinaId.value,
        quantidade: q === '' ? NaN : Number(q),
        unidade: I.unidade(f.elements.unidade.value),
        pedidoId: f.elements.pedidoId.value,
        operacao: f.elements.operacao.value.trim(),
        observacao: f.elements.observacao.value.trim(),
        informadoPor: existing?.informadoPor || P.session.usuario(),
      };
      const errors = I.validarRegistro(v, s.maquinas, s.metas, existing?.id || '');
      if (v.pedidoId && !s.pedidos.some((o) => o.id === v.pedidoId)) errors.push('OF selecionada não existe.');
      if (existing && !f.elements.motivo.value.trim()) errors.push('Informe o motivo da correção.');
      if (errors.length) {
        f.querySelector('#pd-errors').innerHTML = errHTML(errors);
        return;
      }
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        if (existing)
          await P.repo('producao').update(existing.id, v, {
            acao: 'corrigido',
            motivo: f.elements.motivo.value.trim(),
          });
        else await P.repo('producao').create(v, { motivo: 'Apontamento diário de produção realizado pelo PCP' });
        P.ui.close();
        P.ui.toast('Apontamento registrado no histórico.');
        P.app.refresh();
      } catch (ex) {
        btn.disabled = false;
        f.querySelector('#pd-errors').innerHTML = errHTML([ex.message]);
      }
    };
  }
  async function metaModal(s) {
    if (readOnly()) return;
    const m = s.maquinas.find((x) => x.id === filtro.maquinaId) || s.maquinas.find((x) => x.ativo !== false);
    const effective = m ? I.metaNaData(s.metas, m.id, dateNow()) : null;
    const d = P.ui.open(`<form class="dlg pd-form" novalidate>
      <h2>Definir meta diária por máquina</h2>
      <p class="sub">Não há meta automática. Informe uma meta quando tiver uma referência confiável. Cada mudança vale a partir da data escolhida; metas anteriores ficam no histórico.</p>
      <label>Máquina *<select name="maquinaId" required><option value="">Selecione</option>${machineOptions(s.maquinas, m?.id)}</select></label>
      <label>Início de vigência *<input name="inicioVigencia" type="date" required value="${esc(dateNow())}"></label>
      <label>Meta diária *<input name="metaDia" type="number" min="1" step="1" placeholder="Sem valor padrão" required></label>
      <label>Unidade *<input name="unidade" maxlength="45" required value="${esc(effective?.unidade || I.unidadeMaquina(m) || '')}"></label>
      <fieldset class="wide pd-weekdays"><legend>Dias da semana em que a meta se aplica *</legend><p class="sub2">Marque os dias em que esta máquina deverá ter meta. Nenhum dia é assumido automaticamente.</p>
      <div class="pd-days">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<label><input type="checkbox" name="wd" value="${i}">${daysLabel[i]}</label>`).join('')}</div></fieldset>
      <label class="wide">Justificativa / observações<textarea name="observacao" maxlength="500" rows="2" placeholder="Ex.: meta definida após análise dos últimos 3 meses"></textarea></label>
      <div id="pd-errors" class="wide"></div><div class="actions"><button type="button" data-fechar class="ghost">Cancelar</button><button class="primary" type="submit">Salvar meta</button></div>
    </form>`);
    const f = d.querySelector('form');
    f.querySelector('[data-fechar]').onclick = P.ui.close;
    f.elements.maquinaId.onchange = () => {
      const machine = s.maquinas.find((m) => m.id === f.elements.maquinaId.value);
      const meta = I.metaNaData(s.metas, machine?.id, f.elements.inicioVigencia.value);
      f.elements.unidade.value = meta?.unidade || I.unidadeMaquina(machine) || '';
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const v = {
        maquinaId: f.elements.maquinaId.value,
        inicioVigencia: f.elements.inicioVigencia.value,
        metaDia: f.elements.metaDia.value === '' ? NaN : Number(f.elements.metaDia.value),
        unidade: I.unidade(f.elements.unidade.value),
        diasSemana: [...f.querySelectorAll('[name=wd]:checked')].map((x) => Number(x.value)),
        observacao: f.elements.observacao.value.trim(),
        criadoPor: P.session.usuario(),
      };
      const errors = I.validarMeta(v, s.maquinas, s.metas);
      if (errors.length) {
        f.querySelector('#pd-errors').innerHTML = errHTML(errors);
        return;
      }
      const exists = s.metas.find((a) => a.maquinaId === v.maquinaId && a.inicioVigencia === v.inicioVigencia);
      if (exists) {
        const sure = await P.ui.confirm(
          'Corrigir meta na mesma data?',
          `Já existe uma meta válida a partir de ${fmtDate(v.inicioVigencia)}. A correção mudará os cálculos históricos desse período. O histórico da alteração será mantido. Confirma?`,
          'Corrigir meta'
        );
        if (!sure) return;
        // O confirm encerra o diálogo atual; salvamos os valores já capturados.
      }
      try {
        if (exists)
          await P.repo('metasMaquinas').update(exists.id, v, {
            acao: 'correção de meta',
            motivo: v.observacao || 'Correção de meta na mesma data',
          });
        else await P.repo('metasMaquinas').create(v, { motivo: 'Nova meta diária; sem efeito anterior à vigência' });
        P.ui.close();
        P.ui.toast('Meta salva com histórico de vigência.');
        P.app.refresh();
      } catch (ex) {
        P.ui.toast('Erro ao salvar meta: ' + ex.message, 'err');
      }
    };
  }
  async function removerRegistro(r) {
    if (readOnly()) return;
    const motivo = await P.ui.prompt(
      'Desconsiderar apontamento',
      'Informe o motivo. O registro não será apagado fisicamente; ficará no histórico.'
    );
    if (!motivo) return;
    if (
      !(await P.ui.confirm(
        'Desconsiderar?',
        `O apontamento de ${fmtNum(r.quantidade)} ${esc(r.unidade)} em ${fmtDate(r.data)} será excluído dos indicadores, mas ficará no histórico.`,
        'Desconsiderar'
      ))
    )
      return;
    try {
      await P.repo('producao').update(r.id, { ativo: false }, { acao: 'desconsiderado', motivo });
      P.ui.toast('Apontamento desconsiderado e registrado no histórico.');
      P.app.refresh();
    } catch (ex) {
      P.ui.toast(ex.message, 'err');
    }
  }
  function rangePreset(key) {
    const today = dateNow();
    filtro.fim = today;
    if (key === 'ontem') {
      filtro.inicio = filtro.fim = I.diaDelta(today, -1);
    } else if (key === '7dias') filtro.inicio = I.diaDelta(today, -6);
    else if (key === 'semana') {
      const dw = I.diaSemana(today);
      filtro.inicio = I.diaDelta(today, -((dw + 6) % 7));
    } else if (key === 'mes') filtro.inicio = firstMonth(today);
    else if (key === '3meses') filtro.inicio = shiftMonths(today, -2);
    else if (key === '6meses') filtro.inicio = shiftMonths(today, -5);
    else if (key === 'ano') filtro.inicio = today.slice(0, 4) + '-01-01';
  }
  function horasParadas(paradas, report) {
    const ativas = paradas.filter((p) => {
      const d = P.painel.dataLocal(p.inicio);
      return p.ativo !== false && I.diaValido(d) && d >= report.inicio && d <= report.fim;
    });
    const concluidas = ativas.filter(
      (p) =>
        p.fim &&
        Number.isFinite(Date.parse(p.fim)) &&
        Number.isFinite(Date.parse(p.inicio)) &&
        Date.parse(p.fim) >= Date.parse(p.inicio)
    );
    return {
      contagem: ativas.length,
      abertas: ativas.length - concluidas.length,
      horas: concluidas.reduce((sum, p) => sum + (Date.parse(p.fim) - Date.parse(p.inicio)) / 3600000, 0),
    };
  }
  const dashOverview = (r) => `<section class="pd-kpis">
    <article class="pd-kpi"><small>Apontamentos no período</small><strong>${num(r.apontamentos)}</strong><span>Produção informada pelo PCP</span></article>
    <article class="pd-kpi"><small>Máquinas com produção registrada</small><strong>${num(new Set(r.totais.filter((x) => x.diasApontados).map((x) => x.maquinaId)).size)}</strong><span>De ${r.maquinas} máquina(s) no filtro</span></article>
    <article class="pd-kpi"><small>Máquinas sem meta vigente</small><strong>${num(r.maquinasSemMeta)}</strong><span>Metas não são obrigatórias</span></article>
    <article class="pd-kpi"><small>Dias analisados</small><strong>${num(r.dias)}</strong><span>${fmtDate(r.inicio)} a ${fmtDate(r.fim)}</span></article>
  </section>`;
  const performanceBadge = (v) =>
    v == null
      ? '<span class="pd-muted">Sem base de comparação</span>'
      : `<span class="pd-delta ${v >= 0 ? 'up' : 'down'}">${signedPct(v)}</span>`;
  function listCards(r) {
    if (!r.totais.length) return `<div class="card pd-empty">Nenhuma máquina cadastrada para este filtro.</div>`;
    return `<div class="pd-machine-list">${r.totais
      .map((t) => {
        const un = t.unidade || 'unidade não informada';
        return `<article class="pd-machine-card"><div class="pd-machine-head"><div><b>${esc(t.codigo)}</b><span>${esc(t.nome)}</span></div><span class="pd-unit">${esc(un)}</span></div>
        <div class="pd-num">${t.total == null ? 'Sem registro' : num(t.total)}</div>
        <div class="pd-sub">Produção registrada no período · ${t.diasApontados} dia(s) com apontamento</div>
        <div class="pd-compare"><div><small>Período anterior equivalente</small><b>${num(t.anterior)}</b></div><div><small>Variação</small>${performanceBadge(t.variacaoPeriodo)}</div></div>
        <div class="pd-compare"><div><small>Média por dia apontado</small><b>${num(t.mediaDia)}</b></div><div><small>Mín. / Máx. apontados</small><b>${num(t.minimo)} / ${num(t.maximo)}</b></div></div>
        <div class="pd-progress-label"><small>Meta diária</small><b>${t.atingimento == null ? 'Não comparável' : num(t.atingimento) + '%'}</b></div>
        <div class="pd-track"><div style="width:${t.atingimento == null ? 0 : Math.min(100, Math.max(0, t.atingimento))}%"></div></div>
        <div class="pd-sub">${t.atingimento == null ? 'Sem meta aplicável e apontamento comparável' : `${num(t.realComparavel)} / ${num(t.metaComparavel)} ${esc(un)} nos dias com meta e registro`}</div>
        ${t.diasSemRegistro ? `<div class="pd-warning">${t.diasSemRegistro} dia(s) sem apontamento neste período (não são zero)</div>` : ''}
      </article>`;
      })
      .join('')}</div>`;
  }
  function chartHTML(r) {
    // Gráfico do total por dia da primeira máquina/unidade com lançamentos; se filtrar máquina escolhe a unidade cadastrada.
    const main = r.totais.find((t) => t.diasApontados > 0) || r.totais[0];
    if (!main) return '<p class="pd-muted">Nenhuma máquina no período.</p>';
    const rows = r.diarios.filter((d) => d.maquinaId === main.maquinaId && d.unidade === main.unidade);
    const filtered =
      rows.length > 65 ? rows.filter((d, i) => i % Math.ceil(rows.length / 50) === 0 || i === rows.length - 1) : rows;
    const max = Math.max(1, ...filtered.map((d) => d.quantidade || 0), ...filtered.map((d) => d.meta || 0));
    return `<div class="pd-chart-head"><div><b>${esc(main.codigo)} — ${esc(main.unidade)}</b><small>Volume diário registrado · barras sem dado ficam vazias</small></div><span>Mostrando ${filtered.length}${filtered.length < rows.length ? ' datas amostradas de ' + rows.length : ' datas'}</span></div>
      <div class="pd-chart" role="img" aria-label="Gráfico de produção por dia, ${esc(main.codigo)}">${filtered
        .map(
          (
            d
          ) => `<div class="pd-chart-bar" title="${fmtDate(d.data)} · ${d.quantidade == null ? 'Sem apontamento' : num(d.quantidade) + ' ' + d.unidade}${d.meta == null ? '' : ' · Meta ' + num(d.meta)}"><div class="pd-chart-scale">
        ${d.meta == null ? '' : `<i class="pd-goal" style="bottom:${((d.meta / max) * 100).toFixed(2)}%"></i>`}
        ${d.quantidade == null ? '<span class="pd-missing">·</span>' : `<div class="pd-fill" style="height:${((d.quantidade / max) * 100).toFixed(2)}%"></div>`}
        </div><small>${d.data.slice(8, 10)}/${d.data.slice(5, 7)}</small></div>`
        )
        .join('')}</div>
      <small class="pd-muted">Linha pontilhada: meta válida do dia. Sem registro não é contabilizado como zero. Para consultar outra máquina, use o filtro acima.</small>`;
  }
  const tableMensal = (r) =>
    r.mensais.length
      ? `<div class="tw"><table class="pd-table"><thead><tr><th>Mês</th><th>Máquina</th><th>Unidade</th><th class="num">Produção</th><th class="num">Dias registrados</th><th class="num">Média/dia registrado</th><th class="num">Menor / Maior</th><th class="num">Mês anterior</th><th class="num">Variação mensal</th><th class="num">Meta atingida</th></tr></thead><tbody>${r.mensais.map((t) => `<tr><td>${esc(fmtMonth(t.mes))}</td><td>${esc(t.codigo)}</td><td>${esc(t.unidade)}</td><td class="num">${t.dias ? num(t.total) : 'Sem registro'}</td><td class="num">${t.dias}</td><td class="num">${num(t.mediaDia)}</td><td class="num">${num(t.menor)} / ${num(t.maior)}</td><td class="num">${num(t.anterior)}</td><td class="num">${t.variacaoMes == null ? '—' : signedPct(t.variacaoMes) + (t.comparacaoParcial ? ' *' : '')}</td><td class="num">${t.atingimento == null ? '—' : num(t.atingimento) + '%'}</td></tr>`).join('')}</tbody></table></div><small class="pd-muted">A variação mensal é calculada apenas quando os dois meses completos estão no intervalo. * Alguns dias sem apontamento; compare com cautela.</small>`
      : '<p class="pd-muted">Ainda não há meses neste período.</p>';
  const tableDaily = (r, limit = 80) => {
    const full = [...r.diarios].sort((a, b) => b.data.localeCompare(a.data) || a.codigo.localeCompare(b.codigo));
    const rows = full.slice(0, limit);
    return `<div class="tw"><table class="pd-table"><thead><tr><th>Data</th><th>Máquina</th><th>Unidade</th><th class="num">Produzido</th><th class="num">Dia anterior</th><th class="num">Variação</th><th class="num">Meta</th><th class="num">Atingimento</th></tr></thead>
      <tbody>${rows.map((d) => `<tr class="${d.quantidade == null ? 'pd-no-data' : ''}"><td>${fmtDate(d.data)}</td><td>${esc(d.codigo)}</td><td>${esc(d.unidade)}</td><td class="num">${d.quantidade == null ? 'Sem registro' : num(d.quantidade)}</td><td class="num">${num(d.anterior)}</td><td class="num">${pct(d.variacaoDia)}</td><td class="num">${num(d.meta)}</td><td class="num">${pct(d.atingimento)}</td></tr>`).join('')}</tbody></table></div>
      ${r.diarios.length > limit ? `<p class="pd-muted">Exibindo as ${limit} linhas mais recentes de ${r.diarios.length}. O CSV detalhado contém todas as datas.</p>` : ''}`;
  };
  function insights(r) {
    const recorded = r.totais.filter((t) => t.diasApontados);
    const noData = r.totais.filter((t) => !t.diasApontados);
    const note = [];
    if (!recorded.length)
      note.push(
        'Ainda não existem apontamentos no período selecionado. Cadastre produção diária para começar a construir a série histórica.'
      );
    if (noData.length)
      note.push(
        `${noData.length} série(s) de máquinas sem produção registrada no período. Isso não significa que produziram zero.`
      );
    for (const t of recorded) {
      if (t.variacaoPeriodo != null && t.diasAnterior > 0) {
        note.push(
          `${t.codigo}: ${signedPct(t.variacaoPeriodo)} em relação ao período anterior equivalente (${num(t.total)} contra ${num(t.anterior)} ${t.unidade}).`
        );
      }
      if (t.atingimento != null)
        note.push(
          `${t.codigo}: ${num(t.atingimento)}% da meta nos dias que tiveram meta e apontamento (${num(t.realComparavel)} de ${num(t.metaComparavel)} ${t.unidade}).`
        );
      if (t.diasApontados >= 15 && !t.metaVigente)
        note.push(
          `${t.codigo}: já existem ${t.diasApontados} dias apontados nesta consulta. A média observada é ${num(t.mediaDia)} ${t.unidade} por dia registrado; pode servir de referência para discutir uma meta, sem aplicação automática.`
        );
    }
    return `<div class="pd-insights">${note.length ? note.map((x) => `<p>• ${esc(x)}</p>`).join('') : '<p>Não há comparações disponíveis.</p>'}</div>`;
  }
  function reportCore(r, stops) {
    return `${dashOverview(r)}<section><h2>Desempenho por máquina</h2>${listCards(r)}</section>
      <section class="card pd-chart-card"><h2>Produção diária</h2>${chartHTML(r)}</section>
      <section class="card"><h2>Comparação por mês</h2>${tableMensal(r)}</section>
      <section class="card"><h2>Comparação por dia</h2>${tableDaily(r)}</section>
      <section class="card"><h2>Análise inicial do PCP</h2>${insights(r)}</section>
      <section class="card"><h2>Paradas e manutenção</h2><p>${stops.contagem} ocorrência(s) abertas neste período, ${stops.abertas} ainda sem encerramento. Duração informada das paradas encerradas: <strong>${num(stops.horas)} hora(s)</strong>.</p>
      <p class="pd-muted">Paradas sem horário final não entram na duração. Os registros são manuais e podem estar incompletos.</p></section>`;
  }
  function standalone(r, stops) {
    const style = `body{font:14px/1.5 Arial,sans-serif;color:#203242;background:#f5f7f9;margin:0;padding:24px}header{margin-bottom:18px}h1{font-size:26px;margin:0}h2{font-size:18px;margin:18px 0 10px}.card,.pd-machine-card,.pd-kpi{background:#fff;border:1px solid #dbe3ea;border-radius:8px;padding:14px;margin-bottom:12px}.pd-kpis,.pd-machine-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.pd-kpi{display:grid;gap:3px}.pd-kpi strong{font-size:25px}.pd-machine-head,.pd-compare,.pd-chart-head{display:flex;justify-content:space-between;gap:12px}.pd-machine-head>div{display:grid}.pd-unit,.pd-sub,.pd-warning,.pd-muted,small{font-size:11px;color:#647484}.pd-num{font-size:27px;font-weight:700}.pd-compare{margin:10px 0}.pd-compare>div{display:grid}.pd-compare b{font-size:17px}.pd-delta.up{color:#197350}.pd-delta.down{color:#ad4b25}.pd-track{background:#e8eef3;height:9px;border-radius:9px;overflow:hidden}.pd-track>div{background:#31866f;height:100%}.pd-progress-label{display:flex;justify-content:space-between}.pd-chart{display:flex;gap:3px;height:190px;align-items:end;overflow:hidden}.pd-chart-bar{display:grid;flex:1;min-width:4px;height:100%;grid-template-rows:1fr auto}.pd-chart-scale{position:relative;border-bottom:1px solid #aab8c2;display:flex;align-items:end}.pd-fill{background:#397694;width:100%}.pd-goal{position:absolute;left:0;right:0;border-top:1px dashed #cd8d3b}.pd-chart-bar small{writing-mode:vertical-rl;font-size:8px;max-height:40px}.tw{overflow:auto}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border-bottom:1px solid #e1e7ec;padding:6px;text-align:left}th{background:#edf2f5}.num{text-align:right}.pd-no-data{color:#81909c}.pd-insights p{margin:5px 0}.pd-kpi span{font-size:11px;color:#647484}@media print{body{padding:0;background:#fff}.card,.pd-machine-card,.pd-kpi{break-inside:avoid}thead{display:table-header-group}}`;
    const body = reportCore(r, stops);
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>PCP Embalagens — Dashboard ${r.inicio} a ${r.fim}</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>${style}</style></head><body><header><p>EMBALAGENS MODELO · CONTROLE DA PRODUÇÃO</p><h1>Dashboard histórico</h1><p>${fmtDate(r.inicio)} a ${fmtDate(r.fim)} · comparação: ${fmtDate(r.prevInicio)} a ${fmtDate(r.prevFim)}</p><small>Relatório gerado em ${esc(new Date().toLocaleString('pt-BR'))} a partir dos dados locais. Não representa medição automática das máquinas.</small></header>${body}<footer><hr><p>Importante: dias sem apontamento não são dias de produção zero. As unidades por máquina não são somadas entre etapas. Metas são comparadas somente em dias com apontamento e meta aplicável.</p></footer></body></html>`;
  }
  function relatorio(r, s) {
    const stops = horasParadas(
      s.paradas.filter((p) => !filtro.maquinaId || p.maquinaId === filtro.maquinaId),
      r
    );
    return { stops, html: standalone(r, stops) };
  }
  function csvLink(str, name) {
    U.download(new Blob([str], { type: 'text/csv;charset=utf-8' }), name);
  }
  async function render(root) {
    const current = ++version,
      s = await load();
    if (current !== version) return;
    const available = maquinasUsadas(s);
    if (filtro.maquinaId && !available.some((m) => m.id === filtro.maquinaId)) filtro.maquinaId = '';
    let r,
      warning = '';
    try {
      r = I.analizar(filtro, available, s.registros, s.metas);
    } catch (e) {
      warning = e.message;
      filtro.inicio = startValue();
      filtro.fim = dateNow();
      r = I.analizar(filtro, available, s.registros, s.metas);
    }
    const report = relatorio(r, s),
      readonly = readOnly();
    const entries = s.registros
      .filter((x) => x.data >= r.inicio && x.data <= r.fim && (!filtro.maquinaId || x.maquinaId === filtro.maquinaId))
      .sort((a, b) => b.data.localeCompare(a.data) || String(b.atualizadoEm).localeCompare(String(a.atualizadoEm)))
      .slice(0, 30);
    root.innerHTML = `<div class="pd-heading"><div><p class="av-eyebrow">EMBALAGENS MODELO · INTELIGÊNCIA DA PRODUÇÃO</p><h1>Indicadores &amp; Relatórios</h1><p class="sub">Acompanhamento histórico do PCP por máquina, dia, semana e mês. Apenas dados efetivamente registrados.</p></div>
      <div class="pd-topactions">${readonly ? '' : `<button data-act="registrar" class="primary">+ Registrar produção</button><button data-act="meta">+ Definir meta diária</button>`}</div></div>
      <div class="av-notice"><b>De onde vêm os dados:</b> do ✓ Feito da Programação diária, dos apontamentos do MDMBox (lidos sozinhos da exportação da Consulta geral da produção) e dos registros manuais. Dias sem apontamento <b>não são zero</b>, e máquinas com unidades diferentes não são somadas.</div>
      <section class="card pd-filterbox"><div class="pd-filter-head"><h2>Período de análise</h2><div class="pd-presets">
      ${[
        ['ontem', 'Ontem'],
        ['7dias', '7 dias'],
        ['semana', 'Esta semana'],
        ['mes', 'Este mês'],
        ['3meses', '3 meses'],
        ['6meses', '6 meses'],
        ['ano', 'Este ano'],
      ]
        .map(([k, t]) => `<button data-period="${k}" class="ghost">${t}</button>`)
        .join('')}
      </div></div><div class="pd-fields"><label>Início<input id="pd-inicio" type="date" value="${esc(r.inicio)}"></label><label>Fim<input id="pd-fim" type="date" value="${esc(r.fim)}"></label>
      <label>Máquina<select id="pd-machine"><option value="">Todas as máquinas</option>${available.map((m) => `<option value="${esc(m.id)}"${m.id === filtro.maquinaId ? ' selected' : ''}>${esc(mLabel(m))}</option>`).join('')}</select></label>
      <button data-act="apply" class="primary">Analisar período</button></div><div id="pd-range-err" aria-live="polite">${warning ? errHTML([warning]) : ''}</div>
      <div class="pd-downloads"><button data-act="html">↓ Baixar dashboard</button><button data-act="csv-total">↓ Resumo para Excel (CSV)</button><button data-act="csv-daily">↓ Produção diária (CSV)</button><button data-act="print" class="ghost">Imprimir / salvar PDF</button></div>
      <small class="pd-muted">Relatório disponível para qualquer intervalo de até 1.900 dias. CSV abre no Excel sem depender da biblioteca SheetJS. Para guardar uma cópia visual, use “Baixar dashboard”.</small></section>
      <div id="pd-report">${reportCore(r, report.stops)}</div>
      <section class="card"><div class="pd-filter-head"><h2>Últimos lançamentos neste período</h2><small>${entries.length} mostrado(s) · no máximo 30</small></div>
      ${
        entries.length
          ? `<div class="tw"><table class="pd-table"><thead><tr><th>Data</th><th>Máquina</th><th>OF</th><th>Produção</th><th>Operação / observação</th>${readonly ? '' : '<th>Ações</th>'}</tr></thead><tbody>
      ${entries
        .map(
          (
            a
          ) => `<tr><td>${fmtDate(a.data)}</td><td>${esc(s.maquinas.find((m) => m.id === a.maquinaId)?.codigo || '—')}</td><td>${esc(ofLabel(s.pedidos.find((o) => o.id === a.pedidoId)))}</td><td>${num(a.quantidade)} ${esc(a.unidade)}</td><td>${esc(a.operacao || '')}${a.observacao ? '<br><small>' + esc(a.observacao) + '</small>' : ''}</td>
        ${readonly ? '' : `<td><button data-act="corrigir" data-id="${esc(a.id)}">Corrigir</button> <button class="danger" data-act="remover" data-id="${esc(a.id)}">Desconsiderar</button></td>`}</tr>`
        )
        .join('')}</tbody></table></div>`
          : '<p class="pd-muted">Nenhum apontamento de produção para o período selecionado. A importação de pedidos, sozinha, não cria histórico diário.</p>'
      }</section>
      <p class="pd-muted pd-footer">Os comparativos usam períodos anteriores de mesma duração. Uma porcentagem sem base histórica é exibida como “—”, nunca como 100% ou infinito. Todos os lançamentos e as metas são incluídos no backup JSON do sistema.</p>`;
    const by = (id) => root.querySelector(id);
    by('#pd-machine').onchange = (e) => {
      filtro.maquinaId = e.target.value;
      P.app.refresh();
    };
    function apply() {
      const inicio = by('#pd-inicio').value,
        fim = by('#pd-fim').value;
      try {
        I.dias(inicio, fim);
        filtro.inicio = inicio;
        filtro.fim = fim;
        P.app.refresh();
      } catch (ex) {
        by('#pd-range-err').innerHTML = errHTML([ex.message]);
      }
    }
    by('[data-act=apply]').onclick = apply;
    root.querySelectorAll('[data-period]').forEach(
      (b) =>
        (b.onclick = () => {
          rangePreset(b.dataset.period);
          P.app.refresh();
        })
    );
    root.onclick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.dataset.act === 'apply') return;
      const action = b.dataset.act;
      if (action === 'html')
        U.download(
          new Blob([report.html], { type: 'text/html;charset=utf-8' }),
          `${downloadsFile}_${r.inicio}_a_${r.fim}.html`
        );
      else if (action === 'csv-total') csvLink(I.csvResumo(r), `pcp_resumo_${r.inicio}_a_${r.fim}.csv`);
      else if (action === 'csv-daily') csvLink(I.csvDetalhe(r), `pcp_diario_${r.inicio}_a_${r.fim}.csv`);
      else if (action === 'print') {
        const win = window.open('', '_blank');
        if (!win) {
          P.ui.toast('Permita abrir a janela do relatório para salvar em PDF.', 'err');
          return;
        }
        win.document.open();
        win.document.write(report.html);
        win.document.close();
        win.focus();
        win.print();
      } else if (!readonly) {
        if (action === 'registrar') await registrar(s);
        if (action === 'meta') await metaModal(s);
        const row = entries.find((x) => x.id === b.dataset.id);
        if (action === 'corrigir' && row) await registrar(s, row);
        if (action === 'remover' && row) await removerRegistro(row);
      }
    };
  }
  (P.modules = P.modules || {}).indicadores = render;
})();
