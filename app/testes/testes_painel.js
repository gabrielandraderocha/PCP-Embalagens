/* Testes do painel gerencial e seus dados locais. Rodar com node testes/testes_painel.js */
const vm = require('vm'),
  fs = require('fs'),
  path = require('path');
const root = path.join(__dirname, '..');
const data = {};
const sandbox = {
  console,
  localStorage: {
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => (data[k] = String(v)),
    removeItem: (k) => delete data[k],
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
sandbox.window = sandbox;
vm.createContext(sandbox);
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
  'js/services/painel.js',
])
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox, { filename: f });
const P = sandbox.PCP;
let n = 0,
  fail = 0;
const assert = (bool, msg) => {
  n++;
  if (!bool) {
    fail++;
    console.error('FALHA', msg);
  } else console.log('OK', msg);
};
(async () => {
  await P.seed.ensure();
  let machines = await P.repo('maquinas').list(),
    imp = machines.find((m) => m.codigo === 'IMP-01'),
    reserve = machines.find((m) => m.codigo === 'COL-MANUAL-01');
  const order = await P.repo('pedidos').create({
    numero: '2026',
    numeroOF: 'OF-1',
    cliente: 'Indústria A',
    produto: 'Caixa de teste funcional',
    qtdSolicitada: 100,
    prioridade: 'P3',
    status: 'Programado',
    prazoEntrega: '2026-10-18',
  });
  const blocked = await P.repo('pedidos').create({
    numero: '2027',
    numeroOF: 'OF-2',
    cliente: 'Indústria B',
    produto: 'Produto aguardando',
    qtdSolicitada: 30,
    prioridade: 'P3',
    status: 'Aguardando programação',
    situacaoPagamento: 'AGUARDANDO_PAGAMENTO',
  });
  const open = { maquinaId: imp.id, pedidoId: order.id, status: 'PRODUZINDO', etapaNome: 'Impressão', motivo: '' };
  assert(!P.painel.validarApontamento(open, machines, [order, blocked]).length, 'Produção válida permitida');
  assert(
    P.painel
      .validarApontamento({ ...open, pedidoId: blocked.id }, machines, [order, blocked])
      .some((e) => /pagamento/.test(e)),
    'OF aguardando pagamento bloqueada'
  );
  assert(
    P.painel
      .validarApontamento({ ...open, maquinaId: reserve.id }, machines, [order, blocked])
      .some((e) => /reserva/.test(e)),
    'Reserva não ativada não apontada como produzindo'
  );
  assert(
    P.painel
      .validarApontamento({ ...open, status: 'PAUSADO', motivo: '' }, machines, [order, blocked])
      .some((e) => /motivo/.test(e)),
    'Pausa exige motivo'
  );
  assert(
    P.painel.validarApontamento({ ...open, status: 'MANUTENCAO', pedidoId: '', motivo: 'Troca de peça' }, machines, [
      order,
      blocked,
    ]).length === 0,
    'Manutenção sem OF é válida'
  );
  assert(
    P.painel
      .validarApontamento({ ...open, status: 'PRODUZINDO', etapaNome: '' }, machines, [order, blocked])
      .some((e) => /operação/.test(e)),
    'Produção exige operação'
  );
  const programa = await P.repo('programacao').create({
    pedidoId: order.id,
    maquinaId: imp.id,
    etapaNome: 'Impressão',
    data: '2026-10-15',
    inicioPlanejado: '2026-10-15T08:00:00',
    sequencia: 1,
    origem: 'MANUAL',
  });
  assert(
    P.painel.agendaDoDia('2026-10-15', [order, blocked], [programa]).length === 1,
    'Agenda recupera operações na data'
  );
  assert(P.painel.agendaDoDia('2026-10-16', [order, blocked], [programa]).length === 0, 'Agenda não mistura datas');
  assert(
    P.painel.agendaDoDia('2026-10-15', [{ ...order, dataProgramada: '2026-10-15' }, blocked], [programa]).length === 1,
    'Agenda não duplica programação ao ler pedido com data'
  );
  const apont = await P.repo('painelMaquinas').create({
    ...open,
    inicioEm: '2026-10-15T11:00:00Z',
    informadoPor: 'PCP',
  });
  let r = P.painel.resumo(
    machines,
    [apont],
    [order, blocked],
    P.painel.agendaDoDia('2026-10-15', [order], [programa]),
    Date.parse(apont.atualizadoEm) + 4 * 60 * 1000
  );
  assert(
    r.produzindo === 1 && r.programadas === 1 && r.total === 10,
    'Resumo agrega estados registrados e programação'
  );
  assert(r.cards.find((c) => c.maquina.id === imp.id).antiga === false, 'Registro recente sinalizado como atual');
  r = P.painel.resumo(machines, [apont], [order, blocked], [], Date.parse(apont.atualizadoEm) + 75 * 60 * 1000);
  assert(r.cards.find((c) => c.maquina.id === imp.id).antiga, 'Apontamento com mais de 30 minutos recebe alerta');
  const old = await P.repo('programacao').update(programa.id, { ativo: false }, { motivo: 'Retirado da agenda' });
  assert(old.ativo === false, 'Exclusão lógica de programação funciona');
  assert((await P.repo('programacao').list()).length === 0, 'Programação removida não aparece na agenda');
  assert(
    (await P.repo('programacao').list({ inativos: true })).length === 1,
    'Programação removida permanece no histórico de dados'
  );
  assert(
    (await P.repo('historico').list()).some(
      (x) => x.acao === 'alterado' && x.campos && x.campos.some((c) => c.campo === 'ativo')
    ),
    'Retirada da agenda fica no histórico'
  );
  const state = await P.repo('painelMaquinas').update(apont.id, {
    status: 'MANUTENCAO',
    pedidoId: order.id,
    motivo: 'Troca de rolo',
  });
  assert(state.status === 'MANUTENCAO', 'Estado operacional atualiza sem modificar OF');
  assert(
    (await P.repo('pedidos').get(order.id)).status === 'Programado',
    'Apontamento não altera status de produção automaticamente'
  );
  assert(
    P.painel.ordLabel(order).includes('OF-1') && P.painel.ordLabel(order).includes('2026'),
    'Nome da OF e número comercial exibidos'
  );
  console.log(`\n${n - fail}/${n} testes do painel aprovados`);
  if (fail) process.exitCode = 1;
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
