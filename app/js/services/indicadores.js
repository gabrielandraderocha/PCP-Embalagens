/* Indicadores históricos PCP Embalagens. Somente apontamentos EXPLÍCITOS por máquina/dia.
   Jamais distribui quantidades acumuladas da OF, nem estima dias sem registro.
   Não soma unidades heterogêneas ou produção de etapas distintas. */
(function () {
  const P = window.PCP,
    U = P.util;
  const DAY_MS = 86400000;
  const diaValido = (s) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
    const [y, m, d] = s.split('-').map(Number),
      t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() + 1 === m && t.getUTCDate() === d;
  };
  const diaUTC = (s) => new Date(s + 'T12:00:00Z');
  const diaDelta = (s, n) => {
    const t = diaUTC(s);
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  };
  const diaSemana = (s) => diaUTC(s).getUTCDay();
  const dias = (inicio, fim, lim = 1900) => {
    if (!diaValido(inicio) || !diaValido(fim) || inicio > fim) throw new Error('Período inválido.');
    const n = Math.round((Date.parse(fim + 'T00:00:00Z') - Date.parse(inicio + 'T00:00:00Z')) / DAY_MS) + 1;
    if (n > lim) throw new Error('Selecione no máximo ' + lim + ' dias por relatório.');
    return Array.from({ length: n }, (_, i) => diaDelta(inicio, i));
  };
  const unidade = (v) =>
    String(v || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 45);
  const eqUnit = (a, b) => U.norm(unidade(a)) === U.norm(unidade(b));
  const unidadeMaquina = (m) => {
    const t = unidade(m && m.unidadeCapacidade);
    if (!t) return '';
    if (/caix/i.test(t)) return 'Caixas';
    if (/chap/i.test(t)) return 'Chapas';
    if (/pe[çc]a/i.test(t)) return 'Peças';
    return t;
  };
  function validarRegistro(r, maquinas, metas, atualId = '') {
    const erros = [],
      m = maquinas.find((x) => x.id === r.maquinaId && x.ativo !== false);
    if (!m) erros.push('Selecione uma máquina cadastrada.');
    if (!diaValido(r.data)) erros.push('Informe uma data válida.');
    if (diaValido(r.data) && r.data > U.today()) erros.push('Não é permitido lançar produção futura como realizada.');
    if (typeof r.quantidade !== 'number' || !Number.isSafeInteger(r.quantidade) || r.quantidade < 0)
      erros.push('Quantidade deve ser um número inteiro não negativo.');
    if (!unidade(r.unidade)) erros.push('Informe a unidade de produção (ex.: caixas ou chapas).');
    if (r.quantidade === 0 && !(r.observacao || '').trim())
      erros.push('Para registrar zero produzido, explique o motivo.');
    if (r.quantidade > 0 && r.pedidoId && !r.pedidoId.trim()) erros.push('OF inválida.');
    const meta = metaNaData(metas, r.maquinaId, r.data);
    if (meta && !eqUnit(meta.unidade, r.unidade))
      erros.push('A unidade precisa coincidir com a meta vigente (' + meta.unidade + ').');
    return erros;
  }
  function validarMeta(v, maquinas, metas) {
    const erros = [];
    if (!maquinas.some((x) => x.id === v.maquinaId && x.ativo !== false))
      erros.push('Selecione uma máquina cadastrada.');
    if (!diaValido(v.inicioVigencia)) erros.push('Informe a data de início da vigência.');
    if (!Number.isSafeInteger(v.metaDia) || v.metaDia <= 0)
      erros.push('A meta diária deve ser um número inteiro positivo.');
    if (!unidade(v.unidade)) erros.push('Informe a unidade da meta.');
    if (
      !Array.isArray(v.diasSemana) ||
      !v.diasSemana.length ||
      v.diasSemana.some((x) => !Number.isInteger(x) || x < 0 || x > 6)
    )
      erros.push('Selecione pelo menos um dia da semana de aplicação da meta.');
    return erros;
  }
  function metaNaData(metas, maquinaId, data) {
    return (
      (metas || [])
        .filter(
          (x) =>
            x.ativo !== false && x.maquinaId === maquinaId && diaValido(x.inicioVigencia) && x.inicioVigencia <= data
        )
        .sort(
          (a, b) =>
            b.inicioVigencia.localeCompare(a.inicioVigencia) ||
            String(b.atualizadoEm || '').localeCompare(String(a.atualizadoEm || ''))
        )[0] || null
    );
  }
  function metaAplicavel(metas, id, dia) {
    const m = metaNaData(metas, id, dia);
    return m && Array.isArray(m.diasSemana) && m.diasSemana.includes(diaSemana(dia)) ? m : null;
  }
  const quantidadeOk = (r) =>
    r &&
    r.ativo !== false &&
    diaValido(r.data) &&
    Number.isSafeInteger(r.quantidade) &&
    r.quantidade >= 0 &&
    unidade(r.unidade);
  const pct = (a, b) => (b == null || b === 0 || a == null ? null : ((a - b) / b) * 100);
  function analizar({ inicio, fim, maquinaId = '' }, maquinas, registros, metas) {
    const period = dias(inicio, fim),
      before = period.length,
      prevInicio = diaDelta(inicio, -before),
      prevFim = diaDelta(inicio, -1);
    const grupos = (maquinas || []).filter((m) => !maquinaId || m.id === maquinaId),
      valid = (registros || []).filter(quantidadeOk);
    const mapa = new Map(),
      conj = new Map();
    for (const r of valid) {
      const key = r.maquinaId + '|' + r.data;
      if (!mapa.has(key)) mapa.set(key, []);
      mapa.get(key).push(r);
      if (!conj.has(r.maquinaId)) conj.set(r.maquinaId, new Set());
      conj.get(r.maquinaId).add(unidade(r.unidade));
    }
    const totais = [],
      diarios = [],
      mensais = [];
    const monthly = new Map();
    for (const m of grupos) {
      const allMachine = valid.filter((x) => x.maquinaId === m.id);
      const units = [...new Map(allMachine.map((x) => [U.norm(x.unidade), unidade(x.unidade)])).values()];
      // Se houve troca de unidade, mostra série separada, sem converter ou somar.
      if (!units.length) {
        const effective = metaNaData(metas, m.id, fim),
          defaultUnit = effective?.unidade || unidadeMaquina(m) || '';
        units.push(defaultUnit);
      }
      for (const unit of units) {
        let sum = 0,
          prevSum = 0,
          n = 0,
          prevN = 0,
          diasComMeta = 0,
          somaMeta = 0,
          somaMetaComparavel = 0,
          somaRealComparavel = 0;
        let minimo = null,
          maximo = null;
        function valor(day) {
          const rows = (mapa.get(m.id + '|' + day) || []).filter((r) => eqUnit(r.unidade, unit));
          return rows.length ? rows.reduce((v, r) => v + r.quantidade, 0) : null;
        }
        for (const day of period) {
          const qtd = valor(day),
            prev = valor(diaDelta(day, -1)),
            activeMeta = metaAplicavel(metas, m.id, day);
          const goal = activeMeta && eqUnit(activeMeta.unidade, unit) ? activeMeta.metaDia : null;
          if (qtd != null) {
            sum += qtd;
            n++;
            minimo = minimo === null ? qtd : Math.min(minimo, qtd);
            maximo = maximo === null ? qtd : Math.max(maximo, qtd);
          }
          if (goal != null) {
            diasComMeta++;
            somaMeta += goal;
            if (qtd != null) {
              somaMetaComparavel += goal;
              somaRealComparavel += qtd;
            }
          }
          const entry = {
            data: day,
            maquinaId: m.id,
            codigo: m.codigo,
            nome: m.nome,
            unidade: unit || 'Não informada',
            quantidade: qtd,
            anterior: prev,
            variacaoDia: pct(qtd, prev),
            meta: goal,
            atingimento: goal && qtd != null ? (qtd / goal) * 100 : null,
            registros: (mapa.get(m.id + '|' + day) || []).filter((r) => eqUnit(r.unidade, unit)).length,
          };
          diarios.push(entry);
          const mes = day.slice(0, 7),
            key = m.id + '|' + unit + '|' + mes;
          if (!monthly.has(key))
            monthly.set(key, {
              mes,
              maquinaId: m.id,
              codigo: m.codigo,
              unidade: unit || 'Não informada',
              total: 0,
              dias: 0,
              menor: null,
              maior: null,
              semRegistro: 0,
              metaComparavel: 0,
              realComparavel: 0,
            });
          const row = monthly.get(key);
          if (qtd == null) row.semRegistro++;
          else {
            row.total += qtd;
            row.dias++;
            row.menor = row.menor === null ? qtd : Math.min(row.menor, qtd);
            row.maior = row.maior === null ? qtd : Math.max(row.maior, qtd);
          }
          if (qtd != null && goal != null) {
            row.metaComparavel += goal;
            row.realComparavel += qtd;
          }
        }
        for (let i = 0; i < before; i++) {
          const v = valor(diaDelta(prevInicio, i));
          if (v != null) {
            prevSum += v;
            prevN++;
          }
        }
        totais.push({
          maquinaId: m.id,
          codigo: m.codigo,
          nome: m.nome,
          unidade: unit || 'Não informada',
          total: n ? sum : null,
          diasApontados: n,
          diasSemRegistro: period.length - n,
          mediaDia: n ? sum / n : null,
          minimo,
          maximo,
          anterior: prevN ? prevSum : null,
          diasAnterior: prevN,
          variacaoPeriodo: prevN && n ? pct(sum, prevSum) : null,
          diasComMeta,
          metaTotal: somaMeta,
          metaComparavel: somaMetaComparavel,
          realComparavel: somaRealComparavel,
          atingimento: somaMetaComparavel ? (somaRealComparavel / somaMetaComparavel) * 100 : null,
          cobertura: (n / period.length) * 100,
          metaVigente: metaNaData(metas, m.id, fim),
        });
      }
    }
    for (const row of monthly.values()) {
      row.mediaDia = row.dias ? row.total / row.dias : null;
      row.atingimento = row.metaComparavel ? (row.realComparavel / row.metaComparavel) * 100 : null;
      mensais.push(row);
    }
    mensais.sort((a, b) => a.mes.localeCompare(b.mes) || a.codigo.localeCompare(b.codigo));
    const porMes = new Map(mensais.map((x) => [x.maquinaId + '|' + x.unidade + '|' + x.mes, x]));
    for (const row of mensais) {
      const mesInicio = row.mes + '-01',
        mesFim = diaDelta(diaDelta(mesInicio, 32).slice(0, 7) + '-01', -1);
      row.mesCompleto = inicio <= mesInicio && fim >= mesFim;
      const anteriorMes = diaDelta(mesInicio, -1).slice(0, 7);
      const previous = porMes.get(row.maquinaId + '|' + row.unidade + '|' + anteriorMes);
      row.anterior = previous && previous.dias && previous.mesCompleto && row.mesCompleto ? previous.total : null;
      row.variacaoMes = row.anterior != null && row.dias ? pct(row.total, row.anterior) : null;
      row.comparacaoParcial = row.variacaoMes != null && (row.semRegistro > 0 || previous.semRegistro > 0);
    }
    return {
      inicio,
      fim,
      prevInicio,
      prevFim,
      dias: period.length,
      totais,
      diarios,
      mensais,
      maquinas: grupos.length,
      seriesComDados: totais.filter((t) => t.total !== null).length,
      apontamentos: valid.filter((r) => r.data >= inicio && r.data <= fim && grupos.some((m) => m.id === r.maquinaId))
        .length,
      maquinasSemMeta: grupos.filter((m) => !metaNaData(metas, m.id, fim)).length,
    };
  }
  const csvCell = (v) => {
    const raw = String(v ?? '');
    // Evita execução de fórmulas quando nomes/produtos vindos do Excel entram em novos CSVs.
    const trimmed = raw.trimStart();
    const dangerous =
      /^[=+@]/.test(trimmed) ||
      (/^[-]/.test(trimmed) && !/^-[0-9]+([,.][0-9]+)?$/.test(trimmed)) ||
      /[\r\n\t]/.test(raw);
    const safe = dangerous ? "'" + raw : raw;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const csv = (heads, rows) => '\uFEFF' + [heads, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n');
  const textNum = (n) => (n == null ? '' : String(Number(n.toFixed(3))).replace('.', ','));
  function csvDetalhe(r) {
    const head = [
      'Data',
      'Máquina',
      'Nome',
      'Unidade',
      'Produção registrada',
      'Produção dia anterior',
      'Variação dia (%)',
      'Meta diária',
      'Atingimento meta (%)',
      'Nº apontamentos',
      'Situação',
    ];
    return csv(
      head,
      r.diarios.map((d) => [
        d.data,
        d.codigo,
        d.nome,
        d.unidade,
        textNum(d.quantidade),
        textNum(d.anterior),
        textNum(d.variacaoDia),
        textNum(d.meta),
        textNum(d.atingimento),
        d.registros,
        d.quantidade == null ? 'Sem apontamento' : 'Informado',
      ])
    );
  }
  function csvResumo(r) {
    const head = [
      'Máquina',
      'Nome',
      'Unidade',
      'Total no período',
      'Dias apontados',
      'Dias sem apontamento',
      'Média por dia apontado',
      'Menor dia apontado',
      'Maior dia apontado',
      'Total período anterior',
      'Variação período (%)',
      'Meta sobre dias apontados',
      'Produção comparável',
      'Atingimento meta (%)',
    ];
    return csv(
      head,
      r.totais.map((t) => [
        t.codigo,
        t.nome,
        t.unidade,
        textNum(t.total),
        t.diasApontados,
        t.diasSemRegistro,
        textNum(t.mediaDia),
        textNum(t.minimo),
        textNum(t.maximo),
        textNum(t.anterior),
        textNum(t.variacaoPeriodo),
        textNum(t.metaComparavel),
        textNum(t.realComparavel),
        textNum(t.atingimento),
      ])
    );
  }
  P.indicadores = {
    diaValido,
    diaDelta,
    dias,
    diaSemana,
    unidade,
    eqUnit,
    unidadeMaquina,
    validarRegistro,
    validarMeta,
    metaNaData,
    metaAplicavel,
    analizar,
    csvDetalhe,
    csvResumo,
    pct,
  };
})();
