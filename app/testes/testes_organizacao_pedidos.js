/* Testes da separação de cancelados e remoção segura dos pedidos da demonstração. */
const vm = require('vm'),
  fs = require('fs'),
  path = require('path');
const root = path.join(__dirname, '..'),
  stored = {};
const sb = {
  console,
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
  localStorage: {
    getItem: (k) => stored[k] ?? null,
    setItem: (k, v) => {
      stored[k] = String(v);
    },
    removeItem: (k) => {
      delete stored[k];
    },
  },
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
]) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sb, { filename: f });
}
// O módulo da lista define a função de ordenação sem renderizar a tela.
sb.PCP.ui = {};
vm.runInContext(fs.readFileSync(path.join(root, 'js/modules/orders.js'), 'utf8'), sb, { filename: 'orders.js' });
const P = sb.PCP;
let n = 0,
  fail = 0;
const check = (v, msg) => {
  n++;
  if (!v) {
    fail++;
    console.log('FALHA:', msg);
  } else console.log('ok:', msg);
};
(async () => {
  await P.seed.ensure();
  check((await P.repo('pedidos').list()).length === 0, 'primeiro acesso não cria pedidos TESTE');
  check((await P.repo('maquinas').list()).length === 10, 'cadastro-base das 9 máquinas e auxiliar mantido');
  await P.seed.ensure();
  check((await P.repo('pedidos').list()).length === 0, 'reiniciar sistema vazio não reintroduz dados de teste');
  await P.seed.load();
  await P.seed.migrate();
  check((await P.seed.pedidosDemonstracao()).length === 12, 'todos os 12 pedidos de demonstração identificados');
  const repo = P.repo('pedidos');
  const real1 = await repo.create({
    numero: '1001',
    numeroOF: 'OF-REAL-1',
    cliente: 'Cliente real',
    produto: 'Caixa real',
    descricao: 'Produção normal',
    qtdSolicitada: 100,
    prazoEntrega: '2026-10-05',
    prioridade: 'P3',
    status: 'Cancelado',
  });
  const real2 = await repo.create({
    numero: '1400',
    numeroOF: 'OF-REAL-2',
    cliente: 'Outro cliente',
    produto: 'Caixa 2',
    qtdSolicitada: 20,
    prazoEntrega: '2026-11-22',
    prioridade: 'P3',
    status: 'Aguardando programação',
  });
  check((await P.seed.pedidosDemonstracao()).length === 12, 'pedido comercial real 1001 não entra na limpeza');
  const forgery = await repo.create({
    id: 'ped_t1001_fake',
    numero: '1001',
    cliente: 'Cliente Teste A',
    produto: 'Caixa TESTE 1',
    descricao: 'TESTE — dado fictício',
    qtdSolicitada: 1,
    prioridade: 'P3',
    status: 'Cancelado',
  });
  check(!P.seed.ehPedidoDemonstracao(forgery), 'registro forjado com ID diferente não entra na limpeza');
  const list = [
    { id: 'x', status: 'Cancelado', prazoEntrega: '2026-10-03', prioridade: 'P2', numero: '3' },
    { id: 'a', status: 'Aguardando programação', prazoEntrega: '2026-10-08', prioridade: 'P3', numero: '2' },
    { id: 'y', status: 'Cancelado', prazoEntrega: '2026-10-01', prioridade: 'P1', numero: '1' },
    { id: 'b', status: 'Em produção', prazoEntrega: '2026-10-02', prioridade: 'P2', numero: '4' },
    { id: 'z', status: 'Cancelado', prazoEntrega: '', prioridade: 'P3', numero: '9' },
  ].sort(P.compararPedidos);
  check(
    list.map((x) => x.id).join() === 'b,a,y,x,z',
    'não cancelados primeiro; cancelados no fim em ordem de prazo; sem data por último'
  );
  const demoIds = (await P.seed.pedidosDemonstracao()).map((x) => x.id);
  check((await P.seed.removerPedidosDemonstracao(['id_aleatorio'])) === 0, 'IDs alheios não removem pedidos');
  check(
    (await P.seed.removerPedidosDemonstracao(demoIds.slice(0, 3))) === 3,
    'remoção seletiva apaga somente os 3 testes escolhidos'
  );
  check((await P.seed.pedidosDemonstracao()).length === 9, 'restaram 9 testes após remoção parcial');
  check((await P.seed.removerPedidosDemonstracao(demoIds)) === 9, 'remoção completa apaga os demais testes');
  check((await P.seed.pedidosDemonstracao()).length === 0, 'não restou nenhum pedido de demonstração');
  const after = await repo.list();
  check(
    after.some((x) => x.id === real1.id) &&
      after.some((x) => x.id === real2.id) &&
      after.some((x) => x.id === forgery.id),
    'pedidos reais e IDs fora da lista segura preservados'
  );
  check((await P.repo('maquinas').list()).length === 10, 'nenhuma máquina alterada na limpeza');
  await P.seed.ensure();
  check((await P.seed.pedidosDemonstracao()).length === 0, 'reabertura não recria pedidos de demonstração');
  check((await P.seed.removerPedidosDemonstracao(demoIds)) === 0, 'limpeza repetida é idempotente');
  check(
    (await P.history.list()).some((h) => h.acao === 'remoção de pedidos fictícios'),
    'limpeza registrada no histórico'
  );
  console.log(`\n${n - fail}/${n} verificações aprovadas`);
  if (fail) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
