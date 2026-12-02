/* Rodar: node testes/testes_indicadores.js */
const vm = require('vm'),
  fs = require('fs'),
  path = require('path'),
  assert = require('assert');
const root = path.join(__dirname, '..');
const state = {};
const sandbox = {
  console,
  Date,
  Math,
  JSON,
  Map,
  Set,
  String,
  Number,
  Array,
  Object,
  isNaN,
  isFinite,
  Promise,
  Error,
  RegExp,
  localStorage: {
    getItem: (k) => state[k] ?? null,
    setItem: (k, v) => (state[k] = String(v)),
    removeItem: (k) => delete state[k],
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of [
  'js/core/util.js',
  'js/core/schema.js',
  'js/core/rules.js',
  'js/core/relacao.js',
  'js/services/storage.js',
  'js/services/history.js',
  'js/services/repository.js',
  'js/services/machine-actions.js',
  'js/services/migrations.js',
  'js/services/excel.js',
  'js/data/seed.js',
  'js/services/painel.js',
  'js/services/indicadores.js',
])
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox, { filename: f });
const P = sandbox.PCP,
  I = P.indicadores;
let total = 0;
const ok = (expr, why) => {
  assert(expr, why);
  total++;
  console.log('OK', why);
};
(async () => {
  await P.seed.ensure();
  const maquinas = await P.repo('maquinas').list();
  const a = maquinas[0],
    b = maquinas[1];
  const base = { maquinaId: a.id, unidade: 'Caixas', operacao: 'Impressão', informadoPor: 'PCP' };
  const data = [
    { ...base, data: '2026-10-12', quantidade: 100 },
    { ...base, data: '2026-10-13', quantidade: 120 },
    { ...base, data: '2026-10-14', quantidade: 0, observacao: 'Manutenção' },
    { ...base, data: '2026-10-15', quantidade: 150 },
    { maquinaId: b.id, unidade: 'Chapas', data: '2026-10-15', quantidade: 2000 },
  ];
  const entries = [];
  for (const v of data) entries.push(await P.repo('producao').create(v));
  const metas = [];
  metas.push(
    await P.repo('metasMaquinas').create({
      maquinaId: a.id,
      inicioVigencia: '2026-10-13',
      metaDia: 200,
      unidade: 'Caixas',
      diasSemana: [1, 2, 3, 4, 5],
    })
  );
  ok(I.diaValido('2026-10-15') && !I.diaValido('2026-02-30'), 'Datas calendário válidas e impossíveis distinguidas');
  ok(I.diaDelta('2026-10-01', -1) === '2026-09-30', 'Diferença de datas atravessa mês');
  ok(I.dias('2026-09-28', '2026-10-02').length === 5, 'Intervalos são inclusivos');
  ok(I.metaAplicavel(metas, a.id, '2026-10-12') === null, 'Meta não atua antes da vigência');
  ok(I.metaAplicavel(metas, a.id, '2026-10-17') === null, 'Sem meta em sábado não programado');
  ok(I.metaAplicavel(metas, a.id, '2026-10-15').metaDia === 200, 'Meta aplicada em dia selecionado');
  ok(
    I.validarRegistro({ ...base, data: '2026-10-15', quantidade: -2 }, maquinas, metas).some((x) =>
      /Quantidade/.test(x)
    ),
    'Quantidade negativa rejeitada'
  );
  ok(
    I.validarRegistro({ ...base, data: '2026-10-15', quantidade: 0, observacao: '' }, maquinas, metas).some((x) =>
      /zero/.test(x)
    ),
    'Zero exige justificativa'
  );
  ok(
    I.validarRegistro({ ...base, data: '2026-10-15', quantidade: 80, unidade: 'Chapas' }, maquinas, metas).some((x) =>
      /unidade/.test(x)
    ),
    'Unidade conflitante com meta rejeitada'
  );
  ok(
    I.validarMeta(
      { maquinaId: a.id, inicioVigencia: '2026-10-15', metaDia: 220, unidade: 'Caixas', diasSemana: [] },
      maquinas,
      metas
    ).some((x) => /dia da semana/.test(x)),
    'Meta exige jornada explícita'
  );
  const r = I.analizar({ inicio: '2026-10-13', fim: '2026-10-15', maquinaId: a.id }, maquinas, entries, metas);
  const t = r.totais[0];
  ok(t.total === 270 && t.diasApontados === 3, 'Soma exata de 120+0+150');
  ok(
    t.anterior === 100 && t.diasAnterior === 1,
    'Período anterior equivalente usa 3 dias, mas só conta dias com registro'
  );
  ok(t.variacaoPeriodo === 170, 'Variação percentual do período anterior é 170%');
  ok(
    t.metaComparavel === 600 && t.realComparavel === 270 && t.atingimento === 45,
    'Meta e percentual sobre dias comparáveis'
  );
  ok(r.diarios.find((x) => x.data === '2026-10-14').quantidade === 0, 'Dia com zero é dado real');
  const empty = I.analizar({ inicio: '2026-10-16', fim: '2026-10-17', maquinaId: a.id }, maquinas, entries, metas);
  ok(empty.diarios[0].quantidade === null && empty.totais[0].total === null, 'Dia sem apontamento não vira zero');
  ok(
    r.diarios.find((x) => x.data === '2026-10-15').variacaoDia === null,
    'Divisão por zero (dia anterior) não inventa variação'
  );
  ok(r.diarios.find((x) => x.data === '2026-10-14').variacaoDia === -100, 'Zero real após produção positiva é -100%');
  const both = I.analizar({ inicio: '2026-10-15', fim: '2026-10-15' }, maquinas, entries, metas);
  ok(
    both.totais.find((x) => x.maquinaId === a.id).total === 150 &&
      both.totais.find((x) => x.maquinaId === b.id).total === 2000,
    'Não mistura Caixas e Chapas'
  );
  ok(
    I.csvDetalhe(r).includes('Sem apontamento') === false && I.csvDetalhe(empty).includes('Sem apontamento'),
    'CSV distingue sem registro'
  );
  ok(
    I.csvResumo(r).startsWith('\uFEFF') && I.csvResumo(r).includes('Máquina'),
    'Exportação CSV UTF-8 BOM com cabeçalho'
  );
  const round = await P.storage.dump();
  ok(round.metasMaquinas.length === 1 && round.producao.length === 5, 'Metas e apontamentos entram no backup JSON');
  const correction = await P.repo('producao').update(
    entries[0].id,
    { quantidade: 90 },
    { acao: 'corrigido', motivo: 'Conferência' }
  );
  ok(
    correction.quantidade === 90 && (await P.repo('historico').list()).some((x) => x.acao === 'corrigido'),
    'Correções registram histórico'
  );
  await P.repo('producao').update(
    entries[0].id,
    { ativo: false },
    { acao: 'desconsiderado', motivo: 'Erro de lançamento' }
  );
  ok(
    (await P.repo('producao').list()).length === 4 && (await P.repo('producao').list({ inativos: true })).length === 5,
    'Remoção é lógica e preserva histórico'
  );
  const many = I.analizar({ inicio: '2026-01-01', fim: '2026-10-15', maquinaId: a.id }, maquinas, entries, metas);
  ok(many.mensais.length === 10, 'Relatório abrange dez meses, mesmo sem registros');
  const synthetic = [
    ...entries,
    { ...base, data: '2026-09-10', quantidade: 100 },
    { ...base, data: '2026-10-20', quantidade: 150 },
  ];
  const mm = I.analizar({ inicio: '2026-09-01', fim: '2026-10-31', maquinaId: a.id }, maquinas, synthetic, metas);
  const oct = mm.mensais.find((x) => x.mes === '2026-10' && x.codigo === a.codigo);
  const sep = mm.mensais.find((x) => x.mes === '2026-09' && x.codigo === a.codigo);
  ok(sep.total === 100 && oct.total === 520, 'Totais mensais usam cada apontamento sem extrapolar');
  ok(oct.variacaoMes === 420 && oct.comparacaoParcial, 'Comparação mensal sinaliza períodos com dias sem apontamento');
  ok(I.csvResumo(r).includes('170'), 'CSV mantém percentual numérico de variação');
  await P.storage.restore({ ...round, producao: undefined, metasMaquinas: undefined });
  ok(
    (await P.repo('producao').list()).length === 0 && (await P.repo('metasMaquinas').list()).length === 0,
    'Backup antigo restaura sem carregar coleções inexistentes no arquivo'
  );
  console.log(`\n${total}/${total} verificações dos indicadores aprovadas`);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
