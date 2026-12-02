/* Modo demonstração (portfólio): carrega dados FICTÍCIOS para mostrar o sistema funcionando.
   Liga sozinho no GitHub Pages (*.github.io) ou com ?demo=1 no endereço. Nunca liga no uso normal nem com o servidor.
   As datas são relativas a hoje, então a demonstração parece sempre "do dia". */
(function () {
  const P = window.PCP,
    U = P.util,
    FLAG = 'pcp.demo.versao',
    VERSAO = '4';
  const ativo = () => {
    try {
      return /\.github\.io$/i.test(location.hostname) || new URLSearchParams(location.search).has('demo');
    } catch (e) {
      return false;
    }
  };
  let seed = 4242;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = (a) => a[Math.floor(rnd() * a.length)],
    int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const CLIENTES = [
    'Alfa Cosméticos',
    'Beta Alimentos',
    'Gama Eletrônicos',
    'Delta Farma',
    'Épsilon Calçados',
    'Zeta Bebidas',
    'Eta Pet Shop',
    'Teta Varejo',
    'Iota Brinquedos',
    'Kapa Doces',
  ];
  const ITENS = ['KIT PRESENTE', 'DISPLAY', 'MASTER', 'CAIXA ENVIO', 'LINHA PREMIUM', 'REFIL', 'COMBO', 'ECOMMERCE'];
  const CIDADES = [
    'Cidade Sede',
    'Vila Nova',
    'Santa Rita',
    'Capital',
    'Porto Alto',
    'Lagoa Azul',
    'Serra Branca',
    'Rio Claro',
    'Vale do Sol',
  ];
  const PAPEIS = ['B2E40', 'B2E40', 'B2E40', 'B2E50', 'C2E50', 'BC60'];

  async function carregar() {
    let ja = null;
    try {
      ja = localStorage.getItem(FLAG);
    } catch (e) {
      /* sem armazenamento */
    }
    if (ja === VERSAO && (await P.storage.load('pedidos')).length) return false;
    const G = P.programacao,
      I = P.indicadores,
      hoje = U.today(),
      agora = U.nowISO();
    const params = await G.lerParametros(),
      maquinas = await P.repo('maquinas').list(),
      maqs = G.maquinasDaProgramacao(maquinas, params);
    const porCod = new Map(maquinas.map((m) => [m.codigo, m])),
      util = (d, n) => {
        let x = d;
        for (let i = 0; i < Math.abs(n); i++) x = n > 0 ? G.proximoDiaUtil(x, params) : G.proximoDiaUtil(x, params, -1);
        return x;
      };
    // 1) Pedidos (OFs)
    const pedidos = [];
    for (let i = 0; i < 34; i++) {
      const cli = pick(CLIENTES),
        L = int(18, 45) * 10,
        W = int(12, 30) * 10,
        H = int(8, 25) * 10,
        pap = pick(PAPEIS),
        q = pick([300, 500, 500, 800, 1000, 1200, 1500, 2000]);
      const plano = rnd() < 0.15;
      pedidos.push({
        numero: String(9100 + i),
        numeroOF: String(4100 + i),
        cliente: cli,
        produto: plano
          ? `CX.${cli.split(' ')[0].toUpperCase()} TABULEIRO N°${String(int(1, 9)).padStart(2, '0')} / ${L} x ${W} / ${pap}`
          : `CX.${cli.split(' ')[0].toUpperCase()} ${pick(ITENS)} N°${String(int(1, 12)).padStart(2, '0')} / ${L} x ${W} x ${H} / ${pap}`,
        descricao: 'Dado fictício de demonstração',
        qtdSolicitada: q,
        qtdProduzida: 0,
        dataPedido: util(hoje, -int(3, 8)),
        prazoEntrega: util(hoje, int(1, 9)),
        prioridade: pick(['P1', 'P2', 'P2', 'P3']),
        status: i < 26 ? 'Em produção' : 'Aguardando programação',
        urgente: rnd() < 0.08,
        localidadeEntrega: pick(CIDADES),
        etapas: [],
      });
    }
    await P.repo('pedidos').importMany(
      pedidos.map((d) => ({ data: d })),
      { motivo: 'Demonstração: pedidos fictícios' }
    );
    const peds = await P.repo('pedidos').list();
    // 2) Programação diária: primeira etapa das OFs hoje e amanhã; algumas já feitas hoje
    // Distribui pela carga: cada OF vai para a máquina possível com menos minutos no dia, até ~85% do turno.
    const cards = [],
      seq = {},
      carga = {},
      amanha = util(hoje, 1),
      vel = (cod) => (G.MAQ_PADRAO[cod] || {}).vel || 1500,
      TURNO = 508 * 0.85;
    peds.slice(0, 26).forEach((o, k) => {
      const rt = G.roteiro(o, maqs);
      if (!rt.length) return;
      const e = rt[0],
        dia = k % 3 === 2 ? amanha : hoje;
      const opc = (e.opcoes || [])
        .filter((c) => porCod.get(c))
        .map((c) => ({ c, min: (carga[`${c}|${dia}`] || 0) + 25 + (e.qtd / (vel(c) * 1.2)) * 60 }))
        .sort((a, b) => a.min - b.min)[0];
      if (!opc || opc.min > TURNO) return; // fica na fila "OFs a programar"
      const cod = opc.c,
        m = porCod.get(cod),
        s = `${cod}|${dia}`;
      carga[s] = opc.min;
      seq[s] = (seq[s] || 0) + 1;
      const feito = dia === hoje && seq[s] === 1 && k % 2 === 0;
      cards.push({
        id: U.uid('prg'),
        pedidoId: o.id,
        numeroOF: o.numeroOF,
        cliente: o.cliente,
        maquinaId: m.id,
        maquinaCodigo: cod,
        data: dia,
        sequencia: seq[s],
        qtd: e.qtd,
        ppc: e.ppc || 1,
        etapa: e.etapa,
        etapaNome: e.nome,
        ordemEtapa: e.ordem,
        setupMin: null,
        obs: '',
        concluido: feito,
        qtdFeita: feito ? e.qtd : null,
        dataFeita: feito ? hoje : null,
        tipo: 'PRODUCAO',
        ativo: true,
        versao: 1,
        criadoEm: agora,
        atualizadoEm: agora,
      });
    });
    await P.storage.save('programacao', cards);
    // 3) Indicadores: produção dos últimos 30 dias úteis por máquina
    const prod = [];
    let d = hoje;
    for (let i = 0; i < 30; i++) {
      d = util(d, -1);
      for (const m of maquinas) {
        if (m.reserva || m.status === 'RESERVA' || rnd() < 0.12) continue;
        const base = /RISC/.test(m.codigo)
          ? 4200
          : /IMP/.test(m.codigo)
            ? 3400
            : /CV/.test(m.codigo)
              ? 2600
              : /COL/.test(m.codigo)
                ? 3000
                : 1200;
        prod.push({
          data: d,
          maquinaId: m.id,
          quantidade: Math.round(base * (0.6 + rnd() * 0.6)),
          unidade: (I && I.unidadeMaquina(m)) || 'Caixas',
          pedidoId: '',
          operacao: m.nome,
          observacao: 'Dado fictício de demonstração',
          informadoPor: 'demonstração',
        });
      }
    }
    await P.repo('producao').importMany(
      prod.map((x) => ({ data: x })),
      { motivo: 'Demonstração: produção fictícia' }
    );
    // metas diárias por máquina (para os indicadores mostrarem % da meta)
    const metas = maquinas
      .filter((m) => !m.reserva)
      .map((m) => ({
        data: {
          maquinaId: m.id,
          inicioVigencia: util(hoje, -60),
          metaDia: /RISC/.test(m.codigo)
            ? 4000
            : /IMP/.test(m.codigo)
              ? 3200
              : /CV/.test(m.codigo)
                ? 2500
                : /COL/.test(m.codigo)
                  ? 2800
                  : 1000,
          unidade: (I && I.unidadeMaquina(m)) || 'Caixas',
          diasSemana: [1, 2, 3, 4, 5],
          observacao: 'Meta fictícia de demonstração',
        },
      }));
    try {
      await P.repo('metasMaquinas').importMany(metas, { motivo: 'Demonstração: metas fictícias' });
    } catch (e) {
      console.warn('metas demo:', e);
    }
    // 4) Estoque de chapas (a partir da posição fictícia) com algumas reservas por OF
    const snap = (window.PCP_CHAPAS_MDMBOX || { lotes: [] }).lotes,
      M = P.mdmboxChapas,
      lotes = [];
    snap.forEach((l, i) => {
      const o = i % 7 === 0 ? peds[i % peds.length] : null,
        q = l.qtFisica,
        res = o
          ? [{ pedidoId: o.id, numeroOF: o.numeroOF, cliente: o.cliente, qtd: Math.min(q, Math.round(q / 2)) }]
          : [];
      lotes.push({
        data: {
          tipo: M ? M.tipoDoPapelao(l.codigo) : 'B2E40',
          papelao: l.codigo,
          nomePapel: l.nomePapel,
          gramatura: l.gramatura,
          fornecedor: M ? M.fornecedorDoPapel(l.codigo, l.nomePapel) : '',
          largura: l.largura,
          comprimento: l.comprimento,
          quantidade: q,
          nf: String(50000 + i * 13),
          destino: o ? o.cliente : '',
          reservas: res,
          local: `Rua ${1 + (i % 6)}`,
          obs: '',
          entradaEm: agora,
          origem: 'DEMO',
          movimentos: [
            { em: agora, usuario: 'demonstração', tipo: 'ENTRADA', qtd: q, obs: 'Carga fictícia de demonstração' },
          ],
        },
      });
    });
    await P.repo('chapas').importMany(lotes, { motivo: 'Demonstração: estoque de chapas fictício' });
    // 5) Programação de entregas: alguns itens prontos e outros já programados
    if (P.entregas)
      for (const [i, o] of peds.slice(26, 33).entries())
        await P.entregas.criarDeOF(
          o,
          {
            quantidade: o.qtdSolicitada,
            dataPronto: util(hoje, -1),
            dataEntrega: i < 3 ? amanha : '',
            periodo: i < 3 ? pick(['m', 't']) : '',
            origem: 'demo',
          },
          'Demonstração: OF pronta'
        );
    try {
      localStorage.setItem(FLAG, VERSAO);
    } catch (e) {
      /* */
    }
    return true;
  }
  async function recomecar() {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('pcp.'))
        .forEach((k) => localStorage.removeItem(k));
    } catch (e) {
      /* */
    }
    location.reload();
  }
  function faixa() {
    if (document.getElementById('demoFaixa')) return;
    const f = document.createElement('div');
    f.id = 'demoFaixa';
    f.innerHTML =
      '<b>Demonstração</b> · dados fictícios, salvos só neste navegador <button type="button">Recomeçar demonstração</button>';
    f.querySelector('button').onclick = recomecar;
    document.body.prepend(f);
  }
  P.demo = { ativo, carregar, recomecar, faixa };
})();
