// Peso automático: nenhuma OF sem peso. Executar: node testes/testes_peso_automatico.js
const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const mem = {},
  ctx = { window: {}, console, TextEncoder };
vm.createContext(ctx);
vm.runInContext('window.PCP={};', ctx);
for (const f of [
  'core/util.js',
  'core/rules.js',
  'services/metas-peso.js',
  'data/pesos-referencia.js',
  'data/pesos-historico.js',
  'services/peso-auto.js',
  'services/programacao.js',
])
  vm.runInContext(
    (f === 'services/metas-peso.js' ? 'window.PCP.consolidacaoOF={key:x=>String(x||"").replace(/\\D/g,"")};' : '') +
      fs.readFileSync(__dirname + '/../js/' + f, 'utf8'),
    ctx
  );
const P = ctx.window.PCP,
  A = P.pesoAuto;
let n = 0;
const ok = (c, m) => {
  assert.ok(c, m);
  n++;
};
P.storage = {
  load: async (c) => JSON.parse(mem[c] || '[]'),
  save: async (c, v) => {
    mem[c] = JSON.stringify(v);
  },
};
P.history = {
  log: async (e) => {
    mem.hist = (mem.hist || 0) + 1;
  },
};
P.producaoImportada = { isFinalizacao: (a) => /ACABAMENTO/.test(a.maquina || '') };

let a = A.automatico({ numeroOF: '3053', produto: 'CX.BETA MASTER N°05' });
ok(a.codigo === 'HOF' && a.kg > 0.2 && a.kg < 0.35, 'OF 3053 achada no histórico: ' + a.kg);
a = A.automatico({ numeroOF: '99999', produto: 'CX.ALFA LAB N°01' });
ok(a.codigo === 'HPROD' && Math.abs(a.kg - 0.341) < 0.01, 'mesmo produto (ALFA LAB Nº01) pelo histórico: ' + a.kg);
a = A.automatico({ numeroOF: '99998', produto: 'CX.PRODUTO NOVO 300 x 200 x 150 / B2E40' });
ok(a.codigo === 'EST' && a.kg > 0.1 && a.kg < 0.2, 'produto novo com medida: estimado ' + a.kg);
ok(!A.automatico({ numeroOF: '', produto: 'CX.SEM MEDIDA NENHUMA' }).kg, 'sem histórico e sem medida: sem peso');
ok(A.resolver({ qtdSolicitada: 100, pesoPedidoKg: 50 }).codigo === 'OF', 'peso informado na OF tem prioridade');

(async () => {
  mem.pedidos = JSON.stringify([
    { id: 'a', numeroOF: '9001', produto: 'CX.ALFA LAB N°01', qtdSolicitada: 250, qtdProduzida: 0 },
    { id: 'b', numeroOF: '9002', produto: 'CX X', qtdSolicitada: 100, pesoPedidoKg: 30 },
    { id: 'c', numeroOF: '9003', produto: 'CX 300 x 200 x 150', qtdSolicitada: 1000, qtdProduzida: 400 },
  ]);
  ok((await A.preencherPedidos()) === 2, 'preencheu as 2 OFs sem peso');
  const ps = JSON.parse(mem.pedidos);
  ok(
    ps[0].pesoAutomatico && Math.abs(ps[0].pesoPedidoKg - 250 * ps[0].pesoUnitarioKg) < 0.02,
    'peso total = unitário × quantidade'
  );
  ok(ps[1].pesoPedidoKg === 30 && !ps[1].pesoAutomatico, 'não mexe no peso informado');
  ok((await A.preencherPedidos()) === 0, 'segunda execução não refaz');
  const fin = new Map([['9003', 500]]),
    ff = A.feitoFalta(ps[2], fin);
  ok(
    ff.feitas === 500 && Math.abs(ff.feito - 500 * ff.kg) < 1e-9 && Math.abs(ff.falta - 500 * ff.kg) < 1e-9,
    'feito usa o finalizado do MDMBox (500) e falta = 500 cx'
  );
  // Toneladas: finalização de OF sem cadastro entra com peso automático
  const s = P.metasPeso.summarize(
    [
      {
        numeroOF: '2831',
        maquina: 'ACABAMENTO/EXP',
        quantidade: 193,
        referencia: 'CX.ALFA LAB N°01',
        fim: '2026-11-10 10:00',
      },
    ],
    [],
    [],
    []
  );
  ok(
    s.facts.length === 1 && s.missing.size === 0 && s.kgTotal > 60 && s.kgTotal < 70,
    'OF 2831 (193 cx) entra nas toneladas: ' + s.kgTotal.toFixed(1) + ' kg'
  );
  console.log(`${n}/${n} verificações do peso automático aprovadas`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
