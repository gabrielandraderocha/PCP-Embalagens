// Produção lida do MDMBox → Produção importada, Programação diária e Indicadores. Executar: node testes/testes_mdmbox_producao.js
// Usa a exportação de exemplo (dados fictícios) em testes/producao-mdmbox-exemplo.xls.
const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert'),
  path = require('path');
const ARQ = [path.join(__dirname, 'producao-mdmbox-exemplo.xls')].find((f) => fs.existsSync(f));
const banco = {};
const ctx = { window: {}, console, CustomEvent: function () {}, setTimeout, clearTimeout };
vm.createContext(ctx);
for (const f of [
  'core/util.js',
  'core/schema.js',
  'core/rules.js',
  'services/repository.js',
  'services/xls-legado.js',
  'services/producao-importada.js',
  'services/indicadores.js',
  'services/programacao.js',
  'modules/entregas.js',
  'services/mdmbox-producao.js',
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
P.util.today = () => '2026-11-27';
const M = P.mdmboxProducao;
let n = 0;
const ok = (c, m) => {
  assert.ok(c, m);
  n++;
};
const maq = (id, codigo, nome, tipo) => ({ id, codigo, nome, tipo, status: 'DISPONIVEL', ativo: true });
banco.maquinas = [
  maq('m-r1', 'RISC-01', 'RISCADOR PRINCIPAL', 'RISCADEIRA'),
  maq('m-r2', 'RISC-02', 'Riscadeira 1', 'RISCADEIRA'),
  maq('m-r3', 'RISC-03', 'Riscadeira 2', 'RISCADEIRA'),
  maq('m-i1', 'IMP-01', 'FLEXO 1830X600', 'IMPRESSORA_FLEXO'),
  maq('m-i2', 'IMP-02', 'FLEXO XY 2000X830', 'IMPRESSORA_FLEXO'),
  maq('m-c1', 'COL-01', 'COLADEIRA COLATEC', 'COLADEIRA'),
];
const ped = (id, of, q) => ({
  id,
  numero: id,
  numeroOF: of,
  cliente: 'Cliente ' + of,
  produto: 'CX TESTE 300 x 200 x 150 / B2E40',
  qtdSolicitada: q,
  status: 'Em produção',
  ativo: true,
});
banco.pedidos = [
  ped('p3128', '3128', 200),
  ped('p3140', '3140', 300),
  ped('p3337', '3337', 6000),
  ped('p3149', '3149', 300),
  ped('p3188', '3188', 3000),
];
const card = (id, pedidoId, of, maquinaId, ordem, etapaNome, qtd, extra = {}) => ({
  id,
  pedidoId,
  numeroOF: of,
  maquinaId,
  data: '2026-11-26',
  sequencia: 1,
  qtd,
  ppc: 1,
  ordemEtapa: ordem,
  etapaNome,
  concluido: false,
  ativo: true,
  versao: 1,
  ...extra,
});
banco.programacao = [
  card('c3128', 'p3128', '3128', 'm-i1', 2, 'Impressão', 200),
  card('c3140', 'p3140', '3140', 'm-i1', 2, 'Impressão', 300, {
    concluido: true,
    qtdFeita: 300,
    producaoId: 'pr3140',
    dataFeita: '2026-11-26',
  }),
  card('c3337', 'p3337', '3337', 'm-r2', 1, 'Riscagem', 6000),
  card('c3149r', 'p3149', '3149', 'm-r1', 1, 'Riscagem', 300),
  card('c3149i', 'p3149', '3149', 'm-i1', 2, 'Impressão', 300),
  card('c3149c', 'p3149', '3149', 'm-c1', 4, 'Colagem', 300, { data: '2026-11-27' }),
];
banco.producao = [
  {
    id: 'pr3140',
    data: '2026-11-26',
    maquinaId: 'm-i1',
    quantidade: 300,
    unidade: 'Caixas',
    pedidoId: 'p3140',
    origem: 'programacao',
    programacaoId: 'c3140',
    ativo: true,
  },
];

(async () => {
  if (!ARQ) {
    console.log('Sem arquivo de exportação para testar.');
    return;
  }
  const buf = fs.readFileSync(ARQ);
  ok(
    M.ordemDoApontamento({ maquina: 'COLADEIRA COLATEC', maquinaId: 'm-c1' }, banco.maquinas, {}) === 4 &&
      M.ordemDoApontamento({ maquina: 'RISCADOR X' }, [], {}) === 1,
    'etapa pela máquina'
  );
  const st = await M.processar(buf, { arquivo: 'producao-mdmbox.xls', modificado: '2026-11-27T17:14:05Z' });
  ok(st.linhas === 64 && st.novos === 64, `64 apontamentos importados (${st.novos})`);
  ok(
    (banco.apontamentosImportados || []).filter((a) => a.tipoApontamento === 'FINALIZACAO_PCP').length === 32,
    'ACABAMENTO/EXP fica como finalização do PCP'
  );
  const c = (id) => banco.programacao.find((x) => x.id === id),
    prods = () => banco.producao.filter((r) => r.ativo !== false);
  ok(
    c('c3128').concluido && c('c3128').qtdFeita === 208 && c('c3128').origemFeito === 'mdmbox',
    'cartão aberto vira ✓ feito 208 pelo MDMBox'
  );
  ok(
    c('c3140').qtdFeita === 302 &&
      prods().filter((r) => r.pedidoId === 'p3140').length === 1 &&
      prods().find((r) => r.id === 'pr3140').quantidade === 302,
    'feito à mão: MDMBox corrige para 302 sem duplicar nos Indicadores'
  );
  ok(c('c3337').concluido && c('c3337').qtdFeita === 3160, 'riscador de outra máquina: mesma etapa, marca feito');
  const resto = banco.programacao.find((x) => x.restanteDe === 'c3337');
  ok(
    resto && resto.qtd === 2840 && !resto.concluido && resto.data > '2026-11-26',
    'fez 3.160 de 6.000: cartão do restante 2.840'
  );
  ok(
    ['c3149r', 'c3149i', 'c3149c'].every((id) => c(id).concluido),
    'OF 3149: riscador, flexo e coladeira feitos'
  );
  ok(
    (banco.entregas || []).some((e) => e.pedidoId === 'p3149' && e.status === 'PRONTO' && e.origem === 'mdmbox'),
    'coladeira (última etapa) manda a OF para a Programação de entregas'
  );
  ok(
    prods().some((r) => r.pedidoId === 'p3188' && !r.programacaoId && r.origem === 'mdmbox'),
    'coladeira da OF 3188 sem cartão: feito fora da programação'
  );
  ok(st.fora > 0 && st.foraLista.some((f) => !f.cadastrada), 'OFs não cadastradas aparecem como fora da programação');
  ok(
    prods().some((r) => r.maquinaId === 'm-r2' && /RISCADOR 1/.test(r.observacao)),
    'RISCADOR 1 do MDMBox vira RISC-02 pela tabela padrão'
  );
  ok(
    prods().every((r) => r.data >= '2026-11-26' && r.maquinaId),
    'só lança nos Indicadores com máquina e a partir da ligação'
  );
  const totalProd = prods().length;
  ok(
    prods()
      .filter((r) => r.origem === 'mdmbox')
      .every((r) => r.chaveOrigem),
    'cada lançamento guarda a Chave origem do MDMBox'
  );
  // mesmo arquivo de novo: nada
  ok(
    (await M.processar(buf, { arquivo: 'producao-mdmbox.xls', modificado: '2026-11-27T17:14:05Z' })).semNovidade,
    'mesmo arquivo não reprocessa'
  );
  const st2 = await M.processar(buf, {
    arquivo: 'producao-mdmbox.xls',
    modificado: '2026-11-27T17:30:00Z',
    forcar: true,
  });
  ok(st2.novos === 0 && prods().length === totalProd && st2.feitos === 0, 'reprocessar não duplica nada');
  ok(
    c('c3128').producaoId && prods().find((r) => r.id === c('c3128').producaoId),
    'cartão aponta para o lançamento nos Indicadores'
  );
  console.log(
    `${n}/${n} verificações da produção do MDMBox aprovadas (${path.basename(ARQ)}: ${st.feitos} feitos, ${st.corrigidos} conferidos, ${st.fora} fora, ${st.semMaquina} sem máquina)`
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
