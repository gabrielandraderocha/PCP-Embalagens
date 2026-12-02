// Testes do motor da Programação diária (turno, relógio, rotas, roteiro, peso, sugestão). Executar: node testes/testes_programacao.js
const fs = require('fs'),
  vm = require('vm'),
  assert = require('assert');
const ctx = {
  window: {},
  console,
  Blob: class {
    constructor(p) {
      this.p = p;
    }
  },
  TextEncoder,
};
vm.createContext(ctx);
for (const f of [
  'core/util.js',
  'core/schema.js',
  'core/rules.js',
  'services/metas-peso.js',
  'services/programacao.js',
  'services/ficha-xlsx.js',
])
  vm.runInContext(
    (f === 'services/metas-peso.js' ? 'window.PCP.consolidacaoOF={key:x=>String(x||"").replace(/\\D/g,"")};' : '') +
      fs.readFileSync(__dirname + '/../js/' + f, 'utf8'),
    ctx
  );
const P = ctx.window.PCP,
  G = P.programacao,
  p = JSON.parse(JSON.stringify(G.PADRAO));
let n = 0;
const ok = (c, m) => {
  assert.ok(c, m);
  n++;
};

// Turno: 07:30–17:48, almoço 12:00–13:30, pausas 09:00–09:10 e 15:00–15:10 = 508 min
ok(G.minutosUteis(p.turno) === 508, '508 minutos úteis');
ok(G.relogio(0, p.turno) === '07:30', 'início 07:30');
ok(G.relogio(90, p.turno) === '09:10', 'minuto 90 cai depois da pausa das 09:00');
ok(G.relogio(90, p.turno, true) === '09:00', 'fim no minuto 90 = 09:00');
ok(G.relogio(260, p.turno) === '13:30', 'minuto 260 = volta do almoço (13:30)');
ok(G.relogio(260, p.turno, true) === '12:00', 'fim no minuto 260 = 12:00 (saída para o almoço)');
ok(G.relogio(508, p.turno, true) === '17:48', 'fim do turno 17:48');
ok(G.capacidadeDia('2026-11-20', p) === 0, 'feriado 20/11 sem turno');
ok(G.capacidadeDia('2026-11-21', p) === 0, 'sábado sem turno');
ok(G.capacidadeDia('2026-11-18', p, { dias: [1, 2, 4] }) === 0, 'corte e vinco não opera na quarta');
ok(G.capacidadeDia('2026-11-19', p, { dias: [1, 2, 4] }) === 508, 'corte e vinco opera na quinta');

// Rotas e caminhões (exceção da semana: Capital na quarta 18/11, Interior na quinta 19/11)
ok(G.rota({ localidadeEntrega: 'Porto Alto' }) === 'CAPITAL', 'Porto Alto = CAPITAL');
ok(G.rota({ localidadeEntrega: 'Serra Branca' }) === 'INTERIOR', 'Serra Branca = Interior');
ok(G.rota({ localidadeEntrega: 'Cidade Sede' }) === 'CENTRO', 'Cidade sede');
// A data da planilha é a SAÍDA do caminhão: pronto no dia útil anterior.
let z = G.prazoOF({ localidadeEntrega: 'Capital', prazoEntrega: '2026-11-18' }, p, '2026-11-17');
ok(z.saida === '2026-11-18' && z.prontoAte === '2026-11-17' && !z.aviso, 'Capital sai 18 → pronto 17');
z = G.prazoOF({ localidadeEntrega: 'Cidade Sede', prazoEntrega: '2026-11-23' }, p, '2026-11-17');
ok(z.prontoAte === '2026-11-19', 'Cidade sede sai seg 23 → pronto qui 19 (sexta 20 feriado)');
z = G.prazoOF({ localidadeEntrega: 'Rio Claro', prazoEntrega: '2026-11-24' }, p, '2026-11-17');
ok(
  z.aviso.includes('não é dia de caminhão') && z.prontoAte === '2026-11-23',
  'Interior na terça: avisa, mas mantém a data da planilha'
);
z = G.prazoOF({ localidadeEntrega: 'Porto Alto', prazoEntrega: '2026-11-10' }, p, '2026-11-17');
ok(z.atrasada && z.saida === '2026-11-18', 'saída vencida → próximo caminhão da rota');
z = G.prazoOF({ localidadeEntrega: 'Lagoa Azul' }, p, '2026-11-17');
ok(z.saida === '2026-11-18' && z.estimada, 'sem data → próximo caminhão');

// Máquinas e roteiro
const maqs = [
  ['RISC-02', 'Riscadeira'],
  ['RISC-03', 'Riscadeira'],
  ['RISC-01', 'Riscadeira'],
  ['IMP-02', 'Flexoslotter'],
  ['IMP-01', 'Flexoslotter'],
  ['IMP-03', 'Flexoslotter'],
  ['CV-01', 'Corte e Vinco Plana'],
  ['COL-01', 'Coladeira/Dobradeira'],
].map(([codigo, tipo]) => G.paramMaquina({ id: 'm' + codigo, codigo, nome: codigo, tipo, status: 'ATIVA' }, p));
const xy = maqs.find((x) => x.codigo === 'IMP-02');
ok(xy.rot === 'Flexo XY' && xy.vel === 2150 && xy.setup === 25, 'XY: velocidade medida e setup padrão 25');
ok(
  G.paramMaquina({ id: 'z', codigo: 'IMP-02', tipo: 'Flexoslotter' }, { ...p, maquinas: { 'IMP-02': { setup: 30 } } })
    .setup === 30,
  'setup próprio da máquina tem prioridade'
);
ok(
  G.paramMaquina({ id: 'z', codigo: 'IMP-02', tipo: 'Flexoslotter' }, { ...p, setupPadrao: 20 }).setup === 20,
  'setup padrão alterável'
);
let r = G.roteiro(
  { produto: 'CX.SIGMA Nº05 MASCARA / 280 x 188 x 115 / B2E40', qtdSolicitada: 1000, qtdProduzida: 0 },
  maqs
);
ok(r.map((e) => e.cls).join() === 'ris,flexo,col', 'caixa: riscador › flexo › coladeira');
ok(r[1].opcoes[0] === 'IMP-02' && !r[1].opcoes.includes('IMP-03'), 'caixa pequena vai na XY, nunca na Antiga');
r = G.roteiro({ produto: 'CX.GRANDE 730 x 590 x 430/ B2E40', qtdSolicitada: 150 }, maqs);
ok(r[1].opcoes.join() === 'IMP-03' || r[1].ppc === 2, 'caixa grande: Antiga ou 2 partes');
r = G.roteiro({ produto: 'CX.TOP ALTO TAMPO 1260 x 725 / FUNDO 890 x 1015 / KRAFT', qtdSolicitada: 1000 }, maqs);
ok(r.map((e) => e.cls).join() === 'ris,cv' && r[0].qtd === 2000, 'tampo + fundo: riscador e corte e vinco, 2 peças');
r = G.roteiro({ produto: 'CX.LOJA VIRTUAL CAMISETAS XPP 660 x 640/ B2E40', qtdSolicitada: 300 }, maqs);
ok(r.map((e) => e.cls).join() === 'flexo,cv', 'plano: flexo › corte e vinco');

// Roteiro escolhido pelo PCP: qualquer etapa, ordem fixa riscador(1) › impressão(2) › corte e vinco(3) › colagem(4)
r = G.roteiro({ produto: 'CX.OMEGA CASA NOVA 12UN DIVISÓRIA', qtdSolicitada: 600 }, maqs);
ok(r.map((e) => e.cls + e.ordem).join() === 'ris1', 'divisória sugerida: só riscador');
r = G.roteiro(
  { produto: 'CX.OMEGA CASA NOVA 12UN DIVISÓRIA', qtdSolicitada: 600, roteiroManual: ['col', 'flexo'] },
  maqs
);
ok(
  r.map((e) => e.cls + e.ordem).join() === 'flexo2,col4' && r.every((e) => e.qtd === 600 && e.opcoes.length),
  'roteiro manual em ordem de fluxo, com máquinas e quantidade'
);

// Peso: OF cadastrada tem prioridade; sem peso, estimativa
ok(Math.abs(G.pesoUnit({ qtdSolicitada: 2000, pesoPedidoKg: 271 }).kg - 0.1355) < 1e-6, 'peso da OF');
const est = G.pesoUnit({ produto: 'CX 307 x 208 x 164 / B2E40', qtdSolicitada: 100 });
ok(est.fonte === 'estimado' && est.kg > 0.1 && est.kg < 0.16, 'peso estimado plausível: ' + est.kg);

// Linha do tempo: setup ÷ fator, mesmo cliente × 0,6, horários
const tl = G.linhaDoTempo(
  [
    { id: 'a', sequencia: 1, cliente: 'SIGMA', qtd: 1000 },
    { id: 'b', sequencia: 2, cliente: 'SIGMA', qtd: 1000 },
  ],
  xy,
  '2026-11-17',
  p
);
ok(Math.abs(tl[0].setupCalc - 25) < 0.01, 'setup 25 min (sem fator)');
ok(Math.abs(tl[1].setupCalc - 15) < 0.01 && tl[1].mesmoCliente, 'mesmo cliente: 25 × 0,6 = 15');
ok(tl[0].hIni === '07:30', 'primeira começa 07:30');

// Sugestão respeita ordem das etapas e não começa a flexo antes do riscador
const o = { id: 'o1', numeroOF: '1', cliente: 'X', produto: 'CX 280 x 188 x 115 / B2E40', qtdSolicitada: 1000 };
const et = G.roteiro(o, maqs);
const s = G.sugerir([{ o, etapas: et }], [], maqs, p, '2026-11-17', 5);
ok(s.novos.length === 3 && s.novos.every((c) => c.data === '2026-11-17'), 'três etapas no mesmo dia');
const q = G.quadroDoDia(
    s.novos.map((c, i) => ({ ...c, id: 'c' + i })),
    maqs,
    '2026-11-17',
    p
  ),
  all = [...q.values()].flat();
const ini = (k) => all.find((c) => c.ordemEtapa === k).ini;
ok(ini(2) > ini(1) && ini(4) > ini(2), 'flexo depois do riscador, coladeira depois da flexo');

// Exceção do caminhão à tarde: terminar até 12:00 do dia da saída é aceito (aviso); depois disso é atraso.
const pzx = { saida: '2026-11-18', prontoAte: '2026-11-17' };
ok(G.minutoUtil('12:00', p.turno) === 260, '12:00 = minuto útil 260');
ok(G.situacaoPrazo(pzx, '2026-11-17', 500, p) === 'ok', 'pronta no dia anterior = ok');
ok(G.situacaoPrazo(pzx, '2026-11-18', 200, p) === 'manha', 'pronta 11:00 do dia da saída = manhã');
ok(G.situacaoPrazo(pzx, '2026-11-18', 300, p) === 'atraso', 'pronta 14:10 do dia da saída = atraso');
ok(G.situacaoPrazo(pzx, '2026-11-19', 10, p) === 'atraso', 'depois da saída = atraso');

// Hoje: o que já foi feito não ocupa tempo e o restante começa a partir de agora; manhã/tarde
const tlh = G.linhaDoTempo(
  [
    { id: 'f', sequencia: 1, cliente: 'A', qtd: 1000, concluido: true },
    { id: 'g', sequencia: 2, cliente: 'B', qtd: 1000 },
  ],
  xy,
  '2026-11-18',
  p,
  null,
  G.minutoUtil('10:00', p.turno)
);
ok(
  tlh[0].hIni === '' && tlh[1].hIni === '10:00' && tlh[1].periodo === 'manha',
  'feito não ocupa tempo; pendente começa às 10:00 (manhã)'
);
const tlt = G.linhaDoTempo(
  [{ id: 'h', sequencia: 1, cliente: 'B', qtd: 100 }],
  xy,
  '2026-11-18',
  p,
  null,
  G.minutoUtil('14:00', p.turno)
);
ok(tlt[0].periodo === 'tarde' && tlt[0].hIni === '14:00', 'depois do almoço = tarde');

// Corte e vinco: setup 20 sem fator, 800 cx/h em peça pequena e 600 em peça grande
const cv = maqs.find((x) => x.codigo === 'CV-01');
ok(
  cv.setup === 25 && G.velocidade(cv, { areaM2: 0.2 }) === 800 && G.velocidade(cv, { areaM2: 1.3 }) === 600,
  'CV 600–800 pelo tamanho'
);
const tcv = G.linhaDoTempo([{ id: 'v', sequencia: 1, cliente: 'Y', qtd: 800, areaM2: 0.2 }], cv, '2026-11-19', p);
ok(
  Math.abs(tcv[0].setupCalc - 25) < 0.01 && Math.abs(tcv[0].prodMin - 60) < 0.01,
  'CV: 25 min setup + 800 peças em 60 min'
);

// Excel: gera um pacote zip válido (assinatura PK)
const wb = P.fichaXlsx.workbook([{ nome: 'Teste', linhas: [{ cells: [{ v: 'a' }, { v: 1 }, { f: 'SUM(B1:B1)' }] }] }]);
ok(wb.p && wb.p[0][0] === 0x50 && wb.p[0][1] === 0x4b, 'xlsx começa com PK');
console.log(`${n}/${n} verificações da programação aprovadas`);
