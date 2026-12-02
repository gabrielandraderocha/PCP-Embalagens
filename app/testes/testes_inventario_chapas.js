// Inventário de chapas (contagem do zero + vínculo com o estoque). Executar: node testes/testes_inventario_chapas.js
const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const banco = {};
const ctx = { window: {}, console, setTimeout, clearTimeout };
vm.createContext(ctx);
for (const f of [
  'core/util.js',
  'core/schema.js',
  'core/rules.js',
  'services/repository.js',
  'services/inventario-chapas.js',
])
  vm.runInContext(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), ctx);
const P = ctx.window.PCP;
let conflitos = 0; // simula outra pessoa gravando no mesmo instante
P.storage = {
  load: async (c) => JSON.parse(JSON.stringify(banco[c] || [])),
  save: async (c, a) => {
    if (conflitos > 0) {
      conflitos--;
      const e = new Error('Outra pessoa alterou estes dados no mesmo instante.');
      e.pcpAviso = true;
      throw e;
    }
    banco[c] = JSON.parse(JSON.stringify(a));
  },
};
P.session = { usuario: () => 'ana' };
P.history = { log: async () => {}, logMany: async () => {} };
const I = P.inventarioChapas;
let n = 0;
const ok = (c, m) => {
  assert.ok(c, m);
  n++;
};
const lote = (id, tipo, forn, a, b, q, extra = {}) => ({
  id,
  tipo,
  fornecedor: forn,
  largura: a,
  comprimento: b,
  quantidade: q,
  reservas: [],
  movimentos: [],
  ativo: true,
  versao: 1,
  ...extra,
});
banco.chapas = [
  lote('L1', 'B2E40', 'Papelão Norte', 1250, 1900, 696, {
    reservas: [{ pedidoId: 'p1', numeroOF: '3200', cliente: 'Cliente Alfa', qtd: 600 }],
  }), // contada 1900x1250 (girada) e menos que a reserva
  lote('L2', 'B2E40', 'Papelão Sul', 410, 980, 2400), // contada igual
  lote('L3', 'C2E50', 'Papelão Sul', 600, 1200, 300), // não contada → zera
  lote('L4', 'B2E40', 'Papelão Leste', 520, 1890, 1100), // dois fornecedores na mesma medida
  lote('L5', 'B2E40', 'Papelão Norte', 520, 1890, 50),
  { id: 'mdmbox-sync', ativo: false, fonte: 'consulta' },
];
(async () => {
  ok(I.chave('b2e40', 1900, 1250) === I.chave('B2E40', 1250, 1900), 'medida vale nos dois sentidos');
  ok(
    I.fornNorm('PN') === I.fornNorm('Papelão Norte') &&
      I.fornNorm('papelao leste ltda') === I.fornNorm('PAPELÃO LESTE'),
    'fornecedor comparável'
  );
  const inv = await I.abrir('Inventário 01/12/2026');
  await assert.rejects(() => I.abrir('outro'), /Já existe um inventário aberto/);
  n++;
  await I.adicionar(inv.id, {
    tipo: 'B2E40',
    fornecedor: 'PN',
    largura: 1900,
    comprimento: 1250,
    quantidade: 300,
    local: 'Rua 1',
  });
  await I.adicionar(inv.id, {
    tipo: 'B2E40',
    fornecedor: 'PN',
    largura: 1900,
    comprimento: 1250,
    quantidade: 200,
    local: 'Rua 2',
  });
  conflitos = 2; // duas gravações recusadas antes de conseguir
  await I.adicionar(inv.id, {
    tipo: 'B2E40',
    fornecedor: 'Papelão Sul',
    largura: 410,
    comprimento: 980,
    quantidade: 2400,
  });
  ok(conflitos === 0 && (await I.aberto()).itens.length === 3, 'conflito com outra pessoa: tenta de novo e grava');
  await I.adicionar(inv.id, {
    tipo: 'B2E40',
    fornecedor: 'Papelão Leste',
    largura: 520,
    comprimento: 1890,
    quantidade: 1000,
  });
  const nova = await I.adicionar(inv.id, {
    tipo: 'BC60',
    fornecedor: 'Papelão Oeste',
    largura: 800,
    comprimento: 1600,
    quantidade: 120,
    pedidoId: 'p9',
    numeroOF: '3300',
    cliente: 'Cliente Beta',
  });
  const errada = await I.adicionar(inv.id, {
    tipo: 'B2E40',
    fornecedor: '',
    largura: 999,
    comprimento: 999,
    quantidade: 5,
  });
  await I.remover(inv.id, errada.id);
  await I.editar(inv.id, nova.id, { ...nova, quantidade: 150 });
  await assert.rejects(() => I.adicionar(inv.id, { tipo: '', largura: 1, comprimento: 1, quantidade: 1 }), /papelão/);
  n++;
  const ab = await I.aberto();
  ok(ab.itens.length === 5 && ab.itens.find((x) => x.id === nova.id).quantidade === 150, 'editar e excluir linhas');
  ok(!banco.chapas.some((x) => x.registro === 'INVENTARIO' && x.ativo !== false), 'inventário não aparece como lote');

  const { linhas, resumo } = I.conciliar(ab, banco.chapas);
  const ln = (t, a, b) => linhas.find((l) => l.k === I.chave(t, a, b));
  ok(
    ln('B2E40', 1250, 1900).contado === 500 &&
      ln('B2E40', 1250, 1900).sistema === 696 &&
      ln('B2E40', 1250, 1900).acoes[0].loteId === 'L1',
    'soma pilhas e vincula ao lote girado'
  );
  ok(ln('B2E40', 410, 980).situacao === 'IGUAL', 'medida igual ao sistema');
  ok(
    ln('C2E50', 600, 1200).situacao === 'NAO_CONTADA' && ln('C2E50', 600, 1200).acoes[0].acao === 'ZERAR',
    'não contada → zerar'
  );
  const l45 = ln('B2E40', 520, 1890);
  ok(
    l45.acoes.find((a) => a.loteId === 'L4').para === 1000 && l45.acoes.find((a) => a.loteId === 'L5').acao === 'ZERAR',
    'dois fornecedores: vincula pelo fornecedor'
  );
  ok(ln('BC60', 800, 1600).situacao === 'NOVA', 'medida sem lote → lote novo');
  ok(resumo.totalContado === 4050, 'total contado');
  ok(
    I.conciliar(ab, banco.chapas, { zerarNaoContados: false }).linhas.find((l) => l.k === I.chave('C2E50', 600, 1200))
      .acoes[0].acao === 'MANTER',
    'opção de não zerar'
  );

  const r = await I.fechar(inv.id);
  const L = (id) => banco.chapas.find((x) => x.id === id);
  ok(
    L('L1').quantidade === 500 &&
      L('L1').movimentos.slice(-1)[0].qtd === -196 &&
      L('L1').movimentos.slice(-1)[0].origem === 'inventario',
    'lote ajustado com histórico'
  );
  ok(
    L('L1').reservas[0].qtd === 500 && L('L1').local === 'Rua 1, Rua 2',
    'reserva limitada ao contado e local gravado'
  );
  ok(
    L('L2').quantidade === 2400 && L('L2').movimentos.length === 0 && L('L2').ultimoInventario.id === inv.id,
    'sem diferença: só marca como conferido'
  );
  ok(L('L3').quantidade === 0 && L('L3').ativo !== false, 'não contada fica zerada, não apagada');
  const novo = banco.chapas.find((x) => x.origem === 'INVENTARIO' && x.tipo === 'BC60');
  ok(
    novo && novo.quantidade === 150 && novo.reservas[0].numeroOF === '3300' && novo.destino === 'Cliente Beta',
    'lote novo já reservado para a OF marcada'
  );
  ok(
    r.ajustados === 2 && r.novos === 1 && r.zerados === 2 && r.conferidos === 1,
    `resumo do fechamento (${JSON.stringify(r)})`
  );
  ok((await I.lista())[0].status === 'FECHADO' && !(await I.aberto()), 'inventário fechado');
  await assert.rejects(
    () => I.adicionar(inv.id, { tipo: 'B2E40', largura: 1, comprimento: 1, quantidade: 1 }),
    /já foi fechado/
  );
  n++;
  console.log(`${n}/${n} verificações do inventário de chapas aprovadas`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
