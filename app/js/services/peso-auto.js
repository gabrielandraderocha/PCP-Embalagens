/* Peso automático por OF: nenhum pedido fica sem peso.
   Ordem: peso informado na OF → referência de pesos por OF → histórico do MDMBox (mesma OF) →
   histórico do MDMBox (mesmo produto) → estimativa pela medida da chapa × gramatura da onda.
   Nunca sobrescreve peso informado pelo usuário; o que foi preenchido aqui fica marcado como automático. */
(function () {
  const P = window.PCP,
    U = P.util;
  const K = (s) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toUpperCase();
  const chaveCompleta = (s) => K(s).replace(/[^A-Z0-9]/g, '');
  const chaveCurta = (s) =>
    K(s)
      .split('/')[0]
      .replace(/[^A-Z0-9]/g, '');
  const ofKey = (x) =>
    String(x == null ? '' : x)
      .replace(/\.0+$/, '')
      .replace(/\D/g, '');
  let refOF = null;
  const referencias = () => {
    if (refOF) return refOF;
    refOF = new Map();
    (window.PCP_PESOS_REFERENCIA || []).forEach((r) => r.unitKg > 0 && refOF.set(ofKey(r.of), Number(r.unitKg)));
    return refOF;
  };
  const FONTES = {
    OF: 'Informado na OF',
    REF: 'Referência de pesos por OF',
    HOF: 'Histórico MDMBox desta OF',
    HPROD: 'Histórico MDMBox do mesmo produto',
    EST: 'Estimado pela medida × gramatura',
  };

  // Peso unitário automático (sem olhar o cadastro). x: {numeroOF, produto, tipoFabricacao, larguraChapaMm, comprimentoChapaMm}
  function automatico(x) {
    const H = window.PCP_PESOS_HISTORICO || { porOF: {}, porRef: {} },
      of = ofKey(x.numeroOF);
    if (of && referencias().has(of)) return { kg: referencias().get(of), fonte: FONTES.REF, codigo: 'REF' };
    if (of && H.porOF[of] > 0) return { kg: H.porOF[of], fonte: FONTES.HOF, codigo: 'HOF' };
    const prod = x.produto || x.referencia || '';
    if (prod) {
      const a = H.porRef[chaveCompleta(prod)],
        b = H.porRef[chaveCurta(prod)];
      if (a > 0) return { kg: a, fonte: FONTES.HPROD, codigo: 'HPROD' };
      if (b > 0) return { kg: b, fonte: FONTES.HPROD, codigo: 'HPROD' };
      if (P.programacao) {
        const c = P.programacao.chapa({
          produto: prod,
          tipoFabricacao: x.tipoFabricacao,
          larguraChapaMm: x.larguraChapaMm,
          comprimentoChapaMm: x.comprimentoChapaMm,
        });
        if (c) {
          const g =
            { B: 0.339, BC: 0.514, C: 0.412, KRAFT: 0.344, BRANCO: 0.367, ECOLINE: 0.339 }[P.programacao.onda(prod)] ||
            0.339;
          const top = /TAMPO/.test(K(prod)) && /FUNDO/.test(K(prod)) ? 2 : 1;
          return { kg: ((c.L * c.W) / 1e6) * g * c.partes * top, fonte: FONTES.EST, codigo: 'EST' };
        }
      }
    }
    return { kg: null, fonte: '', codigo: '' };
  }
  // Peso unitário efetivo de uma OF cadastrada.
  function resolver(o) {
    const w = P.metasPeso ? P.metasPeso.unitWeight(o) : null;
    if (w > 0)
      return {
        kg: w,
        fonte: o.pesoAutomatico ? o.pesoFonte || 'Automático' : FONTES.OF,
        codigo: o.pesoAutomatico ? 'AUTO' : 'OF',
        automatico: !!o.pesoAutomatico,
      };
    const a = automatico(o);
    return { ...a, automatico: !!a.kg };
  }
  // Preenche pesoUnitarioKg / pesoPedidoKg nas OFs sem peso. Idempotente; uma linha no histórico por execução.
  let rodando = false;
  async function preencherPedidos() {
    if (rodando || !P.storage) return 0;
    rodando = true;
    try {
      const all = await P.storage.load('pedidos'),
        now = U.nowISO(),
        feitos = [];
      for (const o of all) {
        if (o.ativo === false) continue;
        const w = P.metasPeso ? P.metasPeso.unitWeight(o) : null;
        // OF com peso automático: atualiza o total se a quantidade mudou.
        if (w > 0) {
          if (o.pesoAutomatico && o.qtdSolicitada > 0) {
            const t = Math.round(o.pesoUnitarioKg * o.qtdSolicitada * 100) / 100;
            if (t !== o.pesoPedidoKg) {
              o.pesoPedidoKg = t;
              o.atualizadoEm = now;
            }
          }
          continue;
        }
        const a = automatico(o);
        if (!(a.kg > 0)) continue;
        o.pesoUnitarioKg = Math.round(a.kg * 1e5) / 1e5;
        o.pesoPedidoKg = o.qtdSolicitada > 0 ? Math.round(o.pesoUnitarioKg * o.qtdSolicitada * 100) / 100 : null;
        o.pesoAutomatico = true;
        o.pesoFonte = a.fonte;
        o.versao = (o.versao || 1) + 1;
        o.atualizadoEm = now;
        feitos.push(o.numeroOF || o.numero);
      }
      if (feitos.length) {
        await P.storage.save('pedidos', all);
        await P.history.log({
          entidade: 'pedidos',
          registroId: 'peso-automatico',
          rotulo: 'Peso automático',
          acao: 'peso automático preenchido',
          motivo: `${feitos.length} OF(s) receberam peso automático (histórico MDMBox ou medida): ${feitos.slice(0, 40).join(', ')}${feitos.length > 40 ? '…' : ''}`,
        });
      }
      return feitos.length;
    } finally {
      rodando = false;
    }
  }
  // Caixas finalizadas (ACABAMENTO/EXP) por OF, a partir da produção importada.
  async function finalizadoPorOF() {
    const m = new Map(),
      pts = await P.storage.load('apontamentosImportados');
    for (const a of pts) {
      if (a.ativo === false || !(P.producaoImportada && P.producaoImportada.isFinalizacao(a))) continue;
      const k = ofKey(a.numeroOF);
      if (k) m.set(k, (m.get(k) || 0) + (Number(a.quantidade) || 0));
    }
    return m;
  }
  // Peso total, feito e que falta de uma OF (feito = maior entre produzido no cadastro e finalizado no MDMBox).
  function feitoFalta(o, fin) {
    const r = resolver(o),
      feitas = Math.max(Number(o.qtdProduzida) || 0, (fin && fin.get(ofKey(o.numeroOF))) || 0),
      qtd = Number(o.qtdSolicitada) || 0;
    if (!(r.kg > 0)) return { ...r, feitas, total: null, feito: null, falta: null };
    return {
      ...r,
      feitas,
      total: r.kg * qtd,
      feito: r.kg * Math.min(feitas, qtd || feitas),
      falta: r.kg * Math.max(0, qtd - feitas),
    };
  }
  P.pesoAuto = {
    finalizadoPorOF,
    feitoFalta,
    FONTES,
    automatico,
    resolver,
    preencherPedidos,
    chaveCompleta,
    chaveCurta,
    ofKey,
  };
})();
