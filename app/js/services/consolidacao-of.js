/* Consolidação por OF. Apontamentos ficam auditáveis, OF aparece uma única vez. */
(function () {
  const P = window.PCP;
  const key = (of) =>
    String(of ?? '')
      .replace(/\D/g, '')
      .replace(/^0+/, '') ||
    String(of ?? '')
      .trim()
      .toUpperCase();
  function consolidate(points, orders = [], moves = []) {
    const map = new Map();
    for (const r of points) {
      if (r.ativo === false) continue;
      const k = key(r.numeroOF);
      if (!k) continue;
      if (!map.has(k))
        map.set(k, {
          key: k,
          of: r.numeroOF,
          cliente: '',
          referencia: '',
          pedido: 0,
          finalizado: 0,
          operacoes: 0,
          refugo: 0,
          registros: [],
          porMaquina: {},
          ultimaData: '',
        });
      const g = map.get(k),
        v = Number(r.quantidade) || 0;
      g.registros.push(r);
      if (r.cliente) g.cliente = r.cliente;
      if (r.referencia) g.referencia = r.referencia;
      if ((r.data || '') > g.ultimaData) g.ultimaData = r.data;
      const q = Number(r.pedido);
      // Pedido é a meta única da OF e não deve ser somado por lançamento.
      if (Number.isSafeInteger(q) && q > g.pedido) g.pedido = q;
      if (P.producaoImportada.isFinalizacao(r)) g.finalizado += v;
      else {
        g.operacoes += v;
        g.refugo += Number(r.refugo) || 0;
        const m = r.maquinaId || r.maquina || 'Não identificada';
        g.porMaquina[m] = (g.porMaquina[m] || 0) + v;
      }
    }
    const orderMap = new Map();
    for (const o of orders) {
      if (o.ativo === false || !o.numeroOF) continue;
      const k = key(o.numeroOF);
      if (!orderMap.has(k)) orderMap.set(k, []);
      orderMap.get(k).push(o);
    }
    const moveMap = new Map();
    for (const m of moves) {
      if (m.ativo === false) continue;
      const k = key(m.numeroOF);
      moveMap.set(k, (moveMap.get(k) || 0) + (Number(m.quantidade) || 0));
    }
    return [...map.values()]
      .map((g) => {
        const os = orderMap.get(g.key) || [];
        const order = os.length === 1 ? os[0] : null;
        // Não assumir campos de quantidade de um cadastro cuja estrutura é desconhecida.
        const alvo =
          order && Number.isSafeInteger(Number(order.qtdSolicitada)) && Number(order.qtdSolicitada) > 0
            ? Number(order.qtdSolicitada)
            : g.pedido;
        g.pedido = alvo;
        const percentual = alvo > 0 ? (100 * g.finalizado) / alvo : null;
        const status =
          alvo <= 0
            ? 'SEM_META'
            : g.finalizado === 0
              ? 'SEM_FINALIZACAO'
              : percentual < 90
                ? 'PARCIAL'
                : percentual <= 110
                  ? 'DENTRO_MARGEM'
                  : 'ACIMA_MARGEM';
        const saidas = moveMap.get(g.key) || 0;
        return {
          ...g,
          pedidoId: order?.id || '',
          pedidoAmbiguo: os.length > 1,
          percentual,
          status,
          saidas,
          saldoPronto: Math.max(0, g.finalizado - saidas),
          limiteMin: Math.ceil(alvo * 0.9),
          limiteMax: Math.floor(alvo * 1.1),
        };
      })
      .sort(
        (a, b) => b.ultimaData.localeCompare(a.ultimaData) || a.key.localeCompare(b.key, undefined, { numeric: true })
      );
  }
  P.consolidacaoOF = { key, consolidate };
})();
