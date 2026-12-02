/* Expedição PCP: saldo pronto a partir das finalizações importadas, sem alterar pedidos automaticamente. */
(function () {
  const P = window.PCP;
  const key = (o) =>
    String(o ?? '')
      .replace(/\D/g, '')
      .replace(/^0+/, '') ||
    String(o ?? '')
      .trim()
      .toUpperCase();
  function aggregate(points, moves) {
    const groups = new Map();
    for (const r of points) {
      if (r.ativo === false || !P.producaoImportada.isFinalizacao(r)) continue;
      const k = key(r.numeroOF);
      if (!k) continue;
      if (!groups.has(k))
        groups.set(k, {
          key: k,
          numeroOF: r.numeroOF,
          cliente: r.cliente || '',
          referencia: r.referencia || '',
          finalizado: 0,
          saidas: 0,
          ultimaFinalizacao: '',
          ultimaSaida: '',
          movimentos: [],
          registros: 0,
        });
      const g = groups.get(k);
      g.finalizado += Number(r.quantidade) || 0;
      g.registros++;
      const data = (r.fim || r.inicio || r.data || '').slice(0, 10);
      if (data > g.ultimaFinalizacao) g.ultimaFinalizacao = data;
      if (r.cliente) g.cliente = r.cliente;
      if (r.referencia) g.referencia = r.referencia;
    }
    for (const m of moves) {
      if (m.ativo === false) continue;
      const g = groups.get(key(m.numeroOF));
      if (!g) continue;
      g.saidas += Number(m.quantidade) || 0;
      g.movimentos.push(m);
      if (m.data > g.ultimaSaida) g.ultimaSaida = m.data;
    }
    return [...groups.values()]
      .map((g) => ({
        ...g,
        saldo: Math.max(0, g.finalizado - g.saidas),
        excessoSaida: Math.max(0, g.saidas - g.finalizado),
        situacao: g.saidas === 0 ? 'PRONTO' : g.saidas < g.finalizado ? 'SAIDA_PARCIAL' : 'DESPACHADO',
      }))
      .sort(
        (a, b) =>
          b.ultimaFinalizacao.localeCompare(a.ultimaFinalizacao) ||
          a.key.localeCompare(b.key, undefined, { numeric: true })
      );
  }
  function validarSaida(of, quantidade, tipo, data, groups) {
    const g = groups.find((x) => x.key === key(of));
    if (!g) throw Error('OF sem produção finalizada confirmada no relatório.');
    if (!Number.isSafeInteger(quantidade) || quantidade <= 0)
      throw Error('Informe uma quantidade inteira maior que zero.');
    if (quantidade > g.saldo) throw Error('Quantidade maior que o saldo pronto disponível (' + g.saldo + ').');
    if (!['ENTREGA', 'RETIRADA'].includes(tipo)) throw Error('Selecione entrega ou retirada.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || P.util.parseDate(data) !== data) throw Error('Informe uma data válida.');
    return g;
  }
  P.expedicaoPCP = { aggregate, validarSaida, key };
})();
