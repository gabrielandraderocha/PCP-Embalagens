// Sincronização do estoque de chapas com o MDMBox. Executar: node testes/testes_mdmbox_chapas.js
const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const banco = {};
const ctx = { window: {}, console, CustomEvent: function () {}, setTimeout, clearTimeout };
vm.createContext(ctx);
ctx.window.dispatchEvent = () => {};
for (const f of [
  'core/util.js',
  'core/schema.js',
  'core/rules.js',
  'services/history.js',
  'services/repository.js',
  'data/chapas-mdmbox.js',
  'services/mdmbox-chapas.js',
])
  vm.runInContext(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), ctx);
const P = ctx.window.PCP;
P.storage = {
  load: async (c) => JSON.parse(JSON.stringify(banco[c] || [])),
  save: async (c, a) => {
    banco[c] = JSON.parse(JSON.stringify(a));
  },
};
P.session = { usuario: () => 'teste' };
P.history = { log: async () => {}, logMany: async () => {} };
const M = P.mdmboxChapas;
let n = 0;
const ok = (c, m) => {
  assert.ok(c, m);
  n++;
};

(async () => {
  ok(M.codigoDoPapelao('ONDA B-40 PNR') === 'B-40 PNR', 'código do papelão');
  ok(
    M.tipoDoPapelao('ONDA B-40 PNR') === 'B2E40' &&
      M.tipoDoPapelao('ONDA C-70 PSR') === 'C2E70' &&
      M.tipoDoPapelao('ONDA BC-60 POR') === 'BC60',
    'tipo igual ao dos pedidos (B2E40, C2E70, BC60)'
  );
  ok(
    M.fornecedorDoPapel('B-40 PLR') === 'Papelão Leste' &&
      M.fornecedorDoPapel('B-40 PSK') === 'Papelão Sul' &&
      M.fornecedorDoPapel('BC-60 POR') === 'Papelão Oeste' &&
      M.fornecedorDoPapel('B-40 XYZ', 'PAPELÃO NORTE RECICLADO') === 'Papelão Norte',
    'fornecedor pelo papelão'
  );

  // 1) carga inicial pela posição física (dados fictícios em js/data/chapas-mdmbox.js)
  const snap = ctx.window.PCP_CHAPAS_MDMBOX.lotes,
    N = snap.length,
    TOT = snap.reduce((s, l) => s + l.qtFisica, 0);
  const pos = M.itensDaPosicao();
  ok(
    pos.itens.length === N && pos.itens.reduce((s, i) => s + i.saldo, 0) === TOT,
    `posição: ${N} medidas, ${TOT} peças`
  );
  let r = await M.aplicar(pos, { fonte: 'posicao', modificado: '2026-11-27T16:55:23Z' });
  let lotes = banco.chapas.filter((l) => l.ativo !== false);
  ok(r.novos === N && lotes.length === N, `cria ${N} lotes`);
  const l610 = lotes.find((l) => l.mdm.chave === 610);
  ok(
    l610.tipo === 'B2E40' &&
      l610.gramatura === 360 &&
      l610.mdm.vincos.join('x') === '102x375x102' &&
      l610.fornecedor === 'Papelão Norte',
    'lote 610 com tipo, gramatura, vincos e fornecedor'
  );
  ok(
    banco.chapas.some((x) => x.id === M.SYNC_ID && x.ativo === false),
    'controle da sincronização gravado escondido'
  );

  // reserva do PCP para uma OF num lote com saldo
  const alvo = snap.find((l) => l.chave !== 610 && l.qtFisica >= 300),
    A0 = alvo.qtFisica,
    A1 = Math.round(A0 / 2);
  const la = banco.chapas.find((l) => l.mdm && l.mdm.chave === alvo.chave);
  la.reservas = [{ pedidoId: 'p1', numeroOF: '3400', cliente: 'X', qtd: A0 }];
  const l610s = snap.find((l) => l.chave === 610),
    sumiuSnap = snap.find((l) => l.chave !== 610 && l.chave !== alvo.chave);

  // 2) consulta de chapas / OC (planilha), como o ERP exporta
  const cab = [
    'Chave',
    'Onda',
    'Papelao',
    'Larg',
    'Comp',
    'Saldo Chp',
    'Saldo c/reserva',
    'Qt reserva(Saída)',
    'Qt reserva (Entrada)',
    'A receber',
    'PAPELAO NORTE',
    'PAPELAO SUL',
    'PAPELAO LESTE',
  ];
  const fmt = (x) => x.toLocaleString('pt-BR');
  const linhas = [
    ['Consulta de chapa e OC'],
    cab,
    [0, 'B', 'ONDA B-40 PNR', 274, 730, 0, 0, 0, 0, 7500, 7500, 0, 0], // só OC a receber
    [alvo.chave, alvo.onda, alvo.papelao, alvo.largura, alvo.comprimento, fmt(A1), fmt(A1), 0, 0, 0, 0, 0, 0], // saldo caiu pela metade
    [610, 'B', l610s.papelao, l610s.largura, l610s.comprimento, l610s.qtFisica, l610s.qtFisica, 0, 0, 1000, 1000, 0, 0], // igual + OC
    [900, 'C', 'ONDA C-50 PSK', 600, 1200, 50, 50, 0, 0, 0, 0, 0, 0],
  ]; // chave nova
  const lido = M.lerConsulta(linhas);
  ok(
    lido.itens.length === 4 && lido.itens[1].saldo === A1 && lido.itens[0].porFornecedor['PAPELAO NORTE'] === 7500,
    'lê a planilha (números com ponto e colunas de fornecedor)'
  );
  r = await M.aplicar(lido, { fonte: 'consulta', arquivo: 'ConsChpOC.xls', modificado: '2026-11-27T17:10:00Z' });
  lotes = banco.chapas.filter((l) => l.ativo !== false);
  const na = lotes.find((l) => l.mdm.chave === alvo.chave),
    n610 = lotes.find((l) => l.mdm.chave === 610),
    oc = lotes.find((l) => l.largura === 274);
  ok(
    na.quantidade === A1 &&
      na.movimentos.slice(-1)[0].qtd === A1 - A0 &&
      na.movimentos.slice(-1)[0].origem === 'mdmbox',
    'saldo do ERP manda, com movimento de ajuste'
  );
  ok(na.reservas[0].qtd === A1, 'reserva do PCP limitada ao novo saldo');
  ok(
    n610.quantidade === l610s.qtFisica && n610.mdm.aReceber === 1000 && n610.mdm.vincos,
    'mantém vincos e soma OC a receber'
  );
  ok(oc && oc.quantidade === 0 && oc.mdm.aReceber === 7500, 'medida só com OC entra com saldo 0 e a receber');
  ok(lotes.find((l) => l.mdm.chave === 900).quantidade === 50, 'chave nova vira lote');
  const sumiu = lotes.find((l) => l.mdm.chave === sumiuSnap.chave);
  ok(sumiu.quantidade === 0 && r.zerados === N - 2, `chapas que sumiram do ERP ficam zeradas (${N - 2})`);

  // 3) mesmo arquivo de novo: nada muda
  r = await M.aplicar(lido, { fonte: 'consulta', arquivo: 'ConsChpOC.xls', modificado: '2026-11-27T17:10:00Z' });
  ok(r.semNovidade, 'mesmo arquivo não reaplica');
  try {
    M.lerConsulta([
      ['a', 'b'],
      [1, 2],
    ]);
    ok(false, 'deveria recusar');
  } catch (e) {
    ok(/Consulta de chapas/.test(e.message), 'recusa planilha errada com mensagem clara');
  }
  console.log(`${n}/${n} verificações da sincronização com o MDMBox aprovadas`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
