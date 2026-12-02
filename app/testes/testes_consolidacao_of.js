const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const ctx = { window: {}, Date, Intl, TextDecoder };
vm.createContext(ctx);
for (const f of ['js/core/util.js', 'js/services/producao-importada.js', 'js/services/consolidacao-of.js'])
  vm.runInContext(fs.readFileSync(__dirname + '/../' + f, 'utf8'), ctx, { filename: f });
const P = ctx.window.PCP;
function r(of, q, maquina = 'ACABAMENTO/EXP', pedido = 5000, data = '2026-11-10') {
  return { numeroOF: of, quantidade: q, pedido, maquina, data };
}
const records = [
  r('4.433', 500),
  r('4433', 100, 'ACABAMENTO/EXP', 5000, '2026-11-11'),
  r('4.433', 500, 'FLEXO 1830X6'),
];
let c = P.consolidacaoOF.consolidate(records, [], []);
assert.equal(c.length, 1);
assert.equal(c[0].finalizado, 600);
assert.equal(c[0].operacoes, 500);
assert.equal(c[0].pedido, 5000);
assert.equal(c[0].status, 'PARCIAL');
records.push(r('4433', 3900));
c = P.consolidacaoOF.consolidate(records);
assert.equal(c[0].finalizado, 4500);
assert.equal(c[0].status, 'DENTRO_MARGEM');
records.push(r('4433', 1000));
c = P.consolidacaoOF.consolidate(records);
assert.equal(c[0].finalizado, 5500);
assert.equal(c[0].status, 'DENTRO_MARGEM');
records.push(r('4433', 1));
c = P.consolidacaoOF.consolidate(records);
assert.equal(c[0].finalizado, 5501);
assert.equal(c[0].status, 'ACIMA_MARGEM');
const corr = { pedido: 1.5, quantidade: 828, diferencaInformada: -672 };
P.producaoImportada.reconcileQuantities(corr);
assert.equal(corr.pedido, 1500);
const corr2 = { pedido: 3, quantidade: 3.657, diferencaInformada: 0.657 };
P.producaoImportada.reconcileQuantities(corr2);
assert.equal(corr2.pedido, 3000);
assert.equal(corr2.quantidade, 3657);
assert.equal(corr2.diferencaInformada, 657);
const corr3 = { pedido: 5000, quantidade: 500, diferencaInformada: -4500 };
P.producaoImportada.reconcileQuantities(corr3);
assert.equal(corr3.quantidade, 500);
assert.equal(
  P.consolidacaoOF.consolidate([r('4433', 500)], [{ id: 'order1', numeroOF: '4433', qtdSolicitada: 6000 }])[0].pedido,
  6000
);
console.log('OK: mesmas OFs acumuladas, etapas separadas, limites 90/110%, metas do cadastro e normalização numérica');
