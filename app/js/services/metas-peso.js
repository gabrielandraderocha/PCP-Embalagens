/* Metas de peso: apenas finalizações PCP representam produção acabada.
   Peso unitário obtido do cadastro do pedido ou de arquivo de referência por OF. */
(function () {
  const P = window.PCP,
    U = P.util,
    ofKey = (x) => P.consolidacaoOF.key(x);
  const parseNum = (v) => {
    const n = U.num(v);
    return n === null || n === false || !Number.isFinite(n) ? null : n;
  };
  function unitWeight(x) {
    const unit = parseNum(x?.pesoUnitarioKg),
      total = parseNum(x?.pesoPedidoKg ?? x?.pesoPedido),
      qty = parseNum(x?.qtdSolicitada ?? x?.quantidadePedido);
    if (unit > 0) return unit;
    return total > 0 && qty > 0 ? total / qty : null;
  }
  function weightMap(orders = [], refs = []) {
    const map = new Map();
    for (const r of refs) {
      const k = ofKey(r.of);
      if (!k || !(r.unitKg > 0)) continue;
      map.set(k, { ...r, unitKg: Number(r.unitKg), fonte: r.fonte || 'Relatório de peso' });
    }
    for (const o of orders) {
      if (o.ativo === false || !o.numeroOF) continue;
      const k = ofKey(o.numeroOF),
        w = unitWeight(o);
      if (w > 0)
        map.set(k, {
          ...map.get(k),
          of: o.numeroOF,
          unitKg: w,
          cliente: o.cliente || '',
          produto: o.produto || '',
          fonte: 'Cadastro do pedido',
        });
    }
    return map;
  }
  function weekKey(iso) {
    if (!/^\d{4}-\d\d-\d\d$/.test(iso || '')) return '';
    const d = new Date(iso + 'T12:00:00Z');
    if (isNaN(d)) return '';
    const wd = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - wd);
    return d.toISOString().slice(0, 10);
  }
  const monthKey = (iso) => (iso || '').slice(0, 7);
  function summarize(points, orders = [], refs = [], moves = []) {
    const weights = weightMap(orders, refs),
      facts = [],
      missing = new Map(),
      byWeek = new Map(),
      byMonth = new Map();
    const add = (map, k, kg) => map.set(k, (map.get(k) || 0) + kg);
    for (const p of points) {
      if (p.ativo === false || !P.producaoImportada.isFinalizacao(p)) continue;
      const of = ofKey(p.numeroOF),
        qty = Number(p.quantidade) || 0;
      if (!of || qty <= 0) continue;
      const d = (p.fim || p.inicio || p.data || '').slice(0, 10);
      let w = weights.get(of);
      // Sem peso cadastrado: peso automático (histórico do MDMBox desta OF/produto ou medida × gramatura).
      if (!w && P.pesoAuto) {
        const a = P.pesoAuto.automatico({ numeroOF: p.numeroOF, produto: p.referencia });
        if (a.kg > 0) {
          w = {
            of,
            unitKg: a.kg,
            cliente: p.cliente || '',
            produto: p.referencia || '',
            fonte: a.fonte,
            automatico: true,
          };
          weights.set(of, w);
        }
      }
      if (!w) {
        missing.set(of, (missing.get(of) || 0) + qty);
        continue;
      }
      const kg = qty * w.unitKg;
      facts.push({ of, quantidade: qty, data: d, kg, unitKg: w.unitKg, cliente: p.cliente || w.cliente });
      if (weekKey(d)) add(byWeek, weekKey(d), kg);
      if (/^\d{4}-\d{2}$/.test(monthKey(d))) add(byMonth, monthKey(d), kg);
    }
    const saidas = [];
    for (const m of moves) {
      if (m.ativo === false) continue;
      const of = ofKey(m.numeroOF),
        w = weights.get(of);
      if (w?.unitKg > 0 && Number(m.quantidade) > 0)
        saidas.push({ of, kg: Number(m.quantidade) * w.unitKg, data: m.data || '', quantidade: Number(m.quantidade) });
    }
    return {
      facts,
      missing,
      byWeek,
      byMonth,
      weights,
      saidas,
      kgTotal: facts.reduce((a, b) => a + b.kg, 0),
      kgSaidas: saidas.reduce((a, b) => a + b.kg, 0),
    };
  }
  function alert(status, excessPaid = false) {
    if (status === 'PARCIAL') return 'ATENÇÃO: abaixo de 90% — priorizar OF';
    if (status === 'ACIMA_MARGEM')
      return excessPaid ? 'Acima de 110% — cobrança confirmada' : 'ACIMA DE 110% — conferir cobrança do excedente';
    if (status === 'SEM_FINALIZACAO') return 'Sem confirmação final do PCP';
    return status === 'DENTRO_MARGEM' ? 'Na faixa de tolerância' : 'Sem meta cadastrada';
  }
  P.metasPeso = { parseNum, unitWeight, weightMap, weekKey, monthKey, summarize, alert };
})();
