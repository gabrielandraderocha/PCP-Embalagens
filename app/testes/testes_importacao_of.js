/* Testes novos da importação OF: node testes/testes_importacao_of.js */
const vm = require('vm'),
  fs = require('fs'),
  path = require('path');
const dir = path.join(__dirname, '..');
const store = {};
const sb = {
  console,
  localStorage: {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => {
      store[k] = String(v);
    },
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
for (let f of [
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
  vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sb, { filename: f });
const P = sb.PCP;
let count = 0,
  bad = 0;
function test(x, msg) {
  count++;
  if (x) console.log('OK:', msg);
  else {
    bad++;
    console.log('FALHA:', msg);
  }
}
(async () => {
  await P.seed.load();
  await P.seed.migrate();
  const repo = P.repo('pedidos'),
    machines = await P.repo('maquinas').list();
  const head = ['DATA', 'Nº OF', 'NºPEDIDO', 'CLIENTE', 'PRODUTO', 'QUANTIDADE', 'DATA ENTREGA', 'LOCALIZAÇÃO'];
  const sheet = [
    ['', '', '', '', '', '', '', ''],
    head,
    [46244, '', 1100, 'CLIENTE ALFA', 'CX A', 300, 'CHAPA', 'CIDADE SEDE'],
    [46244, '', 1100, 'CLIENTE ALFA', 'CX B', 300, 'AGUARDANDO PAGAMENTO', 'CIDADE SEDE'],
    [46244, '', 1101, 'OUTRO', 'CX C', 400, 'PRONTO', 'CAPITAL'],
    [46244, '', 1102, 'OUTRO', 'CX D', 500, 46311, 'CAPITAL'],
  ];
  let r = P.excel.parseOrders(sheet, { orders: [], machines, atualizar: true });
  test(r.cabecalhoLinha === 2 && r.rows.length === 4, 'cabeçalhos identificados na linha 2');
  test(
    r.rows.every((x) => x.errors.length === 0) && r.rows.every((x) => x.show.numeroOF === ''),
    'linhas sem OF aceitas'
  );
  test(
    r.rows[0].show.status === 'Aguardando material' && r.rows[0].show.situacaoMaterial === 'AGUARDANDO_CHAPA',
    'CHAPA representa pendência de material'
  );
  test(
    r.rows[1].show.situacaoPagamento === 'AGUARDANDO_PAGAMENTO' && r.rows[1].show.status === 'Parado',
    'AGUARDANDO PAGAMENTO bloqueia a produção'
  );
  test(
    r.rows[2].show.status === 'Concluído' && r.rows[2].show.situacaoEntrega === 'AGUARDANDO_RETIRADA',
    'PRONTO indica aguardando retirada'
  );
  test(
    r.rows[3].show.prazoEntrega === '2026-10-16' || /^2026-/.test(r.rows[3].show.prazoEntrega),
    'prazo real convertido de serial do Excel'
  );
  await repo.importMany(r.rows.map((x) => ({ data: x.data })));
  let gravados = (await repo.list()).filter((x) => ['1100', '1101', '1102'].includes(x.numero));
  test(
    gravados.length === 4 && gravados.filter((x) => x.numero === '1100').length === 2,
    'um pedido comercial reúne duas fabricações distintas'
  );
  let rep = P.excel.parseOrders(sheet, { orders: await repo.list(), machines, atualizar: true });
  test(
    rep.rows.every((x) => x.action === 'atualizar' && !x.errors.length),
    'segunda importação identifica os mesmos registros provisórios'
  );
  let comOF = sheet.map((x) => x.slice());
  comOF[2][1] = 'OF-101';
  comOF[3][1] = 'OF-102';
  let up = P.excel.parseOrders(comOF, { orders: await repo.list(), machines, atualizar: true });
  test(
    up.rows[0].action === 'atualizar' && up.rows[0].data.numeroOF === 'OF-101' && up.rows[0].id === rep.rows[0].id,
    'OF posterior vinculada ao mesmo cadastro provisório'
  );
  await repo.importMany(up.rows.filter((x) => !x.errors.length).map((x) => ({ data: x.data, id: x.id })));
  const withOF = (await repo.list()).find((x) => x.numeroOF === 'OF-101');
  test(withOF.id === rep.rows[0].id && withOF.numero === '1100', 'pedido original preservado após atribuir OF');
  const withoutOF = P.excel.parseOrders(sheet, { orders: await repo.list(), machines, atualizar: true });
  test(
    withoutOF.rows[0].id === withOF.id && withoutOF.rows[0].data.numeroOF === undefined,
    'planilha sem OF não apaga OF existente'
  );
  const protectedRecord = await repo.update(withOF.id, {
    situacaoMaterial: 'DISPONIVEL',
    situacaoPagamento: 'CONFIRMADO',
    status: 'Em produção',
    qtdProduzida: 250,
  });
  let tryToUndo = P.excel.parseOrders(sheet, { orders: await repo.list(), machines, atualizar: true }).rows[0];
  test(
    tryToUndo.data.status === undefined && tryToUndo.data.situacaoMaterial === undefined,
    'planilha desatualizada não reverte liberação/progresso manual'
  );
  test(!('qtdProduzida' in tryToUndo.data), 'importação não apaga quantidade produzida manual');
  const repete = [
    head,
    [46244, '', 1100, 'CLIENTE ALFA', 'MESMO', 300, 46311, 'CAPITAL'],
    [46244, '', 1100, 'CLIENTE ALFA', 'MESMO', 300, 46311, 'CAPITAL'],
  ];
  const duplo = P.excel.parseOrders(repete, { orders: [], machines, atualizar: true });
  test(
    duplo.rows.some((x) => x.errors.some((e) => e.campo === 'Nº OF')),
    'duplicidade ambígua sem OF exige conferência'
  );
  const doisOF = [
    head,
    [46244, 'OF-ONE', 1100, 'CLIENTE ALFA', 'MESMO', 300, 46311, 'CAPITAL'],
    [46244, 'OF-TWO', 1100, 'CLIENTE ALFA', 'MESMO', 300, 46311, 'CAPITAL'],
  ];
  test(
    P.excel.parseOrders(doisOF, { orders: [], machines, atualizar: true }).rows.every((x) => !x.errors.length),
    'duas OFs diferentes com mesmo produto/pedido são permitidas'
  );
  const dataInval = [head, [46244, '', 1109, 'X', 'Y', 30, '31/02/2026', 'CAPITAL']];
  test(
    P.excel
      .parseOrders(dataInval, { orders: [], machines, atualizar: true })
      .rows[0].errors.some((e) => e.campo === 'DATA ENTREGA'),
    'datas impossíveis causam erro de validação'
  );
  const pend = [head, [46244, '', 1109, 'X', 'Y', 30, 'AGUARDANDO', 'CAPITAL']];
  const v = P.excel.parseOrders(pend, { orders: [], machines, atualizar: true });
  test(
    !v.rows[0].errors.length &&
      v.rows[0].show.situacaoInformada === 'AGUARDANDO' &&
      v.rows[0].warnings.some((e) => e.includes('classificação pendente')),
    'texto operacional desconhecido é preservado sem inventar status'
  );
  test(
    P.excel.ordersAoa(await repo.list(), machines)[0].includes('Nº OF') &&
      P.excel.ordersAoa(await repo.list(), machines)[0].includes('LOCALIZAÇÃO'),
    'exportação inclui OF e localidade'
  );
  console.log(`\n${count - bad}/${count} testes aprovados`);
  if (bad) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
