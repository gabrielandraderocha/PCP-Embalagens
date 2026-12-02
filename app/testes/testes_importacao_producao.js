const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const context = { window: {}, console, Date, Intl };
vm.createContext(context);
for (const f of ['js/core/util.js', 'js/services/producao-importada.js'])
  vm.runInContext(fs.readFileSync(__dirname + '/../' + f, 'utf8'), context, { filename: f });
const S = context.window.PCP.producaoImportada;
const csv =
  'Data referência;Turno;Maq;Nome maquina;Número OF;Qt pedido;Qt produzida;Diferença q;Refugo;Início produção;Fim produção;Cliente;Referência\r\n09/11/2026;1;1;FLEXO 1830X6;3.129;500;504;4;4;09/11/2026 07:52:00;09/11/2026 09:19:19;CLIENTE ALFA;CX.ALFA MODELO\r\n09/11/2026;1;6;COLADEIRA;3.189;500;544;44;3;10/11/2026 06:20:00;10/11/2026 06:44:31;CLIENTE BETA;CAIXA';
const a = S.parse(S.csv(csv));
assert.equal(a.fatal.length, 0);
assert.equal(a.rows.length, 2);
assert.equal(a.rows[0].data.quantidade, 504);
assert.equal(a.rows[0].data.pedido, 500);
assert.equal(a.rows[0].data.numeroOF, '3.129');
assert(a.rows[1].warnings.some((x) => x.includes('fora da data')));
const b = S.parse(S.csv(csv), { existing: a.rows.map((r) => ({ chave: r.data.chave })) });
assert(b.rows.every((r) => r.duplicate));
const c = S.parse(S.csv(csv + '\r\n' + csv.split('\r\n')[1]));
assert.equal(c.rows[2].duplicate, false);
assert.notEqual(c.rows[2].data.chave, c.rows[0].data.chave);
assert.equal(S.csv('a;b\n"ola; mundo";3')[1][0], 'ola; mundo');
assert(S.parse([['uma', 'coisa']]).fatal.length);
const machines = [
  { id: 'maq_imp01', codigo: 'IMP-01', nome: 'Flexoslotter 1', ativo: true },
  { id: 'maq_imp02', codigo: 'IMP-02', nome: 'Flexoslotter 2', ativo: true },
];
const noMap = S.parse(S.csv(csv), { machines });
assert.equal(noMap.rows[0].data.maquinaId, '');
const mapped = S.parse(S.csv(csv), { machines, machineMap: { [S.normalizeMachine('FLEXO 1830X6')]: 'maq_imp02' } });
assert.equal(mapped.rows[0].data.maquinaId, 'maq_imp02');
assert.equal(mapped.rows[0].data.maquina, 'FLEXO 1830X6');
assert(!mapped.rows[0].warnings.some((w) => w.includes('Máquina não vinculada')));
console.log('Importação de produção e mapeamento de máquinas: testes OK');
