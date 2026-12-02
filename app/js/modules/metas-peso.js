(function () {
  const P = window.PCP,
    U = P.util,
    E = U.esc,
    W = P.metasPeso,
    C = 'pesos_of_pcp_v1',
    CFG = 'metas_peso_pcp_v1';
  const money = (n) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ton = (n) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const readCfg = async (k) => {
    const arr = await P.storage.load('config');
    return arr.find((x) => x.chave === k)?.valor;
  };
  const saveCfg = async (k, v) => {
    const arr = await P.storage.load('config'),
      i = arr.findIndex((x) => x.chave === k),
      o = { id: 'cfg_' + k, chave: k, valor: v };
    if (i < 0) arr.push(o);
    else arr[i] = { ...arr[i], ...o };
    await P.storage.save('config', arr);
  };
  const n = (v) => {
    const x = W.parseNum(v);
    return x === null ? null : x;
  };
  function parseSpreadsheet(rows) {
    let head = -1,
      map = {};
    const N = (s) =>
      U.norm(s)
        .replace(/[º°]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const aliases = {
      of: ['n of', 'of', 'numero of'],
      pedido: ['quantidade pedido', 'qtd pedido', 'qt pedido'],
      produzida: ['quantidade produzida', 'qtd produzida', 'qt produzida'],
      peso: ['peso pedido', 'peso do pedido', 'peso pedido kg', 'peso do pedido kg'],
      pesoFinal: ['peso final'],
      unit: [
        'peso unitario kg caixa',
        'peso unitario kg por caixa',
        'peso unitario kg',
        'peso unitario',
        'kg caixa',
        'kg por caixa',
        'kg unidade',
      ],
      cliente: ['cliente'],
      produto: ['produto'],
    };
    for (let i = 0; i < rows.length; i++) {
      const tmp = {};
      (rows[i] || []).forEach((v, j) => {
        const k = Object.keys(aliases).find((a) => aliases[a].includes(N(v)));
        if (k) tmp[k] = j;
      });
      if (
        tmp.of != null &&
        (tmp.unit != null ||
          (tmp.pedido != null && tmp.peso != null) ||
          (tmp.produzida != null && tmp.pesoFinal != null))
      ) {
        head = i;
        map = tmp;
        break;
      }
    }
    if (head < 0)
      throw Error(
        'Cabeçalho não reconhecido. Utilize Nº OF e Peso unitário (kg/caixa), ou Nº OF, Quantidade pedido e Peso pedido.'
      );
    const out = [],
      bad = [];
    for (let i = head + 1; i < rows.length; i++) {
      const r = rows[i] || [],
        of = String(r[map.of] ?? '').trim(),
        key = P.consolidacaoOF.key(of);
      if (!/^\d+$/.test(key) || !/\d/.test(of)) continue;
      const qtd = map.pedido != null ? n(r[map.pedido]) : null,
        peso = map.peso != null ? n(r[map.peso]) : null,
        prod = map.produzida != null ? n(r[map.produzida]) : null,
        pesoF = map.pesoFinal != null ? n(r[map.pesoFinal]) : null,
        unitDirect = map.unit != null ? n(r[map.unit]) : null;
      const unit =
        unitDirect > 0 ? unitDirect : qtd > 0 && peso > 0 ? peso / qtd : prod > 0 && pesoF > 0 ? pesoF / prod : null;
      if (!(unit > 0) || unit > 1000) {
        bad.push(`Linha ${i + 1}: OF ${of}, peso/quantidade insuficiente`);
        continue;
      }
      out.push({
        of: key,
        unitKg: unit,
        pesoPedidoKg: peso ?? null,
        quantidadePedido: qtd ?? null,
        cliente: String(r[map.cliente] ?? '').trim(),
        produto: String(r[map.produto] ?? '').trim(),
        fonte: 'Excel de pesos',
        linha: i + 1,
      });
    }
    return { out, bad };
  }
  function parseCSV(text) {
    const out = [];
    let row = [],
      cell = '',
      quote = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quote) {
        if (c === '\"' && text[i + 1] === '\"') {
          cell += '\"';
          i++;
        } else if (c === '\"') quote = false;
        else cell += c;
      } else if (c === '\"') quote = true;
      else if (c === ';' || (c === ',' && text.indexOf(';') < 0)) {
        row.push(cell);
        cell = '';
      } else if (c === '\n') {
        row.push(cell.replace(/\r$/, ''));
        out.push(row);
        row = [];
        cell = '';
      } else cell += c;
    }
    if (cell || row.length) {
      row.push(cell);
      out.push(row);
    }
    return out;
  }
  const csvValue = (v) => '\"' + String(v ?? '').replace(/\"/g, '\"\"') + '\"';
  function uniqueRows(rows) {
    const seen = new Map(),
      conflicts = [];
    for (const r of rows) {
      const k = P.consolidacaoOF.key(r.of),
        old = seen.get(k);
      if (old && Math.abs(old.unitKg - r.unitKg) / old.unitKg > 0.02)
        conflicts.push(
          `OF ${k}: peso unitário diferente entre linhas ${old.linha} e ${r.linha} (diferença maior que 2%). Confirme o peso.`
        );
      seen.set(k, r);
    }
    return { values: [...seen.values()], conflicts };
  }
  async function render(root) {
    const [pts, ords, moves, refVal, settings] = await Promise.all([
      P.repo('apontamentosImportados').list(),
      P.repo('pedidos').list(),
      P.repo('saidasPCP').list(),
      readCfg(C),
      readCfg(CFG),
    ]);
    let refs = [
        ...new Map(
          [...(window.PCP_PESOS_REFERENCIA || []), ...(Array.isArray(refVal) ? refVal : [])].map((r) => [
            P.consolidacaoOF.key(r.of),
            r,
          ])
        ).values(),
      ],
      opts = { weekly: 15, monthly: 60, paid: {}, ...(settings || {}) };
    const groups = P.consolidacaoOF.consolidate(pts, ords, moves),
      today = U.today(),
      week = W.weekKey(today);
    let selectedStart = week,
      selectedEnd = today,
      groupBy = 'week';
    root.innerHTML = `<div class="av-heading"><div><p class="av-eyebrow">PCP EMBALAGENS MODELO</p><h1>Metas e peso produzido</h1><p class="sub">Finalizações confirmadas pelo PCP · metas de 15 t/semana e 60 t/mês</p></div></div>
  <div class="av-notice"><b>Regra do peso:</b> o peso finalizado é calculado pelo peso unitário da OF multiplicado pelas caixas confirmadas em ACABAMENTO/EXP. Não soma a produção das máquinas. O arquivo de pedidos prontos é usado como <b>referência de peso</b>, nunca como produção nova. Datas de produção seguem a execução real (fim/início) quando disponível.</div>
  <section class="pi-panel"><h2>Importar pesos por OF</h2><p class="sub">Aceita a planilha de pedidos prontos com Nº OF, Quantidade pedido e Peso pedido. Mesma OF não será duplicada; divergências de peso serão sinalizadas. Os pesos também podem ser informados no cadastro de cada pedido.</p><div class="bar"><input id="peso-file" type="file" accept=".xlsx,.xls,.csv"><button id="peso-save" class="primary" hidden>Gravar pesos conferidos</button></div><div id="peso-preview"></div></section>
  <section class="pi-panel"><h2>Pendências de peso — completar OFs</h2><p class="sub">O peso agora é automático: vem da OF, do histórico do MDMBox (mesma OF ou mesmo produto) ou da medida × gramatura. Só aparecem aqui as OFs sem nenhuma dessas informações. Baixe o modelo já preenchido com OF, cliente e produto; complete <b>Peso unitário (kg/caixa)</b> ou <b>Quantidade pedido</b> e <b>Peso pedido (kg)</b> e importe acima.</p><div class="bar"><button id="peso-baixar-pendentes" class="ghost">Baixar CSV das OFs sem peso</button></div><div id="peso-pendentes"></div></section>
  <section class="pi-panel"><h2>Metas e produção</h2><p class="sub">Escolha qualquer período, inclusive atravessando meses ou anos. Datas inclusivas. As metas oficiais são 15 t por semana e 60 t por mês; metas proporcionais são apenas referências para períodos incompletos.</p><div class="pi-filters"><label>Data inicial<input id="peso-start" type="date" value="${week}"></label><label>Data final<input id="peso-end" type="date" value="${today}"></label><label>Agrupar por<select id="peso-group"><option value="week">Semanas (seg.–dom.)</option><option value="month">Meses</option></select></label><label>Meta semanal (t)<input id="peso-goal-week" type="number" min="0.1" step="0.1" value="${opts.weekly}"></label><label>Meta mensal (t)<input id="peso-goal-month" type="number" min="0.1" step="0.1" value="${opts.monthly}"></label></div><div id="peso-date-error" class="errbox" hidden></div><div id="peso-kpis"></div><div id="peso-weeks"></div></section>
  <section class="pi-panel"><h2>OFs que exigem atenção</h2><p class="sub">Pedidos abaixo de 90% são prioridade de conferência, inclusive quando existe entrega parcial programada. Acima de 110% gera aviso de cobrança, mas não bloqueia a produção.</p><div id="peso-alerts"></div></section>
  <section class="pi-panel"><h2>Informar ou corrigir peso de uma OF</h2><form id="peso-form" class="bar"><label>OF<input name="of" required placeholder="Ex.: 4433"></label><label>Peso unitário (kg por caixa)<input name="unit" type="text" inputmode="decimal" required placeholder="Ex.: 0,250"></label><button class="primary">Salvar peso</button></form><p class="sub">Para usar também nos próximos lançamentos, informe Peso pedido (kg) no cadastro do pedido. Caso haja peso unitário no cadastro, ele terá prioridade sobre o importado.</p></section>`;
    const isoDate = (d) => d.toISOString().slice(0, 10);
    const nextDay = (iso) => {
      const d = new Date(iso + 'T12:00:00Z');
      d.setUTCDate(d.getUTCDate() + 1);
      return isoDate(d);
    };
    const dayCount = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000) + 1;
    const countWorkdays = (a, b) => {
      let count = 0;
      for (let d = a; d <= b; d = nextDay(d)) {
        const day = new Date(d + 'T12:00:00Z').getUTCDay();
        if (day > 0 && day < 6) count++;
      }
      return count;
    };
    const monthLast = (m) => {
      const [y, n] = m.split('-').map(Number);
      return isoDate(new Date(Date.UTC(y, n, 0, 12)));
    };
    const labelDate = (iso) => U.fmtDate(iso);
    function refresh() {
      const error = root.querySelector('#peso-date-error');
      const valid =
        /^\d{4}-\d{2}-\d{2}$/.test(selectedStart) &&
        /^\d{4}-\d{2}-\d{2}$/.test(selectedEnd) &&
        selectedStart <= selectedEnd &&
        dayCount(selectedStart, selectedEnd) <= 3660;
      error.hidden = valid;
      if (!valid) {
        error.textContent =
          'Confira as datas: a data inicial deve ser anterior ou igual à final, com intervalo de até 10 anos.';
        root.querySelector('#peso-kpis').innerHTML = '';
        root.querySelector('#peso-weeks').innerHTML = '';
        return;
      }
      const st = W.summarize(pts, ords, refs, moves);
      const kgFF = (g) => {
        const w = st.weights.get(P.consolidacaoOF.key(g.of)),
          u = w?.unitKg;
        if (!(u > 0)) return '<span class="mut">sem peso</span>';
        const feito = (g.finalizado || 0) * u,
          falta = Math.max(0, (g.pedido || 0) - (g.finalizado || 0)) * u;
        return `<b>${U.fmtNum(Math.round(feito))} kg</b> feitos<br><span class="mut">faltam ${U.fmtNum(Math.round(falta))} kg</span>`;
      };
      const autos = [...st.weights.values()].filter((w) => w.automatico);
      const missingAll = new Map();
      for (const p of pts) {
        if (p.ativo === false || !P.producaoImportada.isFinalizacao(p)) continue;
        const of = P.consolidacaoOF.key(p.numeroOF),
          q = Number(p.quantidade) || 0;
        if (!of || q <= 0 || st.weights.has(of)) continue;
        const old = missingAll.get(of) || { of, quantidade: 0, cliente: '', produto: '', pedido: 0 };
        old.quantidade += q;
        old.cliente = old.cliente || p.cliente || '';
        old.produto = old.produto || p.referencia || '';
        old.pedido = Math.max(old.pedido, Number(p.pedido) || 0);
        missingAll.set(of, old);
      }
      const pending = [...missingAll.values()].sort((a, b) => a.of.localeCompare(b.of, undefined, { numeric: true }));
      const autoHtml = autos.length
        ? `<details class="card" style="margin:8px 0"><summary><b>${autos.length}</b> OF(s) finalizadas receberam peso automático (histórico do MDMBox ou medida × gramatura) e já entram nas toneladas. Clique para conferir.</summary><div class="tw" style="margin-top:8px"><table><thead><tr><th>OF</th><th>Cliente</th><th>Produto</th><th class="num">kg/caixa</th><th>Origem</th></tr></thead><tbody>${autos
            .sort((a, b) => String(a.of).localeCompare(String(b.of), undefined, { numeric: true }))
            .map(
              (w) =>
                `<tr><td><b>${E(w.of)}</b></td><td>${E(w.cliente || '')}</td><td>${E(w.produto || '')}</td><td class="num">${Number(w.unitKg).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}</td><td>${E(w.fonte || '')}</td></tr>`
            )
            .join(
              ''
            )}</tbody></table></div><p class="sub">Se algum estiver errado, corrija em “Informar ou corrigir peso de uma OF” (o valor informado tem prioridade).</p></details>`
        : '';
      root.querySelector('#peso-pendentes').innerHTML =
        autoHtml +
        `<p><b>${pending.length}</b> OF(s) finalizadas sem peso no histórico. ${pending.length ? 'Os totais de toneladas são parciais até preencher esses pesos.' : 'Todas as OFs finalizadas possuem peso!'}</p><div class="tw"><table><thead><tr><th>OF</th><th>Cliente</th><th>Produto</th><th>Finalizadas</th><th>Peso unitário (kg/caixa)</th><th>Ação</th></tr></thead><tbody>${pending.map((r) => `<tr><td><b>${E(r.of)}</b></td><td>${E(r.cliente)}</td><td>${E(r.produto)}</td><td>${U.fmtNum(r.quantidade)}</td><td><input type="text" inputmode="decimal" data-peso-of="${E(r.of)}" placeholder="Ex.: 0,250" style="width:115px"></td><td><button class="ghost" data-peso-salvar="${E(r.of)}">Salvar</button></td></tr>`).join('') || '<tr><td colspan="6">Nenhuma pendência.</td></tr>'}</tbody></table></div>`;
      root.querySelectorAll('[data-peso-salvar]').forEach(
        (el) =>
          (el.onclick = async () => {
            const of = el.dataset.pesoSalvar,
              input = [...root.querySelectorAll('[data-peso-of]')].find((i) => i.dataset.pesoOf === of),
              v = n(input?.value);
            if (!(v > 0 && v <= 1000))
              return P.ui.toast('Informe peso unitário válido em kg/caixa (ex.: 0,250).', 'err');
            const saved = new Map(refs.map((r) => [P.consolidacaoOF.key(r.of), r]));
            saved.set(of, { of, unitKg: v, fonte: 'Conferido pelo PCP' });
            refs = [...saved.values()];
            await saveCfg(C, refs);
            P.ui.toast('Peso da OF ' + of + ' salvo.');
            refresh();
          })
      );
      root.querySelector('#peso-baixar-pendentes').onclick = () => {
        const cols = [
          'Nº OF',
          'Cliente',
          'Produto',
          'Quantidade pedido',
          'Peso pedido (kg)',
          'Peso unitário (kg/caixa)',
        ];
        const lines = [cols, ...pending.map((r) => [r.of, r.cliente, r.produto, r.pedido || '', '', ''])];
        U.download(
          new Blob(['\uFEFF' + lines.map((row) => row.map(csvValue).join(';')).join('\r\n')], {
            type: 'text/csv;charset=utf-8',
          }),
          'pcp-ofs-sem-peso.csv'
        );
      };
      const facts = st.facts.filter((f) => f.data >= selectedStart && f.data <= selectedEnd);
      const kg = facts.reduce((a, f) => a + f.kg, 0);
      const periodMissing = new Map();
      for (const p of pts) {
        if (p.ativo === false || !P.producaoImportada.isFinalizacao(p)) continue;
        const of = P.consolidacaoOF.key(p.numeroOF),
          qty = Number(p.quantidade) || 0,
          d = (p.fim || p.inicio || p.data || '').slice(0, 10);
        if (of && qty > 0 && d >= selectedStart && d <= selectedEnd && !st.weights.has(of))
          periodMissing.set(of, (periodMissing.get(of) || 0) + qty);
      }
      const kgSaid = st.saidas
        .filter((m) => m.data >= selectedStart && m.data <= selectedEnd)
        .reduce((a, m) => a + m.kg, 0);
      const byWeek = new Map(),
        byMonth = new Map();
      for (const f of facts) {
        const w = W.weekKey(f.data),
          m = f.data.slice(0, 7);
        byWeek.set(w, (byWeek.get(w) || 0) + f.kg);
        byMonth.set(m, (byMonth.get(m) || 0) + f.kg);
      }
      let sections = [];
      if (groupBy === 'week') {
        for (
          let k = W.weekKey(selectedStart);
          k <= selectedEnd;
          k = nextDay(nextDay(nextDay(nextDay(nextDay(nextDay(nextDay(k)))))))
        ) {
          const end = isoDate(new Date(Date.parse(k + 'T12:00:00Z') + 6 * 86400000)),
            a = k > selectedStart ? k : selectedStart,
            b = end < selectedEnd ? end : selectedEnd,
            ref = (opts.weekly * countWorkdays(a, b)) / 5;
          sections.push({
            key: k,
            label: labelDate(a) + ' a ' + labelDate(b),
            kg: byWeek.get(k) || 0,
            ref,
            complete: a === k && b === end,
          });
        }
      } else {
        for (let m = selectedStart.slice(0, 7); m <= selectedEnd.slice(0, 7); ) {
          const first = m + '-01',
            last = monthLast(m),
            a = first > selectedStart ? first : selectedStart,
            b = last < selectedEnd ? last : selectedEnd,
            ref = (opts.monthly * countWorkdays(a, b)) / Math.max(1, countWorkdays(first, last));
          sections.push({
            key: m,
            label: labelDate(a) + ' a ' + labelDate(b),
            kg: byMonth.get(m) || 0,
            ref,
            complete: a === first && b === last,
          });
          const [y, mo] = m.split('-').map(Number);
          m = isoDate(new Date(Date.UTC(y, mo, 1, 12))).slice(0, 7);
        }
      }
      const target = sections.reduce((a, x) => a + x.ref, 0),
        pct = target > 0 ? (100 * (kg / 1000)) / target : 0;
      const kp = (title, value, description) =>
        `<div class="kpi"><b>${ton(value)} t</b>${E(title)}<small class="mut" style="display:block">${E(description)}</small></div>`;
      root.querySelector('#peso-kpis').innerHTML =
        `<div class="kpis">${kp('Finalizadas no período', kg / 1000, `${labelDate(selectedStart)} a ${labelDate(selectedEnd)}`)}${kp('Referência proporcional', target, `Faltam ${ton(Math.max(0, target - kg / 1000))} t · ${pct.toFixed(1)}% da referência`)}${kp('Saídas no período', kgSaid / 1000, 'Peso das baixas registradas')}<div class="kpi"><b>${periodMissing.size}</b>OFs finalizadas sem peso no período</div></div><p class="sub">A referência proporcional é calculada pelos dias de segunda a sexta dentro do intervalo, sem considerar feriados. Não substitui as metas oficiais de ${ton(opts.weekly)} t por semana e ${ton(opts.monthly)} t por mês. ${periodMissing.size ? 'Atenção: OFs sem peso ficam fora do total em toneladas.' : ''}</p>`;
      root.querySelector('#peso-weeks').innerHTML =
        `<h3>Produção por ${groupBy === 'week' ? 'semana' : 'mês'} (sem duplicar etapas)</h3><div class="pi-bars">` +
        sections
          .map(
            (s) =>
              `<div class="pi-bar"><span>${E(s.label)}</span><div><i style="width:${s.ref > 0 ? Math.min(100, (100 * (s.kg / 1000)) / s.ref) : 0}%"></i></div><strong>${ton(s.kg / 1000)} t <small class="mut" style="display:block">${s.complete ? 'Meta' : 'Referência'}: ${ton(s.ref)} t</small></strong></div>`
          )
          .join('') +
        '</div>';
      const flagged = groups.filter(
        (g) =>
          ['PARCIAL', 'ACIMA_MARGEM', 'SEM_FINALIZACAO'].includes(g.status) ||
          (g.percentual != null && g.percentual < 100)
      );
      root.querySelector('#peso-alerts').innerHTML =
        `<div class="kpis"><div class="kpi"><b>${flagged.filter((x) => x.status === 'PARCIAL').length}</b>OFs abaixo de 90%</div><div class="kpi"><b>${flagged.filter((x) => x.percentual != null && x.percentual >= 90 && x.percentual < 100).length}</b>Dentro da margem, abaixo do pedido</div><div class="kpi"><b>${flagged.filter((x) => x.status === 'ACIMA_MARGEM' && !opts.paid[x.key]).length}</b>Excedentes a conferir</div><div class="kpi"><b>${periodMissing.size}</b>OFs sem peso no período</div></div><div class="tw"><table><thead><tr><th>OF</th><th>Cliente</th><th>Finalizado / pedido</th><th>Peso feito / falta</th><th>Condição</th><th>Excedente cobrado</th></tr></thead><tbody>${flagged.map((g) => `<tr><td><b>${E(g.of)}</b></td><td>${E(g.cliente)}</td><td>${U.fmtNum(g.finalizado)} / ${U.fmtNum(g.pedido)} (${g.percentual == null ? '—' : g.percentual.toFixed(1) + '%'})</td><td>${kgFF(g)}</td><td>${E(g.status === 'DENTRO_MARGEM' && g.percentual < 100 ? 'Abaixo de 100%, mas dentro da tolerância' : W.alert(g.status, !!opts.paid[g.key]))}</td><td>${g.status === 'ACIMA_MARGEM' ? `<label><input type="checkbox" data-paid="${E(g.key)}" ${opts.paid[g.key] ? 'checked' : ''}> Confirmado</label>` : '—'}</td></tr>`).join('') || '<tr><td colspan="6">Nenhum alerta de OF.</td></tr>'}</tbody></table></div>` +
        (periodMissing.size
          ? '<p class="warnbox"><b>Sem peso no período:</b> ' +
            [...periodMissing].map(([k, q]) => E(k) + ' (' + U.fmtNum(q) + ' un.)').join(', ') +
            '</p>'
          : '');
      root.querySelectorAll('[data-paid]').forEach(
        (el) =>
          (el.onchange = async () => {
            opts.paid[el.dataset.paid] = el.checked;
            await saveCfg(CFG, opts);
            refresh();
          })
      );
    }
    refresh();
    root.querySelector('#peso-start').onchange = (e) => {
      selectedStart = e.target.value;
      refresh();
    };
    root.querySelector('#peso-end').onchange = (e) => {
      selectedEnd = e.target.value;
      refresh();
    };
    root.querySelector('#peso-group').onchange = (e) => {
      groupBy = e.target.value;
      refresh();
    };
    for (const [id, field] of [
      ['peso-goal-week', 'weekly'],
      ['peso-goal-month', 'monthly'],
    ])
      root.querySelector('#' + id).onchange = async (e) => {
        const v = Number(e.target.value);
        if (!(v > 0)) return P.ui.toast('Meta deve ser maior que zero.', 'err');
        opts[field] = v;
        await saveCfg(CFG, opts);
        refresh();
      };
    let staged = null;
    root.querySelector('#peso-file').onchange = async (e) => {
      try {
        const f = e.target.files[0];
        if (!f) return;
        let rows;
        if (/\.csv$/i.test(f.name)) {
          const t = await f.text();
          rows = parseCSV(t.replace(/^\uFEFF/, ''));
        } else {
          if (!window.XLSX)
            throw Error(
              'A leitura XLS/XLSX requer a biblioteca SheetJS; conecte à internet ou inclua vendor/xlsx.full.min.js.'
            );
          const file = XLSX.read(await f.arrayBuffer(), { type: 'array' });
          rows = XLSX.utils.sheet_to_json(file.Sheets[file.SheetNames[0]], { header: 1, defval: '', raw: true });
        }
        const p = parseSpreadsheet(rows),
          u = uniqueRows(p.out);
        staged = u.values;
        root.querySelector('#peso-preview').innerHTML =
          `<p><b>${p.out.length}</b> linhas válidas, <b>${u.values.length}</b> OFs distintas. <b>${p.bad.length}</b> sem peso e <b>${u.conflicts.length}</b> divergência(s) a conferir.</p>${u.conflicts.length ? `<div class="warnbox">${u.conflicts.map(E).join('<br>')}</div>` : ''}${p.bad.length ? `<div class="warnbox">${p.bad.slice(0, 20).map(E).join('<br>')}</div>` : ''}<p class="sub">Importar pesos não acrescenta produção ao histórico. ${u.conflicts.length ? 'Revise as divergências antes de gravar.' : ''}</p>`;
        root.querySelector('#peso-save').hidden = false;
      } catch (err) {
        staged = null;
        root.querySelector('#peso-save').hidden = true;
        root.querySelector('#peso-preview').innerHTML = '<div class="errbox">' + E(err.message) + '</div>';
      }
    };
    root.querySelector('#peso-save').onclick = async () => {
      if (!staged) return;
      const keys = new Map(refs.map((r) => [P.consolidacaoOF.key(r.of), r]));
      for (const r of staged) keys.set(P.consolidacaoOF.key(r.of), r);
      refs = [...keys.values()];
      await saveCfg(C, refs);
      P.ui.toast('Pesos de ' + staged.length + ' OFs salvos.');
      refresh();
    };
    root.querySelector('#peso-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target,
        of = P.consolidacaoOF.key(f.elements.of.value),
        v = n(f.elements.unit.value);
      if (!of || !(v > 0 && v <= 1000)) return P.ui.toast('Informe OF e peso unitário válido.', 'err');
      refs = refs.filter((r) => P.consolidacaoOF.key(r.of) !== of);
      refs.push({ of, unitKg: v, fonte: 'Informado manualmente' });
      await saveCfg(C, refs);
      f.reset();
      P.ui.toast('Peso da OF ' + of + ' salvo.');
      refresh();
    };
  }
  (P.modules = P.modules || {})['metas-peso'] = render;
})();
