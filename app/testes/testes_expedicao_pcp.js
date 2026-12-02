const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const p = {
  producaoImportada: { isFinalizacao: (r) => String(r.codigoMaquina) === '8' || r.maquina === 'ACABAMENTO/EXP' },
  util: { parseDate: (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : false) },
};
const ctx = { window: { PCP: p } };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/services/expedicao-pcp.js', 'utf8'), ctx);
const S = p.expedicaoPCP;
const r = [
  { numeroOF: '3.189', codigoMaquina: 8, maquina: 'ACABAMENTO/EXP', quantidade: 500, data: '2026-11-09' },
  { numeroOF: '3.189', codigoMaquina: 8, maquina: 'ACABAMENTO/EXP', quantidade: 50, data: '2026-11-10' },
  { numeroOF: '3.189', codigoMaquina: 1, quantidade: 530, data: '2026-11-09' },
  { numeroOF: '3.190', codigoMaquina: 8, quantidade: 100, data: '2026-11-10' },
];
let gs = S.aggregate(r, []),
  g = gs.find((x) => x.key === '3189');
assert.equal(g.finalizado, 550);
assert.equal(g.saldo, 550);
assert.equal(g.registros, 2);
let m = [{ numeroOF: '3189', tipo: 'RETIRADA', quantidade: 200, data: '2026-11-10' }];
gs = S.aggregate(r, m);
g = gs.find((x) => x.key === '3189');
assert.equal(g.saldo, 350);
assert.equal(g.situacao, 'SAIDA_PARCIAL');
assert.throws(() => S.validarSaida('3.189', 400, 'ENTREGA', '2026-11-10', gs));
assert.doesNotThrow(() => S.validarSaida('3.189', 350, 'ENTREGA', '2026-11-10', gs));
m.push({ numeroOF: '3.189', tipo: 'ENTREGA', quantidade: 350, data: '2026-11-10' });
gs = S.aggregate(r, m);
g = gs.find((x) => x.key === '3189');
assert.equal(g.saldo, 0);
assert.equal(g.situacao, 'DESPACHADO');
assert.throws(() => S.validarSaida('3.189', 1, 'RETIRADA', '2026-11-10', gs));
console.log('OK: finalizações, operações não duplicadas, saídas parciais, saldo zero e bloqueio de excesso.');
