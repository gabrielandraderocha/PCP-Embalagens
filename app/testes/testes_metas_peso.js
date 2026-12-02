const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const ctx = {
  window: {
    PCP: {
      util: {
        num(v) {
          if (v == null || v === '') return null;
          if (typeof v === 'number') return v;
          const x = String(v).replace(/\./g, '').replace(',', '.');
          return Number(x);
        },
        norm: (s) => String(s).toLowerCase(),
      },
      consolidacaoOF: { key: (x) => String(x).replace(/\D/g, '').replace(/^0+/, '') },
      producaoImportada: { isFinalizacao: (r) => r.codigoMaquina === '8' || /ACABAMENTO\/EXP/i.test(r.maquina || '') },
    },
  },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../js/services/metas-peso.js', 'utf8'), ctx);
const W = ctx.window.PCP.metasPeso;
assert.strictEqual(W.weekKey('2026-11-10'), '2026-11-09');
assert.strictEqual(W.weekKey('2026-11-15'), '2026-11-09');
assert.strictEqual(W.weekKey('2026-11-16'), '2026-11-16');
const orders = [{ numeroOF: '4.433', qtdSolicitada: 5000, pesoPedidoKg: 1250 }],
  points = [
    { numeroOF: '4433', maquina: 'FLEXOMAQ', quantidade: 500, data: '2026-11-09' },
    { numeroOF: '4.433', maquina: 'ACABAMENTO/EXP', quantidade: 500, fim: '2026-11-09 17:00:00' },
    { numeroOF: '4433', maquina: 'ACABAMENTO/EXP', quantidade: 100, fim: '2026-11-10 17:00:00' },
  ];
let s = W.summarize(points, orders, []);
assert.strictEqual(s.facts.length, 2);
assert.strictEqual(s.kgTotal, 150);
assert.strictEqual(s.byWeek.get('2026-11-09'), 150);
assert.strictEqual(s.byMonth.get('2026-11'), 150);
assert.strictEqual(W.alert('PARCIAL').includes('ATENÇÃO'), true);
assert.strictEqual(W.alert('ACIMA_MARGEM').includes('cobrança'), true);
s = W.summarize(points, [], []);
assert.strictEqual(s.kgTotal, 0);
assert.strictEqual(s.missing.get('4433'), 600);
console.log('OK: peso por OF, exclusão das operações, acumulação, calendário e alertas.');
