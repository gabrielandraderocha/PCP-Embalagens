const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const ctx = { window: {}, console, Date, Intl };
vm.createContext(ctx);
for (const f of ['js/core/util.js', 'js/services/producao-importada.js'])
  vm.runInContext(fs.readFileSync(__dirname + '/../' + f, 'utf8'), ctx, { filename: f });
const S = ctx.window.PCP.producaoImportada;
const ARQ = process.argv[2];
if (!ARQ || !fs.existsSync(ARQ)) {
  console.log('Pulado: informe o CSV de produção preenchido (node testes/testes_finalizacao_pcp.js arquivo.csv).');
  process.exit(0);
}
const all = S.parse(S.csv(fs.readFileSync(ARQ, 'utf8')));
assert.equal(all.fatal.length, 0);
assert.equal(all.rows.length, 29);
assert.equal(all.rows.filter((r) => r.errors.length).length, 0);
const dados = all.rows.map((r) => r.data);
const finais = dados.filter(S.isFinalizacao),
  operacoes = dados.filter((x) => !S.isFinalizacao(x));
const sum = (rows) => rows.reduce((v, x) => v + x.quantidade, 0);
assert.equal(finais.length, 6);
assert.equal(operacoes.length, 23);
assert.equal(sum(finais), 5870);
assert.equal(sum(operacoes), 13323);
assert.equal(
  finais.reduce((v, x) => v + x.refugo, 0),
  0
);
assert.equal(
  operacoes.reduce((v, x) => v + x.refugo, 0),
  20
);
assert(dados.filter((x) => x.codigoMaquina === '8').every((x) => S.classify(x) === 'FINALIZACAO_PCP'));
assert(S.isFinalizacao({ maquina: 'ACABAMENTO/EXP' }));
assert(S.isFinalizacao({ maquina: 'NOME NOVO', codigoMaquina: '08' }));
assert(!S.isFinalizacao({ maquina: 'FLEXO 1830X6', codigoMaquina: '1' }));
console.log(
  'PASSOU: 29 apontamentos; 23 operações = 13.323; 6 finalizações = 5.870; refugo = 20; reconhecimento por nome/código inclusive histórico.'
);
