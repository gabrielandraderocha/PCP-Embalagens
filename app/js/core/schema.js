/* Esquema de dados: enums, campos (usados por formulários, importação e exportação) e validação.
   Coleções futuras já estão registradas para que o armazenamento/API não precise mudar no Bloco 2. */
(function () {
  const P = window.PCP,
    { norm } = P.util;
  const PRIORIDADES = { P1: 'P1 — Emergência', P2: 'P2 — Alta', P3: 'P3 — Normal', P4: 'P4 — Baixa' };
  const STATUS_PEDIDO = [
    'Aguardando programação',
    'Programado',
    'Em produção',
    'Parcialmente produzido',
    'Aguardando material',
    'Aguardando máquina',
    'Aguardando regulagem',
    'Parado',
    'Concluído',
    'Atrasado',
    'Cancelado',
  ];
  const STATUS_MAQUINA = {
    ATIVA: 'Ativa',
    RESERVA_PARADA: 'Reserva / Parada',
    RESERVA_ATIVADA: 'Reserva ativada (emergência)',
    MANUTENCAO: 'Em manutenção',
    INATIVA: 'Inativa',
  };
  // Tipos principais. 'Impressora' e 'Riscador' são os nomes do Bloco 1: cadastros antigos continuam válidos (equivalem a Flexoslotter e Riscadeira).
  const TIPOS_MAQUINA = [
    'Flexoslotter',
    'Riscadeira',
    'Corte e Vinco Plana',
    'Coladeira/Dobradeira',
    'Arqueadora',
    'Coladeira manual',
    'Impressora',
    'Riscador',
    'Outro',
  ];
  const TIPO_LABEL = {
    Impressora: 'Impressora (cadastro antigo = Flexoslotter)',
    Riscador: 'Riscador (cadastro antigo = Riscadeira)',
  };
  // Operações que uma máquina pode executar (uma máquina pode ter várias). Independe do tipo principal.
  const OPERACOES = [
    ['IMPRESSAO', 'Impressão'],
    ['CORTE', 'Corte'],
    ['VINCO', 'Vinco'],
    ['CORTE_VINCO', 'Corte e vinco'],
    ['RISCAGEM', 'Riscagem'],
    ['REDIMENSIONAMENTO', 'Redimensionamento de chapas'],
    ['COLAGEM_DOBRAGEM', 'Colagem e dobragem'],
    ['ARQUEAMENTO', 'Arqueamento'],
  ];
  const TIPOS_FABRICACAO = [
    ['PADRAO', 'Padrão (1 chapa por caixa)'],
    ['DUAS_BANDAS', 'Duas bandas (2 chapas por caixa)'],
    ['ESPECIAL', 'Especial (informar chapas por caixa)'],
  ];
  const PREPARACOES = [
    ['SEM', 'Sem preparação'],
    ['CORTE', 'Somente corte'],
    ['VINCO', 'Somente vinco'],
    ['CORTE_VINCO', 'Corte e vinco'],
  ];
  const STATUS_BANDA = ['Aguardando', 'Em produção', 'Concluída'],
    STATUS_LOTE = ['Aguardando', 'Em produção', 'Concluído'];
  const F = (k, label, type = 'text', o = {}) => ({ k, label, type, ...o });
  const opt = (a) => a.map((x) => [x, x]);

  const MACHINE_FIELDS = [
    F('codigo', 'Código', 'text', { req: 1, group: 'Identificação' }),
    F('nome', 'Nome', 'text', { req: 1, group: 'Identificação' }),
    F('tipo', 'Tipo', 'select', { options: TIPOS_MAQUINA.map((t) => [t, TIPO_LABEL[t] || t]), group: 'Identificação' }),
    F('marca', 'Marca', 'text', { group: 'Identificação' }),
    F('modelo', 'Modelo', 'text', { group: 'Identificação' }),
    F('status', 'Status', 'select', { options: Object.entries(STATUS_MAQUINA), req: 1, group: 'Identificação' }),
    F('operacoes', 'Operações que esta máquina executa', 'checks', {
      options: OPERACOES,
      wide: 1,
      group: 'Operações Disponíveis',
      help: 'Marque todas as que se aplicam. Ao escolher o tipo, o sistema sugere as operações habituais do tipo; confirme com a realidade da máquina.',
    }),
    F('larguraTotalMm', 'Largura total (mm)', 'number', { only: 'flexo', group: 'Parâmetros Técnicos — Impressora' }),
    F('larguraUtilMm', 'Largura útil (mm)', 'number', {
      only: 'flexo',
      group: 'Parâmetros Técnicos — Impressora',
      help: 'Não pode superar a largura total',
    }),
    F('puxadaMinMm', 'Puxada mínima (mm)', 'number', { only: 'flexo', group: 'Parâmetros Técnicos — Impressora' }),
    F('puxadaMaxMm', 'Puxada máxima (mm)', 'number', {
      only: 'flexo',
      group: 'Parâmetros Técnicos — Impressora',
      help: 'Não pode ser menor que a puxada mínima',
    }),
    F('operadorResponsavel', 'Operador responsável', 'text', { group: 'Operação' }),
    F('qtdOperadores', 'Qtd. de operadores', 'number', { step: 1, group: 'Operação' }),
    F('capacidadeHora', 'Capacidade por hora', 'number', { group: 'Capacidade (informe valores reais)' }),
    F('unidadeCapacidade', 'Unidade da capacidade', 'text', {
      group: 'Capacidade (informe valores reais)',
      help: 'A unidade que a fábrica usa para medir',
    }),
    F('setupMedioMin', 'Setup médio (min)', 'number', { group: 'Capacidade (informe valores reais)' }),
    F('eficienciaPct', 'Eficiência estimada (%)', 'number', { group: 'Capacidade (informe valores reais)' }),
    F('disponibilidadePct', 'Disponibilidade (%)', 'number', { group: 'Capacidade (informe valores reais)' }),
    F('turnos', 'Turnos', 'textarea', { wide: 1, group: 'Jornada e indisponibilidades' }),
    F('horarioInicio', 'Início da jornada', 'time', { group: 'Jornada e indisponibilidades' }),
    F('horarioFim', 'Fim da jornada', 'time', { group: 'Jornada e indisponibilidades' }),
    F('almocoInicio', 'Almoço — início', 'time', { group: 'Jornada e indisponibilidades' }),
    F('almocoFim', 'Almoço — fim', 'time', { group: 'Jornada e indisponibilidades' }),
    F('descansos', 'Descansos', 'textarea', { wide: 1, group: 'Jornada e indisponibilidades' }),
    F('manutencao', 'Manutenção (janelas/regras)', 'textarea', { wide: 1, group: 'Jornada e indisponibilidades' }),
    F('obs', 'Observações', 'textarea', { wide: 1, group: 'Observações' }),
  ];
  const ORDER_FIELDS = [
    F('numeroOF', 'Nº da OF', 'text', {
      group: 'Identificação',
      help: 'Pode ficar em branco. O registro será provisório até receber a OF.',
    }),
    F('numero', 'Número do pedido comercial', 'text', { req: 1, group: 'Identificação' }),
    F('cliente', 'Cliente', 'text', { req: 1, group: 'Identificação' }),
    F('produto', 'Produto', 'text', { req: 1, group: 'Identificação' }),
    F('descricao', 'Descrição', 'text', { group: 'Identificação' }),
    F('qtdSolicitada', 'Quantidade solicitada', 'number', { req: 1, step: 1, group: 'Quantidades' }),
    F('pesoPedidoKg', 'Peso total do pedido (kg)', 'number', {
      group: 'Quantidades',
      help: 'Utilizado no dashboard de toneladas: dividido pela quantidade solicitada.',
    }),
    F('pesoUnitarioKg', 'Peso unitário da caixa (kg)', 'number', {
      group: 'Quantidades',
      help: 'Se informado, tem prioridade sobre o peso total do pedido.',
    }),
    F('qtdProduzida', 'Quantidade produzida', 'number', { step: 1, group: 'Quantidades' }),
    F('dataPedido', 'Data do pedido', 'date', { group: 'Datas' }),
    F('prazoEntrega', 'Prazo de entrega (atual)', 'date', {
      group: 'Datas',
      help: 'Pode ficar vazio se a planilha informar uma pendência no lugar da data.',
    }),
    F('prazoOriginal', 'Prazo de entrega original', 'date', { group: 'Datas' }),
    F('dataProgramada', 'Data programada', 'date', { group: 'Datas' }),
    F('dataRealProducao', 'Data real de produção', 'date', { group: 'Datas' }),
    F('dataConclusao', 'Data de conclusão', 'date', { group: 'Datas' }),
    F('prioridade', 'Prioridade', 'select', { options: Object.entries(PRIORIDADES), req: 1, group: 'Controle' }),
    F('status', 'Status', 'select', { options: opt(STATUS_PEDIDO), req: 1, group: 'Controle' }),
    F('urgente', 'Urgente', 'checkbox', { group: 'Controle' }),
    F('situacaoMaterial', 'Situação do material', 'select', {
      options: [
        ['', 'Não informado'],
        ['AGUARDANDO_CHAPA', 'Aguardando chapa'],
        ['DISPONIVEL', 'Disponível'],
      ],
      group: 'Pendências e entrega',
    }),
    F('situacaoPagamento', 'Situação do pagamento', 'select', {
      options: [
        ['', 'Não informado'],
        ['AGUARDANDO_PAGAMENTO', 'Aguardando pagamento'],
        ['CONFIRMADO', 'Confirmado'],
      ],
      group: 'Pendências e entrega',
    }),
    F('situacaoEntrega', 'Situação da entrega / retirada', 'select', {
      options: [
        ['', 'Não informado'],
        ['AGUARDANDO_RETIRADA', 'Aguardando retirada'],
        ['AGUARDANDO_ENTREGA', 'Aguardando entrega'],
        ['ENTREGUE', 'Entregue'],
        ['RETIRADO', 'Retirado'],
      ],
      group: 'Pendências e entrega',
    }),
    F('situacaoInformada', 'Anotação recebida no Excel', 'text', {
      group: 'Pendências e entrega',
      help: 'Preserva textos recebidos no lugar da data (ex.: AGUARDANDO).',
    }),
    F('localidadeEntrega', 'Localidade da entrega', 'text', { group: 'Pendências e entrega' }),
    F('corImpressao', 'Cor da impressão', 'text', { group: 'Impressão e material' }),
    F('qtdCores', 'Quantidade de cores', 'number', { step: 1, group: 'Impressão e material' }),
    F('grupoImpressao', 'Grupo de impressão', 'text', {
      group: 'Impressão e material',
      help: 'Separado do status; só agrupa pedidos semelhantes',
    }),
    F('tipoChapa', 'Tipo de chapa', 'text', { group: 'Impressão e material' }),
    F('dimensoes', 'Dimensões', 'text', { group: 'Impressão e material' }),
    F('tipoFabricacao', 'Tipo de fabricação', 'select', { options: TIPOS_FABRICACAO, group: 'Chapas e fabricação' }),
    F('chapasPorCaixa', 'Chapas por caixa', 'number', {
      group: 'Chapas e fabricação',
      help: 'Em branco = padrão do tipo. Obrigatório no tipo Especial.',
    }),
    F('chapasAdicionais', 'Chapas adicionais (perdas/ajustes)', 'number', { step: 1, group: 'Chapas e fabricação' }),
    F('larguraChapaMm', 'Largura da chapa (mm)', 'number', {
      group: 'Chapas e fabricação',
      help: 'Dimensão original recebida',
    }),
    F('comprimentoChapaMm', 'Comprimento da chapa (mm)', 'number', { group: 'Chapas e fabricação' }),
    F('preparacaoOperacao', 'Preparação das chapas (riscadeira)', 'select', {
      options: PREPARACOES,
      group: 'Chapas e fabricação',
      help: 'Em branco = ainda não definido',
    }),
    F('larguraFinalMm', 'Largura final desejada (mm)', 'number', {
      group: 'Chapas e fabricação',
      help: 'Só se a chapa precisar ser reduzida',
    }),
    F('comprimentoFinalMm', 'Comprimento final desejado (mm)', 'number', { group: 'Chapas e fabricação' }),
    F('dividirPreparacao', 'Dividir preparação entre máquinas?', 'checkbox', { group: 'Chapas e fabricação' }),
    F('distribuirBandas', 'Distribuir bandas entre impressoras diferentes?', 'checkbox', {
      group: 'Chapas e fabricação',
    }),
    F('observacoes', 'Observações', 'textarea', { wide: 1, group: 'Observações' }),
  ];

  // Coleções. As sem tela ainda são o contrato para o Bloco 2 (ver P.schema.shapes).
  const C = (label, extra = {}) => ({ label, ...extra });
  const collections = {
    maquinas: C((r) => r.codigo, {
      guard: (antes, depois, o) => {
        const e = P.rules.erroTransicaoMaquina(antes, depois, o);
        if (e) throw new Error(e);
      },
    }),
    pedidos: C((r) => 'Pedido ' + r.numero, {
      // A data de entrega ORIGINAL é gravada na criação e nunca muda; só a ATUAL (prazoEntrega) pode ser alterada.
      guard: (antes, depois) => {
        if (antes && antes.prazoOriginal && depois.prazoOriginal !== antes.prazoOriginal)
          throw new Error('A data de entrega original não pode ser alterada (a atual pode).');
      },
      normalize: (o) => {
        const r = {
          ...o,
          qtdRestante: Math.max(0, (o.qtdSolicitada || 0) - (o.qtdProduzida || 0)),
          prazoOriginal: o.prazoOriginal || o.prazoEntrega || '',
        };
        r.qtdChapasTotal = P.rules.totalChapas(r);
        return r;
      },
    }),
    metasMaquinas: C((r) => 'Meta diária ' + r.maquinaId + ' desde ' + r.inicioVigencia),
    painelMaquinas: C((r) => 'Estado da máquina ' + r.maquinaId),
    programacao: C((r) => `Programação OF ${r.numeroOF || r.pedidoId} · ${r.maquinaCodigo || ''} · ${r.data || ''}`),
    paradas: C((r) => 'Parada ' + r.id),
    setups: C((r) => 'Setup ' + r.id),
    producao: C((r) => 'Apontamento ' + r.id),
    apontamentosImportados: C((r) => 'Importação OF ' + r.numeroOF),
    saidasPCP: C((r) => 'Saída OF ' + r.numeroOF),
    operadores: C((r) => r.nome),
    estoque: C((r) => r.codigo),
    chapas: C((r) => `Lote ${r.tipo || ''} ${r.largura || ''}×${r.comprimento || ''}`),
    entregas: C((r) => `Entrega OF ${r.numeroOF || r.pedidoId} · ${r.dataEntrega || 'sem data'}`),
    historico: C((r) => r.id),
    config: C((r) => r.chave),
  };
  const shapes = {
    // Programação diária (tela Programação): um registro = uma etapa de uma OF numa máquina num dia. Horários são calculados pelo turno.
    programacao: {
      pedidoId: '',
      numeroOF: '',
      cliente: '',
      maquinaId: '',
      maquinaCodigo: '',
      data: 'AAAA-MM-DD',
      sequencia: 0,
      qtd: 0,
      ppc: 1,
      etapa: 'RISCAGEM|IMPRESSAO|CORTE_VINCO|COLAGEM_DOBRAGEM',
      etapaNome: '',
      ordemEtapa: 1,
      setupMin: null,
      obs: '',
      concluido: false,
      tipo: 'PRODUCAO',
    },
    paradas: { maquinaId: '', tipo: '', inicio: 'ISO', fim: 'ISO', motivo: '', operador: '' },
    setups: { maquinaId: '', pedidoAnteriorId: '', proximoPedidoId: '', inicio: 'ISO', fim: 'ISO', motivo: '' },
    producao: {
      pedidoId: '',
      maquinaId: '',
      data: 'AAAA-MM-DD',
      quantidade: 0,
      unidade: '',
      operacao: '',
      observacao: '',
      informadoPor: '',
    },
    metasMaquinas: {
      maquinaId: '',
      inicioVigencia: 'AAAA-MM-DD',
      metaDia: 0,
      unidade: '',
      diasSemana: [],
      observacao: '',
    },
    // Bloco 2 · Etapa A — estruturas guardadas DENTRO do pedido (ainda sem motor de programação):
    'pedidos.bandas[]': {
      numero: 1,
      qtdChapas: 0,
      larguraMm: 0,
      comprimentoMm: 0,
      maquinaId: 'Flexoslotter',
      status: 'Aguardando|Em produção|Concluída',
    },
    'pedidos.preparacaoLotes[]': {
      id: '',
      operacao: 'CORTE|VINCO|CORTE_VINCO',
      maquinaId: '',
      qtdChapas: 0,
      inicioPrevisto: 'ISO',
      fimPrevisto: 'ISO',
      status: 'Aguardando|Em produção|Concluído',
    },
    'pedidos.etapas[]': { id: '', ordem: 1, nome: '', maquinaId: '', operacao: 'código de OPERACOES (opcional)' },
  };

  function validateMachine(m, ctx) {
    const E = [],
      add = (campo, msg) => E.push({ campo, msg });
    if (!m.codigo) add('codigo', 'Informe o código da máquina.');
    else if (ctx.machines.some((x) => x.id !== m.id && x.ativo !== false && norm(x.codigo) === norm(m.codigo)))
      add('codigo', `Já existe uma máquina com o código ${m.codigo}.`);
    if (!m.nome) add('nome', 'Informe o nome da máquina.');
    if (!STATUS_MAQUINA[m.status]) add('status', 'Status da máquina inválido.');
    else if ('previous' in ctx) {
      const e = P.rules.erroTransicaoMaquina(ctx.previous, { ...(ctx.previous || {}), ...m }, {});
      if (e) add('status', e);
    }
    for (const [k, l, max] of [
      ['capacidadeHora', 'Capacidade por hora'],
      ['setupMedioMin', 'Setup médio'],
      ['qtdOperadores', 'Qtd. de operadores'],
      ['eficienciaPct', 'Eficiência', 100],
      ['disponibilidadePct', 'Disponibilidade', 100],
    ]) {
      const v = m[k];
      if (v == null || v === '') continue;
      if (typeof v !== 'number' || v < 0 || (max && v > max))
        add(k, `${l} deve ser um número${max ? ' entre 0 e ' + max : ' maior ou igual a zero'}.`);
    }
    for (const k of ['horarioInicio', 'horarioFim', 'almocoInicio', 'almocoFim'])
      if (m[k] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(m[k])) add(k, 'Horário inválido (use HH:MM).');
    if (
      m.operacoes != null &&
      (!Array.isArray(m.operacoes) || m.operacoes.some((x) => !OPERACOES.some(([k]) => k === x)))
    )
      add('operacoes', 'Operação inválida na lista de operações disponíveis.');
    const PK = [
        ['larguraTotalMm', 'Largura total'],
        ['larguraUtilMm', 'Largura útil'],
        ['puxadaMinMm', 'Puxada mínima'],
        ['puxadaMaxMm', 'Puxada máxima'],
      ],
      filled = PK.filter(([k]) => m[k] != null && m[k] !== '');
    if (filled.length && P.rules.classeMaquina(m) !== 'flexo')
      add(
        'larguraTotalMm',
        'Parâmetros de impressora só se aplicam a máquinas do tipo Flexoslotter (ou Impressora, cadastro antigo).'
      );
    for (const [k, l] of filled)
      if (typeof m[k] !== 'number' || !isFinite(m[k]) || m[k] <= 0)
        add(k, `${l} deve ser um número maior que zero (mm).`);
    if (
      typeof m.larguraTotalMm === 'number' &&
      typeof m.larguraUtilMm === 'number' &&
      m.larguraUtilMm > m.larguraTotalMm
    )
      add('larguraUtilMm', 'A largura útil não pode superar a largura total.');
    if (typeof m.puxadaMinMm === 'number' && typeof m.puxadaMaxMm === 'number' && m.puxadaMinMm > m.puxadaMaxMm)
      add('puxadaMinMm', 'A puxada mínima não pode superar a puxada máxima.');
    return E;
  }
  // Bloco 2 · Etapa A: chapas, dimensões, bandas e preparação. Valida dados; não calcula programação.
  function validateOrderB2(o, ctx, add) {
    const has = (v) => v != null && v !== '',
      pos = (v) => typeof v === 'number' && isFinite(v) && v > 0,
      mq = (id) => ctx.machines.find((m) => m.id === id);
    if (has(o.tipoFabricacao) && !TIPOS_FABRICACAO.some(([k]) => k === o.tipoFabricacao))
      add('tipoFabricacao', 'Tipo de fabricação inválido.');
    for (const [k, l] of [
      ['chapasPorCaixa', 'Chapas por caixa'],
      ['larguraChapaMm', 'Largura da chapa'],
      ['comprimentoChapaMm', 'Comprimento da chapa'],
      ['larguraFinalMm', 'Largura final'],
      ['comprimentoFinalMm', 'Comprimento final'],
    ])
      if (has(o[k]) && !pos(o[k])) add(k, `${l} deve ser um número maior que zero.`);
    if (o.tipoFabricacao === 'ESPECIAL' && !pos(o.chapasPorCaixa))
      add('chapasPorCaixa', 'Tipo Especial: informe a quantidade de chapas por caixa.');
    if (
      has(o.chapasAdicionais) &&
      (typeof o.chapasAdicionais !== 'number' || !Number.isInteger(o.chapasAdicionais) || o.chapasAdicionais < 0)
    )
      add('chapasAdicionais', 'Chapas adicionais deve ser um número inteiro maior ou igual a zero.');
    if (has(o.preparacaoOperacao) && !PREPARACOES.some(([k]) => k === o.preparacaoOperacao))
      add('preparacaoOperacao', 'Preparação inválida.');
    const f1 = has(o.larguraFinalMm),
      f2 = has(o.comprimentoFinalMm);
    if (f1 !== f2) add('larguraFinalMm', 'Informe largura e comprimento finais (ou nenhum dos dois).');
    else if (f1 && pos(o.larguraFinalMm) && pos(o.comprimentoFinalMm)) {
      if (!pos(o.larguraChapaMm) || !pos(o.comprimentoChapaMm))
        add(
          'larguraChapaMm',
          'Para informar a dimensão final, informe também a largura e o comprimento da chapa original.'
        );
      else {
        const v = P.rules.viabilidadeCorte(
          { largura: o.larguraChapaMm, comprimento: o.comprimentoChapaMm },
          { largura: o.larguraFinalMm, comprimento: o.comprimentoFinalMm }
        );
        if (v.status === 'impossivel') add('larguraFinalMm', v.msg);
      }
    }
    const B = o.bandas || [];
    if (B.length && o.tipoFabricacao !== 'DUAS_BANDAS')
      add('bandas', 'Bandas só se aplicam ao tipo de fabricação "Duas bandas".');
    B.forEach((b, i) => {
      const n = `Banda ${b.numero || i + 1}`;
      for (const [k, l] of [
        ['qtdChapas', 'quantidade de chapas'],
        ['larguraMm', 'largura'],
        ['comprimentoMm', 'comprimento'],
      ])
        if (has(b[k]) && !pos(b[k])) add('bandas', `${n}: ${l} deve ser um número maior que zero.`);
      if (b.maquinaId) {
        const m = mq(b.maquinaId);
        if (!m) add('bandas', `${n}: máquina não cadastrada.`);
        else if (P.rules.classeMaquina(m) !== 'flexo')
          add('bandas', `${n}: a impressão deve ser programada em uma Flexoslotter.`);
      }
      if (has(b.status) && !STATUS_BANDA.includes(b.status)) add('bandas', `${n}: status inválido.`);
    });
    if (!o.distribuirBandas && new Set(B.map((b) => b.maquinaId).filter(Boolean)).size > 1)
      add(
        'bandas',
        'As bandas estão em impressoras diferentes: marque "Distribuir bandas entre impressoras diferentes?" ou use a mesma máquina nas duas.'
      );
    const L = o.preparacaoLotes || [],
      prep = o.preparacaoOperacao;
    if (L.length && (!prep || prep === 'SEM'))
      add(
        'preparacaoLotes',
        'Há lotes de preparação, mas o pedido está "sem preparação" ou sem a preparação definida.'
      );
    L.forEach((l, i) => {
      const n = `Lote de preparação ${i + 1}`;
      if (!['CORTE', 'VINCO', 'CORTE_VINCO'].includes(l.operacao))
        add('preparacaoLotes', `${n}: escolha corte, vinco ou corte e vinco.`);
      else if ((prep === 'CORTE' && l.operacao !== 'CORTE') || (prep === 'VINCO' && l.operacao !== 'VINCO'))
        add('preparacaoLotes', `${n}: a operação não combina com a preparação do pedido.`);
      if (has(l.qtdChapas) && !pos(l.qtdChapas))
        add('preparacaoLotes', `${n}: quantidade de chapas deve ser um número maior que zero.`);
      if (l.maquinaId && !mq(l.maquinaId)) add('preparacaoLotes', `${n}: máquina não cadastrada.`);
      if (has(l.status) && !STATUS_LOTE.includes(l.status)) add('preparacaoLotes', `${n}: status inválido.`);
    });
    if (!o.dividirPreparacao && new Set(L.map((l) => l.maquinaId).filter(Boolean)).size > 1)
      add('preparacaoLotes', 'Lotes em máquinas diferentes exigem "Dividir preparação entre máquinas?" marcado.');
  }
  function validateOrder(o, ctx) {
    const E = [],
      add = (campo, msg) => E.push({ campo, msg }),
      isNum = (v) => typeof v === 'number' && isFinite(v);
    if (!o.numero) add('numero', 'Informe o número do pedido comercial.');
    // Um pedido comercial pode conter muitas OFs. Só a OF identifica uma fabricação definitivamente.
    // Sem OF, a combinação pedido + cliente + produto é provisória: colisões não podem ser resolvidas automaticamente.
    const outros = ctx.orders.filter((x) => x.id !== o.id && x.ativo !== false);
    if (o.numeroOF && outros.some((x) => norm(x.numeroOF) === norm(o.numeroOF)))
      add('numeroOF', `Já existe uma OF com o número ${o.numeroOF}.`);
    if (
      !o.numeroOF &&
      outros.some(
        (x) =>
          norm(x.numero) === norm(o.numero) &&
          norm(x.cliente) === norm(o.cliente) &&
          norm(x.produto) === norm(o.produto)
      )
    )
      add(
        'numeroOF',
        'Registro provisório com o mesmo pedido, cliente e produto já existente: atualize esse registro ou informe a OF.'
      );
    if (!o.cliente) add('cliente', 'Informe o cliente.');
    if (!o.produto) add('produto', 'Informe o produto.');
    if (!isNum(o.qtdSolicitada) || o.qtdSolicitada <= 0)
      add('qtdSolicitada', 'Quantidade solicitada deve ser um número maior que zero.');
    if (o.qtdProduzida != null && o.qtdProduzida !== '' && (!isNum(o.qtdProduzida) || o.qtdProduzida < 0))
      add('qtdProduzida', 'Quantidade produzida deve ser um número maior ou igual a zero.');
    if (
      o.qtdCores != null &&
      o.qtdCores !== '' &&
      (!isNum(o.qtdCores) || o.qtdCores < 0 || !Number.isInteger(o.qtdCores))
    )
      add('qtdCores', 'Quantidade de cores deve ser um número inteiro maior ou igual a zero.');
    // Prazo pode estar ausente enquanto a planilha registra CHAPA, PRONTO ou PAGAMENTO.
    if (o.dataPedido && o.prazoEntrega && o.prazoEntrega < o.dataPedido)
      add('prazoEntrega', 'Prazo de entrega anterior à data do pedido.');
    if (o.numeroOF && !String(o.numeroOF).trim()) add('numeroOF', 'OF inválida.');
    if (!PRIORIDADES[o.prioridade]) add('prioridade', 'Prioridade inválida (use P1, P2, P3 ou P4).');
    if (!STATUS_PEDIDO.includes(o.status)) add('status', 'Status inválido.');
    (o.etapas || []).forEach((e, i) => {
      if (!e.nome) add('etapas', `Etapa ${i + 1}: informe o nome.`);
      if (e.maquinaId && !ctx.machines.some((m) => m.id === e.maquinaId))
        add('etapas', `Etapa ${i + 1}: máquina não cadastrada.`);
      if (e.operacao && !OPERACOES.some(([k]) => k === e.operacao)) add('etapas', `Etapa ${i + 1}: operação inválida.`);
    });
    validateOrderB2(o, ctx, add);
    return E;
  }
  P.schema = {
    PRIORIDADES,
    STATUS_PEDIDO,
    STATUS_MAQUINA,
    TIPOS_MAQUINA,
    TIPO_LABEL,
    OPERACOES,
    TIPOS_FABRICACAO,
    PREPARACOES,
    STATUS_BANDA,
    STATUS_LOTE,
    MACHINE_FIELDS,
    ORDER_FIELDS,
    collections,
    shapes,
    validateMachine,
    validateOrder,
  };
})();
