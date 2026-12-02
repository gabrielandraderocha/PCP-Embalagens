/* Testes da Etapa A do Bloco 02 (lógica pura + persistência em armazenamento simulado). Rodar: node testes/testes_etapa_a.js */
const vm = require('vm'),
  fs = require('fs'),
  R = require('path').join(__dirname, '..') + '/';
const store = {};
const sb = {
  console,
  localStorage: {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => (store[k] = String(v)),
    removeItem: (k) => {
      delete store[k];
    },
  },
  Date,
  JSON,
  Math,
  Map,
  Set,
  String,
  Number,
  Array,
  Object,
  isNaN,
  isFinite,
  Promise,
  Error,
  RegExp,
};
sb.window = sb;
vm.createContext(sb);
for (const f of [
  'js/core/util.js',
  'js/core/schema.js',
  'js/core/rules.js',
  'js/core/relacao.js',
  'js/services/storage.js',
  'js/services/history.js',
  'js/services/repository.js',
  'js/services/machine-actions.js',
  'js/services/migrations.js',
  'js/services/excel.js',
  'js/data/seed.js',
])
  vm.runInContext(fs.readFileSync(R + f, 'utf8'), sb, { filename: f });
const P = sb.PCP;
let fail = 0,
  n = 0;
const ok = (c, m) => {
  n++;
  if (!c) {
    fail++;
    console.log('FALHA:', m);
  } else console.log('ok:', m);
};
const thr = async (fn) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message;
  }
};
const reset = async () => {
  Object.keys(store).forEach((k) => delete store[k]);
  await P.seed.load();
  await P.seed.migrate();
};
const MR = () => P.repo('maquinas'),
  PR = () => P.repo('pedidos');
const base = (o = {}) => ({
  numero: 'T-' + Math.random().toString(36).slice(2, 7),
  cliente: 'C',
  produto: 'P',
  qtdSolicitada: 1000,
  prazoEntrega: '2026-12-01',
  prioridade: 'P3',
  status: 'Aguardando programação',
  ...o,
});
const errs = async (o) => P.schema.validateOrder(o, { orders: await PR().list(), machines: await MR().list() });

(async () => {
  await reset();
  const mq = await MR().list(),
    by = (c) => mq.find((m) => m.codigo === c),
    R_ = P.rules;
  // ---- 1. classes e tipos
  ok(
    R_.classeDoTipo('Flexoslotter') === 'flexo' && R_.classeDoTipo('Impressora') === 'flexo',
    'Flexoslotter e Impressora (legado) = classe flexo'
  );
  ok(
    R_.classeDoTipo('Riscadeira') === 'riscadeira' && R_.classeDoTipo('Riscador') === 'riscadeira',
    'Riscadeira e Riscador (legado) = classe riscadeira'
  );
  ok(
    R_.classeDoTipo('Arqueadora') === 'arqueadora' &&
      R_.classeDoTipo('Corte e Vinco Plana') === 'cvplana' &&
      R_.classeDoTipo('Coladeira/Dobradeira') === 'coladeira' &&
      R_.classeDoTipo('xyz') === 'outro',
    'demais classes e tipo desconhecido = outro'
  );
  ok(
    ['Flexoslotter', 'Riscadeira', 'Arqueadora', 'Corte e Vinco Plana', 'Coladeira/Dobradeira'].every((t) =>
      P.schema.TIPOS_MAQUINA.includes(t)
    ) && P.schema.TIPOS_MAQUINA.includes('Impressora'),
    'tipos novos disponíveis e tipos antigos mantidos'
  );
  // ---- 2. operações disponíveis
  ok(P.schema.OPERACOES.length === 8, 'as 8 operações da lista estão definidas');
  ok(R_.operacoesPadrao('flexo').join() === 'IMPRESSAO', 'Flexoslotter: só impressão (acabamento não inventado)');
  ok(
    R_.operacoesPadrao('riscadeira').join() === 'CORTE,VINCO,REDIMENSIONAMENTO',
    'riscadeira: corte, vinco e redimensionamento (exatamente o definido pela fábrica)'
  );
  ok(
    !R_.operacoesPadrao('cvplana').includes('REDIMENSIONAMENTO') &&
      R_.operacoesPadrao('cvplana').includes('CORTE_VINCO'),
    'Corte e Vinco Plana: sem redimensionamento por padrão'
  );
  ok(
    mq.every((m) => Array.isArray(m.operacoes)) && by('IMP-01').operacoes.join() === 'IMPRESSAO' && !!by('ARQ-01'),
    'seed: toda máquina tem operações; ARQ-01 (arqueadora CINTAPACK) cadastrada'
  );
  const x = await MR().update(by('RISC-01').id, { operacoes: ['CORTE', 'RISCAGEM'] });
  ok(
    x.operacoes.join() === 'CORTE,RISCAGEM' && (await MR().get(x.id)).operacoes.length === 2,
    'operações editáveis e persistidas (mais de uma por máquina)'
  );
  ok(
    P.schema
      .validateMachine({ ...by('RISC-01'), operacoes: ['VOAR'] }, { machines: mq })
      .some((e) => e.campo === 'operacoes'),
    'operação inválida é recusada pela validação'
  );
  // ---- 3. parâmetros da impressora
  ok(
    by('IMP-01').larguraTotalMm === null && by('IMP-02').puxadaMaxMm === null && !('larguraTotalMm' in by('RISC-01')),
    'parâmetros da impressora vazios (null) e só nas Flexoslotter; nada inventado'
  );
  const vm_ = (id, patch) => P.schema.validateMachine({ ...mq.find((m) => m.id === id), ...patch }, { machines: mq });
  const imp = by('IMP-01').id;
  ok(
    vm_(imp, { larguraTotalMm: 2200.5, larguraUtilMm: 2000.25, puxadaMinMm: 300, puxadaMaxMm: 1200.5 }).length === 0,
    'aceita valores decimais positivos'
  );
  ok(
    vm_(imp, { larguraTotalMm: 2000, larguraUtilMm: 2100 }).some((e) => e.campo === 'larguraUtilMm'),
    'largura útil > total: recusado'
  );
  ok(vm_(imp, { larguraTotalMm: 2000, larguraUtilMm: 2000 }).length === 0, 'largura útil = total: permitido');
  ok(
    vm_(imp, { puxadaMinMm: 900, puxadaMaxMm: 800 }).some((e) => e.campo === 'puxadaMinMm'),
    'puxada mínima > máxima: recusado'
  );
  ok(
    vm_(imp, { larguraTotalMm: 0 }).some((e) => e.campo === 'larguraTotalMm') &&
      vm_(imp, { puxadaMaxMm: -5 }).some((e) => e.campo === 'puxadaMaxMm') &&
      vm_(imp, { larguraUtilMm: 'abc' }).some((e) => e.campo === 'larguraUtilMm'),
    'zero, negativo e texto: recusados'
  );
  ok(
    vm_(by('RISC-01').id, { larguraTotalMm: 1000 }).some((e) => e.campo === 'larguraTotalMm'),
    'parâmetros de impressora em máquina que não é impressora: recusado'
  );
  for (const c of ['IMP-01', 'IMP-02', 'IMP-03'])
    await MR().update(by(c).id, {
      larguraTotalMm: 2000 + mq.indexOf(by(c)),
      larguraUtilMm: 1900,
      puxadaMinMm: 400,
      puxadaMaxMm: 1000,
    });
  const mq2 = await MR().list();
  ok(
    ['IMP-01', 'IMP-02', 'IMP-03'].every((c) => mq2.find((m) => m.codigo === c).larguraUtilMm === 1900) &&
      mq2.find((m) => m.codigo === 'IMP-02').larguraTotalMm !== mq2.find((m) => m.codigo === 'IMP-03').larguraTotalMm,
    'cada impressora guarda seus próprios parâmetros e persistem'
  );
  await MR().update(by('IMP-01').id, { larguraUtilMm: 1800 }, { motivo: 'teste' });
  const hh = (await P.history.list()).find(
    (h) =>
      h.rotulo === 'IMP-01' &&
      (h.campos || []).some((c) => c.campo === 'larguraUtilMm' && c.de === 1900 && c.para === 1800)
  );
  ok(!!hh, 'edição posterior dos parâmetros fica no histórico (de → para)');
  const aoa = P.excel.machinesAoa(await MR().list()),
    head = aoa[0];
  ok(
    [
      'Largura total (mm)',
      'Largura útil (mm)',
      'Puxada mínima (mm)',
      'Puxada máxima (mm)',
      'Operações que esta máquina executa',
    ].every((h) => head.includes(h)),
    'exportação Excel de máquinas inclui parâmetros e operações'
  );
  const rIMP = aoa.find((r) => r[0] === 'IMP-01'),
    rRISC = aoa.find((r) => r[0] === 'RISC-01');
  ok(
    rIMP[head.indexOf('Largura útil (mm)')] === 1800 &&
      rIMP[head.indexOf('Operações que esta máquina executa')] === 'Impressão' &&
      rRISC[head.indexOf('Operações que esta máquina executa')] === 'Corte; Riscagem' &&
      rRISC[head.indexOf('Largura total (mm)')] === '',
    'valores exportados corretos (operações por extenso; vazio quando não se aplica)'
  );
  // ---- 4. chapas por caixa
  const mk = async (o) => PR().create(base(o));
  ok(
    (await mk({ tipoFabricacao: 'PADRAO', qtdSolicitada: 1000 })).qtdChapasTotal === 1000,
    'padrão: 1 caixa = 1 chapa'
  );
  ok(
    (await mk({ tipoFabricacao: 'DUAS_BANDAS', qtdSolicitada: 1000 })).qtdChapasTotal === 2000,
    'duas bandas: 1 caixa = 2 chapas'
  );
  ok(
    (await mk({ tipoFabricacao: 'ESPECIAL', chapasPorCaixa: 3, qtdSolicitada: 500 })).qtdChapasTotal === 1500,
    'especial: chapas por caixa informadas manualmente'
  );
  ok(
    (await mk({ tipoFabricacao: 'ESPECIAL', chapasPorCaixa: 1.5, qtdSolicitada: 1001 })).qtdChapasTotal === 1502,
    'fração de chapa arredonda para cima'
  );
  ok(
    (await mk({ tipoFabricacao: 'PADRAO', qtdSolicitada: 1000, chapasAdicionais: 50 })).qtdChapasTotal === 1050,
    'chapas adicionais (perdas/ajustes) somam ao total'
  );
  ok(
    (await mk({ tipoFabricacao: 'PADRAO', chapasPorCaixa: 2, qtdSolicitada: 100 })).qtdChapasTotal === 200,
    'valor manual prevalece sobre o padrão do tipo'
  );
  ok(
    (await mk({ qtdSolicitada: 1000 })).qtdChapasTotal === null,
    'tipo não informado: total de chapas = não informado (não presume 1:1)'
  );
  ok(
    (await errs(base({ tipoFabricacao: 'ESPECIAL' }))).some((e) => e.campo === 'chapasPorCaixa'),
    'tipo especial sem chapas por caixa: recusado'
  );
  ok(
    (await errs(base({ chapasAdicionais: -1 }))).some((e) => e.campo === 'chapasAdicionais') &&
      (await errs(base({ chapasAdicionais: 1.5 }))).some((e) => e.campo === 'chapasAdicionais'),
    'chapas adicionais negativas ou fracionadas: recusadas'
  );
  ok(
    (await errs(base({ tipoFabricacao: 'XX' }))).some((e) => e.campo === 'tipoFabricacao'),
    'tipo de fabricação inválido: recusado'
  );
  const alt = await PR().update((await mk({ tipoFabricacao: 'PADRAO', qtdSolicitada: 100 })).id, {
    qtdSolicitada: 250,
  });
  ok(alt.qtdChapasTotal === 250, 'total de chapas recalculado ao mudar a quantidade');
  // ---- 5. datas de entrega
  const pe = await mk({ prazoEntrega: '2026-11-10' });
  ok(pe.prazoOriginal === '2026-11-10' && pe.prazoEntrega === '2026-11-10', 'criação: prazo original = prazo atual');
  const pe2 = await PR().update(pe.id, { prazoEntrega: '2026-11-25' }, { motivo: 'cliente pediu' });
  ok(pe2.prazoOriginal === '2026-11-10' && pe2.prazoEntrega === '2026-11-25', 'mudar o prazo atual mantém o original');
  ok(
    (await P.history.list()).some(
      (h) =>
        h.rotulo === 'Pedido ' + pe.numero &&
        h.motivo === 'cliente pediu' &&
        h.campos.some((c) => c.campo === 'prazoEntrega' && c.de === '2026-11-10' && c.para === '2026-11-25')
    ),
    'mudança de prazo registrada no histórico (de → para, motivo)'
  );
  ok(!!(await thr(() => PR().update(pe.id, { prazoOriginal: '2026-12-31' }))), 'prazo original não pode ser alterado');
  ok(!!(await thr(() => PR().update(pe.id, { prazoOriginal: '' }))), 'prazo original não pode ser apagado');
  ok((await PR().get(pe.id)).prazoOriginal === '2026-11-10', 'prazo original intacto após as tentativas');
  const imp1 = await P.excel.parseOrders(
    [
      ['Número do pedido', 'Cliente', 'Produto', 'Quantidade solicitada', 'Prazo de entrega'],
      [pe.numero, 'C', 'P', 100, '30/11/2026'],
    ],
    { orders: await PR().list(), machines: await MR().list(), atualizar: true }
  );
  await PR().importMany(
    imp1.rows.filter((r) => !r.errors.length).map((r) => ({ data: r.data, id: r.id })),
    { motivo: 'import' }
  );
  const pe3 = await PR().get(pe.id);
  ok(
    pe3.prazoEntrega === '2026-11-30' && pe3.prazoOriginal === '2026-11-10',
    'atualização por Excel muda só o prazo atual; o original permanece'
  );
  // ---- 6. dimensões / viabilidade
  const V = R_.viabilidadeCorte;
  ok(
    V({ largura: 1000, comprimento: 800 }, { largura: 1000, comprimento: 800 }).status === 'padrao',
    'dimensão igual: CHAPA PADRÃO'
  );
  const red = V({ largura: 1200, comprimento: 900 }, { largura: 1000, comprimento: 800 });
  ok(
    red.status === 'reducao' && red.redLargura === 200 && red.redComprimento === 100,
    'exemplo 1200×900 → 1000×800: redução 200 e 100'
  );
  ok(
    V({ largura: 1200, comprimento: 900 }, { largura: 900, comprimento: 1000 }).status === 'pendente',
    'só cabe girando: validação manual (não presume rotação)'
  );
  ok(
    V({ largura: 1000, comprimento: 800 }, { largura: 1200, comprimento: 900 }).status === 'impossivel',
    'chapa final maior que a original: impossível'
  );
  ok(
    V({ largura: 1000, comprimento: 800 }, { largura: 1000, comprimento: 900 }).status === 'impossivel',
    'um lado maior: impossível'
  );
  ok(V({ largura: 1000 }, { largura: 1, comprimento: 1 }).status === 'incompleto', 'dados faltando: incompleto');
  const dim = { larguraChapaMm: 1200, comprimentoChapaMm: 900 };
  ok(
    (await errs(base({ ...dim, larguraFinalMm: 1000, comprimentoFinalMm: 800 }))).length === 0,
    'redução válida é aceita'
  );
  ok(
    (await errs(base({ ...dim, larguraFinalMm: 1300, comprimentoFinalMm: 800 }))).some(
      (e) => e.campo === 'larguraFinalMm'
    ),
    'transformação impossível: recusada com mensagem'
  );
  ok(
    (await errs(base({ ...dim, larguraFinalMm: 1000 }))).some((e) => e.campo === 'larguraFinalMm'),
    'só uma dimensão final: recusado'
  );
  ok(
    (await errs(base({ larguraFinalMm: 1000, comprimentoFinalMm: 800 }))).some((e) => e.campo === 'larguraChapaMm'),
    'dimensão final sem a original: recusado'
  );
  ok(
    (await errs(base({ larguraChapaMm: -5 }))).some((e) => e.campo === 'larguraChapaMm'),
    'dimensão negativa: recusada'
  );
  const pd = await mk({ ...dim, larguraFinalMm: 1000, comprimentoFinalMm: 800, preparacaoOperacao: 'CORTE' });
  ok(
    pd.larguraChapaMm === 1200 && pd.larguraFinalMm === 1000,
    'dimensões original e final convivem (a original nunca é substituída)'
  );
  const pd2 = await PR().update(pd.id, { larguraFinalMm: 900, comprimentoFinalMm: 700 });
  ok(pd2.larguraChapaMm === 1200 && pd2.comprimentoChapaMm === 900, 'alterar a final não mexe na original');
  // ---- 7. bandas
  const fx = (c) => by(c).id;
  ok(
    (
      await errs(
        base({
          tipoFabricacao: 'DUAS_BANDAS',
          bandas: [
            { numero: 1, qtdChapas: 500, maquinaId: fx('IMP-01') },
            { numero: 2, qtdChapas: 500, maquinaId: fx('IMP-01') },
          ],
        })
      )
    ).length === 0,
    'duas bandas na mesma impressora: aceito'
  );
  const dif = {
    tipoFabricacao: 'DUAS_BANDAS',
    bandas: [
      { numero: 1, maquinaId: fx('IMP-01') },
      { numero: 2, maquinaId: fx('IMP-02') },
    ],
  };
  ok(
    (await errs(base(dif))).some((e) => e.campo === 'bandas'),
    'bandas em impressoras diferentes sem a opção: recusado'
  );
  ok(
    (await errs(base({ ...dif, distribuirBandas: true }))).length === 0,
    'bandas em impressoras diferentes com "distribuir": aceito'
  );
  ok(
    (await errs(base({ tipoFabricacao: 'DUAS_BANDAS', bandas: [{ numero: 1, maquinaId: fx('RISC-01') }] }))).some(
      (e) => e.campo === 'bandas'
    ),
    'banda em máquina que não é Flexoslotter: recusado'
  );
  ok(
    (await errs(base({ tipoFabricacao: 'PADRAO', bandas: [{ numero: 1, qtdChapas: 5 }] }))).some(
      (e) => e.campo === 'bandas'
    ),
    'bandas em pedido que não é de duas bandas: recusado'
  );
  ok(
    (await errs(base({ tipoFabricacao: 'DUAS_BANDAS', bandas: [{ numero: 1, qtdChapas: 0 }] }))).some(
      (e) => e.campo === 'bandas'
    ),
    'banda com quantidade zero: recusado'
  );
  ok(
    (await errs(base({ tipoFabricacao: 'DUAS_BANDAS', bandas: [{ numero: 1, status: 'Voando' }] }))).some(
      (e) => e.campo === 'bandas'
    ),
    'status de banda inválido: recusado'
  );
  const pb = await mk({
    ...dif,
    distribuirBandas: true,
    bandas: [
      { numero: 1, qtdChapas: 500, larguraMm: 1000, comprimentoMm: 800, maquinaId: fx('IMP-01'), status: 'Concluída' },
      { numero: 2, qtdChapas: 500, maquinaId: fx('IMP-02'), status: 'Aguardando' },
    ],
  });
  const pbl = await PR().get(pb.id);
  ok(
    pbl.bandas.length === 2 &&
      pbl.bandas[0].status === 'Concluída' &&
      pbl.bandas[1].status === 'Aguardando' &&
      pbl.distribuirBandas === true,
    'bandas com status individual persistem'
  );
  // ---- 8. lotes de preparação (corte/vinco em 1 ou mais riscadeiras)
  const L = (op, c, q) => ({ id: 'l' + Math.random(), operacao: op, maquinaId: c ? fx(c) : '', qtdChapas: q });
  ok(
    (await errs(base({ preparacaoOperacao: 'CORTE_VINCO', preparacaoLotes: [L('CORTE_VINCO', 'RISC-01', 1000)] })))
      .length === 0,
    'corte e vinco na mesma riscadeira: aceito (padrão)'
  );
  ok(
    (
      await errs(
        base({
          preparacaoOperacao: 'CORTE_VINCO',
          preparacaoLotes: [L('CORTE', 'RISC-01', 1000), L('VINCO', 'RISC-01', 1000)],
        })
      )
    ).length === 0,
    'corte e vinco em 2 lotes, mesma riscadeira: aceito'
  );
  const dv = [L('CORTE', 'RISC-01', 1000), L('VINCO', 'RISC-02', 1000)];
  ok(
    (await errs(base({ preparacaoOperacao: 'CORTE_VINCO', preparacaoLotes: dv }))).some(
      (e) => e.campo === 'preparacaoLotes'
    ),
    'corte numa riscadeira e vinco em outra sem "dividir": recusado'
  );
  ok(
    (await errs(base({ preparacaoOperacao: 'CORTE_VINCO', dividirPreparacao: true, preparacaoLotes: dv }))).length ===
      0,
    'corte numa riscadeira e vinco em outra com "dividir": aceito'
  );
  ok(
    (
      await errs(
        base({
          preparacaoOperacao: 'CORTE',
          dividirPreparacao: true,
          preparacaoLotes: [L('CORTE', 'RISC-01', 600), L('CORTE', 'RISC-02', 400)],
        })
      )
    ).length === 0,
    'lotes de chapas distribuídos entre duas riscadeiras com quantidades: aceito'
  );
  ok(
    (await errs(base({ preparacaoOperacao: 'CORTE', preparacaoLotes: [L('VINCO', 'RISC-01', 10)] }))).some(
      (e) => e.campo === 'preparacaoLotes'
    ),
    'lote de vinco em pedido só de corte: recusado'
  );
  ok(
    (await errs(base({ preparacaoOperacao: 'SEM', preparacaoLotes: [L('CORTE', 'RISC-01', 10)] }))).some(
      (e) => e.campo === 'preparacaoLotes'
    ) && (await errs(base({ preparacaoLotes: [L('CORTE', '', 10)] }))).some((e) => e.campo === 'preparacaoLotes'),
    'lotes sem preparação definida: recusado'
  );
  ok(
    (await errs(base({ preparacaoOperacao: 'CORTE', preparacaoLotes: [L('CORTE', 'RISC-01', -3)] }))).some(
      (e) => e.campo === 'preparacaoLotes'
    ),
    'quantidade negativa no lote: recusada'
  );
  ok(
    (
      await errs(
        base({ preparacaoOperacao: 'CORTE', preparacaoLotes: [{ operacao: 'CORTE', maquinaId: 'maq_inexistente' }] })
      )
    ).some((e) => e.campo === 'preparacaoLotes'),
    'máquina inexistente no lote: recusada'
  );
  ok(
    (await errs(base({ preparacaoOperacao: 'COISA' }))).some((e) => e.campo === 'preparacaoOperacao'),
    'preparação inválida: recusada'
  );
  const pl = await mk({ preparacaoOperacao: 'CORTE_VINCO', dividirPreparacao: true, preparacaoLotes: dv });
  ok((await PR().get(pl.id)).preparacaoLotes.length === 2, 'lotes de preparação persistem');
  // ---- 9. rotas (etapas com operação, sem fluxo fixo)
  const rota1 = await mk({
    etapas: [
      { id: 'a', ordem: 1, nome: 'Preparação', operacao: 'CORTE_VINCO', maquinaId: fx('RISC-01') },
      { id: 'b', ordem: 2, nome: 'Impressão', operacao: 'IMPRESSAO', maquinaId: fx('IMP-01') },
    ],
  });
  const rota2 = await mk({
    etapas: [
      { id: 'c', ordem: 1, nome: 'Impressão', operacao: 'IMPRESSAO', maquinaId: fx('IMP-02') },
      { id: 'd', ordem: 2, nome: 'Colagem', operacao: 'COLAGEM_DOBRAGEM', maquinaId: fx('COL-01') },
      { id: 'e', ordem: 3, nome: 'Arqueamento', operacao: 'ARQUEAMENTO', maquinaId: '' },
    ],
  });
  ok(
    (await PR().get(rota1.id)).etapas[0].operacao === 'CORTE_VINCO' && (await PR().get(rota2.id)).etapas.length === 3,
    'rotas diferentes por pedido (com e sem preparação) persistem'
  );
  ok(
    (await errs(base({ etapas: [{ nome: 'x', operacao: 'VOAR' }] }))).some((e) => e.campo === 'etapas'),
    'operação inválida na etapa: recusada'
  );
  ok(
    (await errs(base({ etapas: [{ nome: 'Só nome' }] }))).length === 0,
    'etapa sem operação continua válida (compatível com o Bloco 1)'
  );
  // ---- 10. migração a partir de dados do Bloco 1
  Object.keys(store).forEach((k) => delete store[k]);
  await P.seed.load();
  await P.seed.migrate();
  const mOld = (await MR().list())
    .filter((m) => m.codigo !== 'ARQ-01')
    .map((m) => {
      const c = { ...m };
      delete c.operacoes;
      ['larguraTotalMm', 'larguraUtilMm', 'puxadaMinMm', 'puxadaMaxMm'].forEach((k) => delete c[k]);
      c.tipo = { Flexoslotter: 'Impressora', Riscadeira: 'Riscador' }[c.tipo] || c.tipo;
      return c;
    });
  const pOld = (await PR().list()).map((o) => {
    const c = { ...o };
    ['prazoOriginal', 'tipoFabricacao', 'qtdChapasTotal', 'chapasPorCaixa', 'bandas', 'preparacaoLotes'].forEach(
      (k) => delete c[k]
    );
    c.etapas = c.etapas.map((e) => {
      const q = { ...e };
      delete q.operacao;
      return q;
    });
    return c;
  });
  await P.storage.save('maquinas', mOld);
  await P.storage.save('pedidos', pOld);
  const histCM = async () => JSON.stringify((await P.history.list()).filter((h) => h.rotulo === 'COL-MANUAL-01')),
    hCM0 = await histCM(),
    hBefore = (await P.history.list()).length,
    antesM = JSON.stringify(mOld.map((m) => [m.id, m.codigo, m.nome, m.tipo, m.status, m.reserva])),
    antesP = JSON.stringify(pOld.map((o) => [o.id, o.numero, o.cliente, o.qtdSolicitada, o.prazoEntrega, o.status]));
  const r1 = await P.migrations.run();
  const mNew = await MR().list(),
    pNew = await PR().list();
  ok(
    r1.maquinas === 9 && r1.pedidos === 12 && r1.arqueadora === 1 && mNew.length === 10 && pNew.length === 12,
    'migração: 9 máquinas e 12 pedidos recebem campos novos; só a arqueadora é criada; nada apagado'
  );
  ok(
    JSON.stringify(
      mNew.filter((m) => m.codigo !== 'ARQ-01').map((m) => [m.id, m.codigo, m.nome, m.tipo, m.status, m.reserva])
    ) === antesM &&
      JSON.stringify(pNew.map((o) => [o.id, o.numero, o.cliente, o.qtdSolicitada, o.prazoEntrega, o.status])) ===
        antesP,
    'migração: dados existentes (códigos, nomes, tipos, status, reserva, quantidades, prazos) preservados'
  );
  ok(
    mNew.find((m) => m.codigo === 'IMP-01').tipo === 'Impressora' &&
      P.rules.classeMaquina(mNew.find((m) => m.codigo === 'IMP-01')) === 'flexo',
    'migração não renomeia o tipo antigo; "Impressora" segue funcionando como Flexoslotter'
  );
  ok(
    mNew.find((m) => m.codigo === 'IMP-01').larguraUtilMm === null &&
      mNew.find((m) => m.codigo === 'IMP-01').operacoes.join() === 'IMPRESSAO' &&
      mNew.find((m) => m.codigo === 'RISC-01').operacoes.includes('CORTE'),
    'migração: parâmetros de impressora vazios; operações habituais do tipo sugeridas'
  );
  ok(
    pNew.every((o) => o.prazoOriginal === o.prazoEntrega) && pNew.every((o) => o.qtdChapasTotal === null),
    'migração: prazo original = vigente; total de chapas = não informado'
  );
  ok(
    (await P.history.list()).length === hBefore + 2 &&
      (await P.history.list()).some((h) => h.rotulo === 'Migração Bloco 2 — Etapa A') &&
      (await P.history.list()).some((h) => h.rotulo === 'ARQ-01' && h.acao === 'criado'),
    'migração registrada no histórico (resumo + criação da arqueadora)'
  );
  const r2 = await P.migrations.run();
  ok(
    r2.maquinas === 0 &&
      r2.pedidos === 0 &&
      r2.arqueadora === 0 &&
      r2.riscadeiras === 0 &&
      (await P.history.list()).length === hBefore + 2,
    'migração idempotente: segunda execução não muda nada nem polui o histórico'
  );
  ok((await histCM()) === hCM0, 'histórico da COL-MANUAL-01 intacto após a migração');
  ok(
    mNew.find((m) => m.codigo === 'COL-MANUAL-01').reserva === true &&
      !R_.capacidadeNormal(mNew.find((m) => m.codigo === 'COL-MANUAL-01')),
    'reserva continua fora da capacidade normal após a migração'
  );
  const pmig = await PR().update(pNew[0].id, { prazoEntrega: '2027-01-15' });
  ok(pmig.prazoOriginal === pNew[0].prazoEntrega, 'após migrar, mudar o prazo preserva o original gravado na migração');
  // ---- 11. relação oficial (conferência): 9 principais + coladeira manual auxiliar
  await reset();
  const all0 = await MR().list(),
    c0 = P.relacao.comparar(all0);
  ok(
    c0.total === 9 && c0.principais === 9 && c0.conforme && c0.itens.every((i) => i.situacao === 'ok'),
    'conferência: as 9 principais conferem com a relação oficial'
  );
  ok(
    c0.auxiliares.length === 1 && c0.auxiliares[0].codigo === 'COL-MANUAL-01' && c0.fora.length === 0,
    'conferência: COL-MANUAL-01 é auxiliar de reserva (fora da contagem das 9) e não é tratada como sobra'
  );
  ok(
    all0.length === 10 && all0.filter((m) => !R_.isReserva(m)).length === 9,
    'cadastro tem 10 registros: 9 principais + 1 auxiliar'
  );
  ok(
    c0.ident.find((i) => i.rotulo.includes('CINTAPACK')).ok && c0.ident.filter((i) => !i.ok).length === 3,
    'conferência: CINTAPACK reconhecida; FLEXOMAQ, MaxCola e riscadeira principal ainda não identificadas (não inventa)'
  );
  const semArq = P.relacao.comparar(all0.filter((m) => m.codigo !== 'ARQ-01'));
  ok(
    !semArq.conforme &&
      semArq.itens.find((i) => i.classe === 'arqueadora').situacao === 'falta' &&
      semArq.principais === 8,
    'conferência detecta arqueadora faltando (8 principais)'
  );
  const extra = P.relacao.comparar([
    ...all0,
    { id: 'x', codigo: 'X-1', nome: 'Outra', tipo: 'Outro', status: 'ATIVA', reserva: false },
  ]);
  ok(
    !extra.conforme && extra.fora.length === 1 && extra.fora[0].codigo === 'X-1',
    'principal fora da relação é sinalizada'
  );
  const extra2 = P.relacao.comparar([
    ...all0,
    { id: 'y', codigo: 'RISC-09', nome: 'Riscadeira 9', tipo: 'Riscadeira', status: 'ATIVA', reserva: false },
  ]);
  ok(
    extra2.itens.find((i) => i.classe === 'riscadeira').situacao === 'sobra',
    'riscadeira a mais é sinalizada como sobra'
  );
  const nA = (await MR().list()).length,
    snap = JSON.stringify(await MR().list());
  P.relacao.comparar(await MR().list());
  ok(
    (await MR().list()).length === nA && JSON.stringify(await MR().list()) === snap,
    'conferência não grava nem altera nada'
  );
  const nova = P.relacao.novaMaquina(
    'arqueadora',
    all0.filter((m) => m.codigo !== 'ARQ-01')
  );
  ok(
    nova.codigo === 'ARQ-01' &&
      nova.tipo === 'Arqueadora' &&
      nova.marca === 'CINTAPACK' &&
      nova.modelo === '' &&
      nova.operacoes.join() === 'ARQUEAMENTO' &&
      nova.reserva === false &&
      nova.capacidadeHora === undefined,
    'novaMaquina(arqueadora): só tipo, marca e operação; sem modelo nem capacidade'
  );
  ok(
    P.relacao.novaMaquina('arqueadora', all0).codigo === 'ARQ-02' &&
      P.relacao.novaMaquina('flexo', all0).codigo === 'IMP-04',
    'códigos novos não colidem com os existentes'
  );
  await MR().update(by('IMP-03').id, { marca: 'FLEXOMAQ', modelo: 'XY' });
  ok(
    P.relacao.comparar(await MR().list()).ident.find((i) => i.rotulo.includes('FLEXOMAQ')).codigo === 'IMP-03',
    'FLEXOMAQ reconhecida quando marca/modelo são informados'
  );
  ok(
    !!(await thr(() => MR().create({ ...nova, codigo: 'ARQ-77', status: 'RESERVA_ATIVADA' }))),
    'regras da reserva do Bloco 1 continuam valendo para máquinas novas'
  );
  // ---- 12. seed: as 9 principais + auxiliar
  await reset();
  const mS = await MR().list(),
    bS = (c) => mS.find((m) => m.codigo === c),
    ps = await PR().list();
  const PRINC = {
    'COL-01': ['Coladeira/Dobradeira', 'COLAGEM_DOBRAGEM'],
    'IMP-01': ['Flexoslotter', 'IMPRESSAO'],
    'IMP-02': ['Flexoslotter', 'IMPRESSAO'],
    'IMP-03': ['Flexoslotter', 'IMPRESSAO'],
    'CV-01': ['Corte e Vinco Plana', 'CORTE_VINCO'],
    'RISC-01': ['Riscadeira', 'CORTE,VINCO,REDIMENSIONAMENTO'],
    'RISC-02': ['Riscadeira', 'CORTE,VINCO,REDIMENSIONAMENTO'],
    'RISC-03': ['Riscadeira', 'CORTE,VINCO,REDIMENSIONAMENTO'],
    'ARQ-01': ['Arqueadora', 'ARQUEAMENTO'],
  };
  ok(
    Object.keys(PRINC).every(
      (c) =>
        bS(c) &&
        bS(c).tipo === PRINC[c][0] &&
        bS(c).operacoes.join() === PRINC[c][1] &&
        bS(c).status === 'ATIVA' &&
        !R_.isReserva(bS(c))
    ) && mS.filter((m) => !R_.isReserva(m)).length === 9,
    'as 9 principais: tipo e operações exatamente como definido pela fábrica; todas ativas e fora da reserva'
  );
  ok(
    !bS('CV-01').operacoes.includes('REDIMENSIONAMENTO') && !bS('CV-01').operacoes.includes('CORTE'),
    'Corte e Vinco Plana: só "corte e vinco"; sem presumir redimensionamento'
  );
  const arq = bS('ARQ-01');
  ok(
    arq.marca === 'CINTAPACK' &&
      arq.modelo === '' &&
      arq.capacidadeHora == null &&
      arq.setupMedioMin == null &&
      arq.eficienciaPct == null &&
      arq.disponibilidadePct == null &&
      arq.unidadeCapacidade === '',
    'ARQ-01: só a marca CINTAPACK; modelo, capacidade e parâmetros não informados'
  );
  const cm = bS('COL-MANUAL-01');
  ok(
    cm &&
      cm.reserva === true &&
      cm.status === 'RESERVA_PARADA' &&
      !R_.capacidadeNormal(cm) &&
      !R_.disponivelParaProgramar(cm) &&
      cm.operacoes.join() === 'COLAGEM_DOBRAGEM',
    'COL-MANUAL-01: cadastrada como auxiliar de reserva, parada, fora da capacidade normal'
  );
  ok(mS.filter(R_.capacidadeNormal).length === 9, '9 máquinas na capacidade normal (a reserva não entra)');
  ok(
    ps.every((o) => o.prazoOriginal === o.prazoEntrega) &&
      ps.filter((o) => o.tipoFabricacao === 'DUAS_BANDAS').length === 1 &&
      ps.find((o) => o.numero === '1004').qtdChapasTotal === 24000 &&
      ps.find((o) => o.numero === '1001').qtdChapasTotal === 5000,
    'seed: prazo original preenchido; 1004 duas bandas = 24.000 chapas'
  );
  ok(
    ps.every((o) => o.larguraChapaMm === null && o.comprimentoChapaMm === null),
    'seed: nenhuma dimensão de chapa inventada'
  );
  ok(
    ps
      .find((o) => o.numero === '1002')
      .etapas.map((e) => e.operacao)
      .join() === 'IMPRESSAO,CORTE_VINCO',
    'seed: etapas com operação'
  );
  // ---- 13. ajustes finais: migração da arqueadora, riscadeiras e preservação de pedidos
  await reset();
  const fresh = await MR().list(),
    cmRec0 = JSON.stringify(fresh.find((m) => m.codigo === 'COL-MANUAL-01')),
    hC0 = await (async () => JSON.stringify((await P.history.list()).filter((h) => h.rotulo === 'COL-MANUAL-01')))();
  await P.migrations.run();
  await P.migrations.run();
  ok(
    JSON.stringify((await MR().list()).find((m) => m.codigo === 'COL-MANUAL-01')) === cmRec0 &&
      JSON.stringify((await P.history.list()).filter((h) => h.rotulo === 'COL-MANUAL-01')) === hC0,
    'COL-MANUAL-01: registro e histórico idênticos depois de migrar duas vezes'
  );
  ok((await MR().list()).length === 10, 'migrar sobre o cadastro atual não duplica a arqueadora (10 registros)');
  // arqueadora inativada pelo usuário não é recriada
  const raw = await P.storage.load('maquinas');
  raw.find((m) => m.codigo === 'ARQ-01').ativo = false;
  await P.storage.save('maquinas', raw);
  const rI = await P.migrations.run();
  ok(
    rI.arqueadora === 0 && (await P.storage.load('maquinas')).filter((m) => m.codigo.startsWith('ARQ')).length === 1,
    'arqueadora inativada pelo usuário não é recriada'
  );
  // riscadeiras: sugestão antiga é ajustada; edição do usuário é respeitada
  await reset();
  const rs = await P.storage.load('maquinas');
  rs.find((m) => m.codigo === 'RISC-01').operacoes = ['CORTE', 'VINCO', 'CORTE_VINCO', 'REDIMENSIONAMENTO'];
  rs.find((m) => m.codigo === 'RISC-02').operacoes = ['CORTE', 'RISCAGEM'];
  await P.storage.save('maquinas', rs);
  const rA = await P.migrations.run(),
    ms = await MR().list();
  ok(
    rA.riscadeiras === 1 && ms.find((m) => m.codigo === 'RISC-01').operacoes.join() === 'CORTE,VINCO,REDIMENSIONAMENTO',
    'riscadeira com a sugestão antiga passa para corte, vinco e redimensionamento'
  );
  ok(
    ms.find((m) => m.codigo === 'RISC-02').operacoes.join() === 'CORTE,RISCAGEM',
    'riscadeira com operações editadas pelo usuário não é tocada'
  );
  ok(
    (await P.history.list()).some(
      (h) => h.rotulo === 'RISC-01' && /riscadeiras conforme a fábrica/.test(h.motivo || '')
    ),
    'ajuste das riscadeiras registrado no histórico'
  );
  // Flexoslotter: outras operações configuráveis
  const fl = await MR().update(ms.find((m) => m.codigo === 'IMP-01').id, { operacoes: ['IMPRESSAO', 'CORTE'] });
  ok(
    P.schema.validateMachine(fl, { machines: ms }).length === 0 &&
      (await MR().get(fl.id)).operacoes.join() === 'IMPRESSAO,CORTE',
    'Flexoslotter: impressão padrão e outras operações configuráveis (persistem)'
  );
  // pedidos: prazo, dimensões e rotas de preparação preservados
  const ped = await PR().create(
    base({
      numero: 'FIN-1',
      prazoEntrega: '2026-12-10',
      larguraChapaMm: 1200,
      comprimentoChapaMm: 900,
      larguraFinalMm: 1000,
      comprimentoFinalMm: 800,
      preparacaoOperacao: 'CORTE_VINCO',
      dividirPreparacao: true,
      preparacaoLotes: [
        { id: 'l1', operacao: 'CORTE', maquinaId: ms.find((m) => m.codigo === 'RISC-01').id, qtdChapas: 500 },
        { id: 'l2', operacao: 'VINCO', maquinaId: ms.find((m) => m.codigo === 'RISC-02').id, qtdChapas: 500 },
      ],
      etapas: [
        {
          id: 'e1',
          ordem: 1,
          nome: 'Preparação',
          operacao: 'CORTE_VINCO',
          maquinaId: ms.find((m) => m.codigo === 'RISC-01').id,
        },
        {
          id: 'e2',
          ordem: 2,
          nome: 'Impressão',
          operacao: 'IMPRESSAO',
          maquinaId: ms.find((m) => m.codigo === 'IMP-01').id,
        },
      ],
    })
  );
  const pSnap = JSON.stringify(await PR().get(ped.id));
  await P.migrations.run();
  await P.migrations.run();
  ok(
    JSON.stringify(await PR().get(ped.id)) === pSnap,
    'migrações não alteram pedido com dimensões, lotes e rota já cadastrados'
  );
  const pAlt = await PR().update(ped.id, { prazoEntrega: '2026-12-28', observacoes: 'ajuste' }, { motivo: 'cliente' });
  ok(
    pAlt.prazoEntrega === '2026-12-28' && pAlt.prazoOriginal === '2026-12-10',
    'prazo atual editável; original preservado'
  );
  ok(
    pAlt.larguraChapaMm === 1200 &&
      pAlt.comprimentoChapaMm === 900 &&
      pAlt.larguraFinalMm === 1000 &&
      pAlt.preparacaoLotes.length === 2 &&
      pAlt.dividirPreparacao === true &&
      pAlt.etapas[0].operacao === 'CORTE_VINCO',
    'editar outros campos preserva dimensões originais, lotes e rota de preparação'
  );
  ok(!!(await thr(() => PR().update(ped.id, { prazoOriginal: '2027-01-01' }))), 'prazo original continua protegido');
  console.log(`\n${n - fail}/${n} verificações aprovadas${fail ? ' — ' + fail + ' FALHA(S)' : ''}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('ERRO NO TESTE:', e);
  process.exit(2);
});
