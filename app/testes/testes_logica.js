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
let fail = 0;
const ok = (c, m) => {
  if (!c) {
    fail++;
    console.log('FALHA:', m);
  } else console.log('ok:', m);
};
(async () => {
  await P.seed.load();
  await P.seed.migrate();
  const mq = await P.repo('maquinas').list(),
    pd = await P.repo('pedidos').list();
  ok(mq.length === 10 && pd.length === 12, 'seed 10 máquinas (9 principais + 1 auxiliar de reserva) / 12 pedidos');
  ok(
    mq.filter(P.rules.capacidadeNormal).length === 9,
    '9 ativas na capacidade normal (as 9 principais; a reserva fica de fora)'
  );
  const cm = mq.find((m) => m.codigo === 'COL-MANUAL-01');
  ok(
    cm.status === 'RESERVA_PARADA' && !P.rules.capacidadeNormal(cm) && !P.rules.disponivelParaProgramar(cm),
    'coladeira manual: reserva, fora da capacidade'
  );
  ok(
    mq.every((m) => m.capacidadeHora == null && m.setupMedioMin == null && m.eficienciaPct == null),
    'nenhum dado técnico inventado'
  );
  const MR = P.repo('maquinas');
  const thr = async (fn) => {
    try {
      await fn();
      return null;
    } catch (e) {
      return e.message;
    }
  };
  // --- brecha da reserva ---
  ok(cm.reserva === true && mq.filter((m) => m.reserva).length === 1, 'só COL-MANUAL-01 é reserva');
  ok(!!(await thr(() => MR.update(cm.id, { status: 'RESERVA_ATIVADA' }))), 'edição comum NÃO ativa a reserva');
  ok(
    !!(await thr(() => MR.update(cm.id, { status: 'RESERVA_ATIVADA' }, { motivo: 'precisa' }))),
    'com motivo, mas sem a ação específica: bloqueado'
  );
  ok(
    !!(await thr(() => MR.update(cm.id, { status: 'RESERVA_ATIVADA' }, { acao: 'reserva ativada' }))),
    'ação sem motivo: bloqueado'
  );
  ok(
    !!(await thr(() => MR.update(cm.id, { status: 'RESERVA_ATIVADA' }, { acao: 'reserva ativada', motivo: '   ' }))),
    'ação com motivo em branco: bloqueado'
  );
  ok(!!(await thr(() => P.machineActions.ativarReserva(cm.id, ''))), 'ativarReserva sem motivo: bloqueado');
  ok(
    !!(await thr(() => MR.update(cm.id, { status: 'ATIVA' }, { motivo: 'x' }))),
    'edição não coloca a reserva em capacidade normal'
  );
  ok(
    !!(await thr(() => MR.update(cm.id, { reserva: false, status: 'ATIVA' }))),
    'não dá para tirar o marcador de reserva'
  );
  ok(!!(await thr(() => MR.update(cm.id, { reserva: false }))), 'reserva:false isolado também bloqueado');
  ok(
    !!(await thr(() => MR.create({ codigo: 'X-1', nome: 'x', status: 'RESERVA_ATIVADA' }))),
    'não cria máquina já como reserva ativada'
  );
  ok(
    !!(await thr(() => P.machineActions.ativarReserva(mid('imp01'), 'motivo valido'))),
    'ação só vale para reserva parada'
  );
  function mid(c) {
    return 'maq_' + c;
  }
  const vErr = P.schema.validateMachine({ ...cm, status: 'RESERVA_ATIVADA' }, { machines: mq, previous: cm });
  ok(
    vErr.some((e) => e.campo === 'status'),
    'validação do formulário também recusa'
  );
  ok(
    P.schema.validateMachine({ ...cm, obs: 'nota' }, { machines: mq, previous: cm }).length === 0,
    'editar outros campos da reserva continua permitido'
  );
  ok(
    mq.filter(P.rules.capacidadeNormal).length === 9 && !P.rules.capacidadeNormal({ ...cm, status: 'ATIVA' }),
    '9 normais; reserva nunca conta, mesmo se status vier ATIVA'
  );
  // ativação legítima
  await P.machineActions.ativarReserva(cm.id, 'Coladeira automática parada — emergência');
  const c2 = await MR.get(cm.id);
  ok(
    c2.status === 'RESERVA_ATIVADA' && P.rules.disponivelParaProgramar(c2) && !P.rules.capacidadeNormal(c2),
    'ativada: disponível para programar, mas fora da capacidade normal'
  );
  ok(
    (await MR.list()).filter(P.rules.capacidadeNormal).length === 9,
    'continuam 9 de capacidade normal com a reserva ativada'
  );
  let h = await P.history.list();
  ok(
    h.some(
      (x) =>
        x.acao === 'reserva ativada' &&
        /emergência/.test(x.motivo) &&
        x.campos[0].de === 'RESERVA_PARADA' &&
        x.campos[0].para === 'RESERVA_ATIVADA' &&
        x.usuario
    ),
    'histórico: ativação com motivo, de→para e usuário'
  );
  ok(
    !!(await thr(() => MR.update(cm.id, { status: 'RESERVA_PARADA' }, { motivo: 'x' }))),
    'reserva ativada não volta por edição comum'
  );
  ok(!!(await thr(() => P.machineActions.voltarReserva(cm.id, ''))), 'voltar sem motivo: bloqueado');
  await P.machineActions.voltarReserva(cm.id, 'Emergência encerrada');
  ok(
    (await MR.get(cm.id)).status === 'RESERVA_PARADA' &&
      (await P.history.list()).some((x) => x.acao === 'voltou para reserva' && x.motivo === 'Emergência encerrada'),
    'desativação registrada no histórico'
  );
  // migração de dados antigos sem marcador
  const old = await P.storage.load('maquinas');
  old.forEach((m) => delete m.reserva);
  await P.storage.save('maquinas', old);
  await P.seed.migrate();
  ok(
    (await MR.list())
      .filter((m) => m.reserva)
      .map((m) => m.codigo)
      .join() === 'COL-MANUAL-01',
    'migração: marcador derivado só da reserva'
  );
  // --- integridade ---
  const mq2 = await MR.list();
  ok(
    mq2.length === 10 &&
      [
        'COL-01',
        'IMP-01',
        'IMP-02',
        'IMP-03',
        'CV-01',
        'RISC-01',
        'RISC-02',
        'RISC-03',
        'ARQ-01',
        'COL-MANUAL-01',
      ].every((c) => mq2.some((m) => m.codigo === c)),
    '10 equipamentos corretos (9 principais + COL-MANUAL-01 auxiliar)'
  );
  const techKeys = [
    'marca',
    'modelo',
    'operadorResponsavel',
    'capacidadeHora',
    'unidadeCapacidade',
    'setupMedioMin',
    'eficienciaPct',
    'disponibilidadePct',
    'qtdOperadores',
    'turnos',
    'horarioInicio',
    'horarioFim',
    'almocoInicio',
    'almocoFim',
    'descansos',
    'manutencao',
  ];
  ok(
    mq2.every((m) =>
      techKeys.every(
        (k) => m[k] == null || m[k] === '' || (m.codigo === 'ARQ-01' && k === 'marca' && m.marca === 'CINTAPACK')
      )
    ),
    'nenhuma capacidade/dado técnico fictício (única exceção: marca CINTAPACK da arqueadora, informada pela fábrica)'
  );
  const pd2 = await P.repo('pedidos').list();
  const t12 = pd2.filter((o) => /^10(0[1-9]|1[0-2])$/.test(o.numero));
  ok(
    t12.length === 12 &&
      t12.every((o) => /TESTE/.test(o.descricao) && /^Cliente Teste/.test(o.cliente) && o.observacoes === 'TESTE'),
    '12 pedidos TESTE identificados'
  );
  ok(
    P.rules.alertaPrazo(pd.find((o) => o.numero === '1007')) === 'Prazo vencido' &&
      !P.rules.alertaPrazo(pd.find((o) => o.numero === '1001')),
    'alerta de prazo calculado'
  );
  // importação
  const H = P.excel.COLS.map((c) => c.h);
  const mk = (o) =>
    H.map((h, i) => {
      const k = P.excel.COLS[i].k;
      return o[k] ?? '';
    });
  const aoa = [
    H,
    mk({
      numero: '2001',
      cliente: 'Cliente Teste A',
      produto: 'X',
      qtdSolicitada: '5.000',
      prazoEntrega: '15/10/2026',
      prioridade: 'p2',
      etapas: 'Impressão:IMP-01; Corte:CV-01',
    }),
    mk({ numero: '2002', cliente: 'Cliente Teste B', produto: 'Y', qtdSolicitada: 1000, prazoEntrega: '31/02/2026' }),
    mk({ numero: '2003', cliente: '', produto: 'Z', qtdSolicitada: 'abc', prazoEntrega: 46300, etapas: 'Imp:XXX-9' }),
    mk({
      numero: '1001',
      cliente: 'Cliente Teste A',
      produto: 'Caixa TESTE 1',
      qtdSolicitada: 10,
      prazoEntrega: '10/10/2030',
    }),
    mk({ numero: '2001', cliente: 'Cliente Teste A', produto: 'X', qtdSolicitada: 10, prazoEntrega: '10/10/2026' }),
    mk({
      numero: '2006',
      cliente: 'Cliente Teste C',
      produto: 'W',
      qtdSolicitada: 10,
      prazoEntrega: '10/10/2026',
      status: 'Inexistente',
      urgente: 'talvez',
      prioridade: '7',
    }),
  ];
  const res = P.excel.parseOrders(aoa, { orders: pd, machines: mq, atualizar: false });
  const by = (n) => res.rows.find((r) => r.row === n);
  ok(
    !by(2).errors.length &&
      by(2).show.qtdSolicitada === 5000 &&
      by(2).show.prioridade === 'P2' &&
      by(2).show.etapas.length === 2 &&
      by(2).show.etapas[0].maquinaId === 'maq_imp01',
    'linha 2 válida (5.000→5000, p2→P2, etapas com máquina)'
  );
  ok(
    by(3).errors.some((e) => e.campo === 'DATA ENTREGA' && /inválida/.test(e.msg)),
    'linha 3: data 31/02 inválida'
  );
  ok(
    by(4).errors.length === 3,
    'linha 4: cliente vazio, qtd inválida, máquina inexistente: ' +
      by(4)
        .errors.map((e) => e.campo)
        .join(',')
  );
  ok(
    by(5).errors.some((e) => /já cadastrado/.test(e.msg)),
    'linha 5: pedido existente sem atualizar = erro'
  );
  ok(
    by(6).errors.some((e) => /repetido/.test(e.msg)),
    'linha 6: duplicado na planilha'
  );
  ok(
    by(7).errors.length === 3,
    'linha 7: status, urgente, prioridade inválidos: ' +
      by(7)
        .errors.map((e) => e.campo)
        .join(',')
  );
  const res2 = P.excel.parseOrders(aoa, { orders: pd, machines: mq, atualizar: true });
  ok(
    res2.rows.find((r) => r.row === 5).action === 'atualizar' && !res2.rows.find((r) => r.row === 5).errors.length,
    'atualizar=true: linha 5 vira atualização'
  );
  ok(
    P.excel.parseOrders([['Cliente', 'Produto']], { orders: [], machines: [] }).fatal.length >= 1,
    'colunas obrigatórias ausentes = erro fatal'
  );
  const n = await P.repo('pedidos').importMany(
    res2.rows.filter((r) => !r.errors.length).map((r) => ({ data: r.data, id: r.id })),
    { motivo: 'Importação Excel: t.xlsx' }
  );
  const after = await P.repo('pedidos').list();
  ok(n === 2 && after.length === 13, 'importou só as válidas (' + n + ' gravadas, total ' + after.length + ')');
  const u = after.find((o) => o.numero === '1001');
  ok(
    u.cliente === 'Cliente Teste A' && u.qtdSolicitada === 10 && u.etapas.length === 2 && u.versao === 2,
    'atualização mantém etapas (célula vazia não apaga) e sobe versão'
  );
  const o = await P.repo('pedidos').create({
    numero: '3000',
    cliente: 'c',
    produto: 'p',
    qtdSolicitada: 100,
    qtdProduzida: 40,
    prazoEntrega: '2026-12-01',
    prioridade: 'P3',
    status: 'Programado',
    etapas: [],
  });
  ok(o.qtdRestante === 60, 'qtdRestante calculada');
  ok(
    P.schema.validateOrder({ ...o, id: 'x' }, { orders: after, machines: mq }).some((e) => e.campo === 'numero') ===
      false,
    'validate ok'
  );
  ok(
    P.schema.validateOrder(
      { numero: '1001', cliente: 'a', produto: 'b', qtdSolicitada: 0, prazoEntrega: '', prioridade: 'P9', status: 'x' },
      { orders: after, machines: mq }
    ).length >= 3,
    'validação de pedido inválido (prazo pode ficar vazio com pendência)'
  );
  console.log(fail ? fail + ' FALHAS' : 'TUDO OK');
  process.exit(fail ? 1 : 0);
})();
