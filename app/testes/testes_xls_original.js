const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const ctx = { window: {}, TextDecoder, Date, Intl };
vm.createContext(ctx);
for (const f of ['js/core/util.js', 'js/services/xls-legado.js', 'js/services/producao-importada.js'])
  vm.runInContext(fs.readFileSync(__dirname + '/../' + f, 'utf8'), ctx, { filename: f });
const P = ctx.window.PCP,
  S = P.producaoImportada;
const ARQ = process.argv[2];
if (!ARQ || !fs.existsSync(ARQ)) {
  console.log(
    'Pulado: informe um .xls exportado do sistema de produção (node testes/testes_xls_original.js arquivo.xls).'
  );
  process.exit(0);
}
const bin = fs.readFileSync(ARQ);
const rows = P.xlsLegado.read(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
assert.equal(rows[0][0], 'Data referência');
assert.equal(rows[0][26], 'Chave origem');
const a = S.parse(rows);
assert.equal(a.fatal.length, 0);
assert.equal(a.rows.length, 30);
assert(a.rows.every((r) => !r.errors.length));
assert(a.rows.every((r) => r.data.data === '2026-11-10'));
assert.equal(a.rows[0].data.numeroOF, '3.116');
assert.equal(a.rows[0].data.chaveOrigem, '5173');
assert.equal(a.rows[0].data.kgProduzido, 50.357094);
assert.equal(a.rows[0].data.inicio, '2026-11-10 07:40:00');
assert.equal(a.rows.filter((r) => S.isFinalizacao(r.data)).length, 14);
const sum = (items) => items.reduce((n, r) => n + r.data.quantidade, 0);
assert.equal(sum(a.rows.filter((r) => !S.isFinalizacao(r.data))), 11350);
assert.equal(sum(a.rows.filter((r) => S.isFinalizacao(r.data))), 18560);
assert.equal(sum(a.rows), 29910);
const second = S.parse(rows, {
  existing: a.rows.map((r) => ({
    id: r.data.chaveOrigem,
    chave: r.data.chave,
    chaveOrigem: r.data.chaveOrigem,
    ...r.data,
  })),
});
assert(second.rows.every((r) => r.duplicate));
const altered = rows.map((r) => r.slice());
altered[1][6] = 515;
const upd = S.parse(altered, { existing: a.rows.map((r) => ({ id: r.data.chaveOrigem, ...r.data })) });
assert.equal(upd.rows[0].revisionId, '5173');
assert.equal(upd.rows[0].duplicate, false);
assert(upd.rows[0].warnings.some((x) => x.includes('Revisão')));
console.log(
  'XLS do sistema: 30 apontamentos, 11.350 máquinas, 18.560 finalizados, 29.910 no total; deduplicação e revisão OK'
);
