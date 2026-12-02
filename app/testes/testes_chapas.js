// Estoque de chapas: encaixe do risco no lote, rotação, sobra e rendimento. Executar: node testes/testes_chapas.js
const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const ctx = { window: {}, console };
vm.createContext(ctx);
for (const f of ['core/util.js', 'core/schema.js', 'core/rules.js', 'services/programacao.js', 'modules/chapas.js'])
  vm.runInContext(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), ctx);
const C = ctx.window.PCP.chapas;
let n = 0;
const ok = (c, m) => {
  assert.ok(c, m);
  n++;
};
const r = { w: 389, l: 1300, partes: 1 };
let e = C.encaixe({ largura: 389, comprimento: 1300 }, r);
ok(e && e.exato && !e.girou && e.sw === 0, 'lote exato');
e = C.encaixe({ largura: 1400, comprimento: 450 }, r);
ok(e && e.girou && e.sw === 61 && e.sl === 100, 'cabe girando o lote, sobra 61/100');
e = C.encaixe({ largura: 800, comprimento: 1600 }, r);
ok(e && e.sw === 411 && e.sl === 300 && e.rende === 2, '800×1600: sobra 411/300 e rende 2 riscos');
ok(!C.encaixe({ largura: 420, comprimento: 1100 }, r), 'lote pequeno não serve');
const rf = C.riscoDaOF({ produto: 'CX.SIGMA Nº01 / 355 x 270 x 235 / B2E40', qtdSolicitada: 1000 });
ok(rf.w === 505 && rf.l === 1290 && rf.tipo === 'B2E40', 'risco da OF pela medida (505 × 1290, B2E40)');
ok(C.livre({ quantidade: 100, reservas: [{ qtd: 30 }, { qtd: 20 }] }) === 50, 'livre = saldo − reservas');
console.log(`${n}/${n} verificações do estoque de chapas aprovadas`);
