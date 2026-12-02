/* Dados de demonstração — pedidos TESTE (fictícios). Máquinas: as 9 principais da relação oficial + a coladeira manual auxiliar de reserva.
   Nenhuma capacidade, modelo ou velocidade é preenchida (só a marca CINTAPACK da arqueadora, informada pela fábrica). */
(function () {
  const P = window.PCP, now = () => P.util.nowISO();
  const d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return P.util.isoDate(x); };
  const mid = (c) => 'maq_' + c.toLowerCase().replace(/[^a-z0-9]/g, '');
  const mk = (codigo, nome, tipo, status) => ({ id: mid(codigo), codigo, nome, tipo, status, reserva: codigo === 'COL-MANUAL-01', marca: codigo === 'ARQ-01' ? 'CINTAPACK' : '', modelo: '', operacoes: P.rules.operacoesPadrao(P.rules.classeDoTipo(tipo)), ...(P.rules.classeDoTipo(tipo) === 'flexo' ? { larguraTotalMm: null, larguraUtilMm: null, puxadaMinMm: null, puxadaMaxMm: null } : {}), operadorResponsavel: '', qtdOperadores: null, capacidadeHora: null, unidadeCapacidade: '', setupMedioMin: null, eficienciaPct: null, disponibilidadePct: null, turnos: '', horarioInicio: '', horarioFim: '', almocoInicio: '', almocoFim: '', descansos: '', manutencao: '', obs: codigo === 'COL-MANUAL-01' ? 'Reserva: só entra na programação se ativada pelo usuário em emergência.' : '', versao: 1, ativo: true, criadoEm: now(), atualizadoEm: now() });
  const MAQ = [['COL-01', 'Coladeira/Dobradeira automática', 'Coladeira/Dobradeira', 'ATIVA'], ['IMP-01', 'Flexoslotter 1', 'Flexoslotter', 'ATIVA'], ['IMP-02', 'Flexoslotter 2', 'Flexoslotter', 'ATIVA'], ['IMP-03', 'Flexoslotter 3', 'Flexoslotter', 'ATIVA'], ['CV-01', 'Corte e Vinco Plana', 'Corte e Vinco Plana', 'ATIVA'], ['RISC-01', 'Riscadeira 1', 'Riscadeira', 'ATIVA'], ['RISC-02', 'Riscadeira 2', 'Riscadeira', 'ATIVA'], ['RISC-03', 'Riscadeira 3', 'Riscadeira', 'ATIVA'], ['ARQ-01', 'Arqueadora semiautomática CINTAPACK', 'Arqueadora', 'ATIVA'], ['COL-MANUAL-01', 'Coladeira manual', 'Coladeira manual', 'RESERVA_PARADA']];
  const AZ = 'GRUPO-AZUL (TESTE)', VM = 'GRUPO-VERM (TESTE)';
  // num, cliente, produto, solic, prod, pedido(d), prazo(d), prio, status, etapas, cor, ncores, grupo, urgente
  const ORD = [
    ['1001', 'A', 'Caixa TESTE 1', 5000, 5000, -12, -3, 'P3', 'Concluído', [['Impressão', 'IMP-01'], ['Corte e Vinco', 'CV-01']], 'Azul TESTE', 1, AZ, false],
    ['1002', 'B', 'Caixa TESTE 2', 8000, 3000, -6, 1, 'P2', 'Em produção', [['Impressão', 'IMP-02'], ['Corte e Vinco', 'CV-01']], 'Vermelho TESTE', 2, VM, false],
    ['1003', 'C', 'Caixa TESTE 3', 2000, 0, -4, 2, 'P3', 'Programado', [['Impressão', 'IMP-03'], ['Riscagem', 'RISC-01']], 'Azul TESTE', 1, AZ, false],
    ['1004', 'A', 'Caixa TESTE 4', 12000, 0, -3, 4, 'P3', 'Aguardando material', [['Impressão', 'IMP-01'], ['Corte e Vinco', 'CV-01'], ['Colagem', 'COL-01']], 'Vermelho TESTE', 2, VM, false],
    ['1005', 'B', 'Caixa TESTE 5', 3000, 0, -2, 5, 'P4', 'Aguardando programação', [['Riscagem', 'RISC-02'], ['Colagem', 'COL-01']], '', 0, '', false],
    ['1006', 'C', 'Caixa TESTE 6', 1500, 0, 0, 1, 'P1', 'Aguardando programação', [['Impressão', 'IMP-02'], ['Corte e Vinco', 'CV-01']], 'Preto TESTE', 1, '', true],
    ['1007', 'A', 'Caixa TESTE 7', 6000, 1000, -9, -1, 'P2', 'Parcialmente produzido', [['Impressão', 'IMP-01']], 'Azul TESTE', 1, AZ, false],
    ['1008', 'B', 'Caixa TESTE 8', 4000, 0, -2, 3, 'P3', 'Aguardando regulagem', [['Impressão', 'IMP-03'], ['Riscagem', 'RISC-03']], 'Vermelho TESTE', 2, VM, false],
    ['1009', 'C', 'Caixa TESTE 9', 2500, 0, -5, 6, 'P3', 'Parado', [['Corte e Vinco', 'CV-01']], '', 0, '', false],
    ['1010', 'A', 'Caixa TESTE 10', 9000, 0, -1, 7, 'P3', 'Aguardando máquina', [['Impressão', 'IMP-02'], ['Colagem', 'COL-01']], 'Preto TESTE', 1, '', false],
    ['1011', 'B', 'Caixa TESTE 11', 700, 0, -8, 9, 'P4', 'Cancelado', [['Riscagem', '']], '', 0, '', false],
    ['1012', 'C', 'Caixa TESTE 12', 3500, 0, 0, 8, 'P2', 'Programado', [['Impressão', 'IMP-03'], ['Corte e Vinco', 'CV-01']], 'Azul TESTE', 1, AZ, false],
  ];
  const mkO0 = (r) => ({ id: 'ped_t' + r[0], numero: r[0], cliente: 'Cliente Teste ' + r[1], produto: r[2], descricao: 'TESTE — dado fictício', qtdSolicitada: r[3], qtdProduzida: r[4], qtdRestante: Math.max(0, r[3] - r[4]), dataPedido: d(r[5]), prazoEntrega: d(r[6]), dataProgramada: '', dataRealProducao: '', dataConclusao: r[8] === 'Concluído' ? d(-3) : '', prioridade: r[7], status: r[8], urgente: r[13], corImpressao: r[10], qtdCores: r[11], grupoImpressao: r[12], tipoChapa: 'Chapa TESTE', dimensoes: '400x300x200 (TESTE)', observacoes: 'TESTE', etapas: r[9].map(([nome, c], i) => ({ id: 'etp_t' + r[0] + i, ordem: i + 1, nome, maquinaId: c ? mid(c) : '' })), versao: 1, ativo: true, criadoEm: now(), atualizadoEm: now() });
  const OP_ETAPA = { impressao: 'IMPRESSAO', 'corte e vinco': 'CORTE_VINCO', riscagem: 'RISCAGEM', colagem: 'COLAGEM_DOBRAGEM' };
  // Bloco 2 · Etapa A: campos novos. Nenhuma dimensão de chapa é preenchida (não informado). O pedido 1004 usa "duas bandas" só para demonstrar o cálculo de chapas.
  const mkO = (r) => {
    const o = { ...mkO0(r), prazoOriginal: d(r[6]), tipoFabricacao: r[0] === '1004' ? 'DUAS_BANDAS' : 'PADRAO', chapasPorCaixa: null, chapasAdicionais: null, larguraChapaMm: null, comprimentoChapaMm: null, preparacaoOperacao: '', larguraFinalMm: null, comprimentoFinalMm: null, dividirPreparacao: false, distribuirBandas: false, bandas: [], preparacaoLotes: [] };
    o.etapas = o.etapas.map((e) => ({ ...e, operacao: OP_ETAPA[P.util.norm(e.nome)] || '' }));
    o.qtdChapasTotal = P.rules.totalChapas(o); return o;
  };
  // Identificação restrita a pedidos de demonstração criados por ESTE seed.
  // Nunca identifica pedidos importados pela semelhança de cliente, produto ou número comercial.
  const ehPedidoDemonstracao = (o) =>
    /^ped_t(?:100[1-9]|101[0-2])$/.test(String(o && o.id || '')) &&
    (o.descricao === 'TESTE — dado fictício' || /^Cliente Teste [ABC]$/.test(String(o.cliente || '')) || /^Caixa TESTE (?:[1-9]|1[0-2])$/.test(String(o.produto || '')));
  const pedidosDemonstracao = async () => (await P.storage.load('pedidos')).filter(ehPedidoDemonstracao);
  // Remoção excepcional dos dados fictícios (dados reais jamais entram neste filtro).
  // Não apaga históricos e não interfere na configuração de carga inicial.
  const removerPedidosDemonstracao = async (idsSelecionados) => {
    const ids = new Set(idsSelecionados || []), all = await P.storage.load('pedidos');
    const eligible = all.filter((o) => ids.has(o.id) && ehPedidoDemonstracao(o));
    if (!eligible.length) return 0;
    await P.storage.save('pedidos', all.filter((o) => !eligible.some((t) => t.id === o.id)));
    await P.history.log({ entidade: 'config', registroId: 'cfg_limpeza_testes', rotulo: 'Limpeza de demonstração', acao: 'remoção de pedidos fictícios', motivo: `${eligible.length} pedidos fictícios removidos mediante confirmação: ${eligible.map((o) => o.numero).join(', ')}` });
    return eligible.length;
  };
  P.seed = { ehPedidoDemonstracao, pedidosDemonstracao, removerPedidosDemonstracao,
    async ensure() {
      const cfg = await P.storage.load('config');
      if (!cfg.some((c) => c.chave === 'seeded')) {
        // Primeira utilização real: cadastrar as máquinas-base, SEM pedidos fictícios.
        // Nunca sobrescrever pedidos existentes (inclusive dados restaurados/importados).
        if (!(await P.storage.load('maquinas')).length) await P.storage.save('maquinas', MAQ.map((m) => mk(...m)));
        await P.storage.save('config', [...cfg, { id: 'cfg_seeded', chave: 'seeded', valor: true }]);
      }
      await P.seed.migrate();
    },
    // Migrações aditivas (reserva do Bloco 1 + campos da Etapa A do Bloco 2). Ver js/services/migrations.js.
    async migrate() { return P.migrations.run(); },
    async load() { // substitui máquinas e pedidos locais pelos dados TESTE; o histórico é preservado
      await P.storage.save('maquinas', MAQ.map((m) => mk(...m)));
      await P.storage.save('pedidos', ORD.map(mkO));
      await P.storage.save('config', [{ id: 'cfg_seeded', chave: 'seeded', valor: true }]);
      await P.history.log({ entidade: 'config', registroId: 'cfg_seeded', rotulo: 'Dados TESTE', acao: 'dados de demonstração carregados', motivo: 'Carga inicial de dados fictícios (TESTE)' });
    },
  };
})();
