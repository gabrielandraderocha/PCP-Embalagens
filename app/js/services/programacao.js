/* Programação diária: parâmetros, roteiro sugerido, tempos pelo turno, rotas/caminhões e sugestão automática.
   Não grava nada sozinho: o módulo da tela decide o que salvar. Velocidades vêm do histórico; setup padrão 25 min (definido pela fábrica)
   do MDMBox (jun–nov/2026) e podem ser trocados na tela Programação › Parâmetros. */
(function () {
  const P = window.PCP,
    U = P.util,
    norm = U.norm;
  const CFG = 'programacao.parametros';

  // Máquinas conhecidas da fábrica (código interno do PCP → papel na programação).
  // Correspondência confirmada pela relação oficial: IMP-01 = FLEXO 1830x600 (Pequena), IMP-02 = FLEXO XY (XY),
  // IMP-03 = FLEXO 2300x1200 (Antiga), RISC-01 = Riscador principal, RISC-02 = Riscador 1, RISC-03 = Riscador 2, CV-01 = CORTADORA 2500.
  const MAQ_PADRAO = {
    'RISC-02': { rot: 'Riscador 1', cls: 'ris', vel: 1600, op: 'Operador A', ordem: 1 },
    'RISC-03': { rot: 'Riscador 2', cls: 'ris', vel: 1140, op: 'Operador B', ordem: 2 },
    'RISC-01': { rot: 'Riscador principal', cls: 'ris', vel: 1280, op: 'Operador C', ordem: 3 },
    'IMP-02': {
      rot: 'Flexo XY',
      cls: 'flexo',
      vel: 2150,
      op: 'Operador D / Operador E',
      comp: 1970,
      largMin: 280,
      largMax: 840,
      ordem: 4,
    },
    'IMP-01': {
      rot: 'Flexo Pequena',
      cls: 'flexo',
      vel: 2000,
      op: 'Operador F / Operador G',
      comp: 1830,
      largMin: 170,
      largMax: 700,
      ordem: 5,
    },
    'IMP-03': {
      rot: 'Flexo Antiga',
      cls: 'flexo',
      vel: 520,
      op: 'Operador E / Operador H',
      comp: 2190,
      largMin: 360,
      largMax: 1240,
      ordem: 6,
      soGrande: true,
    },
    'CV-01': {
      rot: 'Corte e Vinco',
      cls: 'cv',
      vel: 700,
      velMin: 600,
      velMax: 800,
      semFator: true,
      op: 'Operador do corte e vinco',
      dias: [1, 2, 4],
      ordem: 7,
    },
    'COL-01': { rot: 'Coladeira', cls: 'col', vel: 2290, op: 'Operador H', ordem: 8 },
    'COL-MANUAL-01': { rot: 'Colagem manual', cls: 'col', vel: 300, op: '', ordem: 9, reserva: true },
  };
  const ETAPA_DA_CLASSE = {
    ris: ['RISCAGEM', 'Riscagem'],
    flexo: ['IMPRESSAO', 'Impressão'],
    cv: ['CORTE_VINCO', 'Corte e vinco'],
    col: ['COLAGEM_DOBRAGEM', 'Colagem'],
  };
  // Ordem fixa das etapas no fluxo (não muda quando o roteiro da OF é alterado): riscador › impressão › corte e vinco › colagem.
  const ORDEM_CLASSE = { ris: 1, flexo: 2, cv: 3, col: 4 },
    CLASSES = ['ris', 'flexo', 'cv', 'col'];
  const CLASSE_DA_OPERACAO = {
    RISCAGEM: 'ris',
    IMPRESSAO: 'flexo',
    CORTE_VINCO: 'cv',
    CORTE: 'cv',
    VINCO: 'cv',
    COLAGEM_DOBRAGEM: 'col',
  };
  const CLASSE_DO_TIPO = {
    flexo: 'flexo',
    riscadeira: 'ris',
    cvplana: 'cv',
    coladeira: 'col',
    'coladeira-manual': 'col',
  };

  const ROTAS = {
    CENTRO: 'Cidade sede e arredores',
    CAPITAL: 'Capital e região metropolitana',
    INTERIOR: 'Interior',
    OUTRA: 'Outras regiões',
    RETIRA: 'Cliente retira',
    '': 'Sem localidade',
  };
  // Cidades fictícias de exemplo: ajuste para as cidades atendidas pela sua fábrica.
  const CIDADES = {
    CENTRO: ['cidade sede', 'vila nova', 'santa rita', 'bom jardim', 'sao jose do norte'],
    CAPITAL: ['capital', 'porto alto', 'lagoa azul', 'campo verde', 'aguas claras', 'nova esperanca'],
    INTERIOR: ['serra branca', 'rio claro', 'pedra lisa', 'vale do sol', 'alto alegre', 'boa vista do sul'],
  };
  const GRAMATURA = { B: 0.34, BC: 0.6, C: 0.4, KRAFT: 0.344, BRANCO: 0.367, ECOLINE: 0.34 };

  const PADRAO = {
    turno: {
      inicio: '07:30',
      fim: '17:48',
      almocoInicio: '12:00',
      almocoFim: '13:30',
      pausas: [
        ['09:00', '09:10'],
        ['15:00', '15:10'],
      ],
    },
    // Setup padrão (min) para todas as máquinas sem valor próprio. Alterável na tela (Parâmetros ou no topo de cada coluna).
    setupPadrao: 25,
    fator: 1.2,
    mesmoCliente: 0.6,
    // Objetivo: tudo pronto no dia útil anterior à saída. Exceção aceita: caminhão à tarde, OF terminada até este horário do próprio dia.
    limiteManha: '12:00',
    diasTrabalho: [1, 2, 3, 4, 5],
    caminhoes: { 1: ['CENTRO'], 2: ['CAPITAL'], 3: ['INTERIOR'], 4: ['CAPITAL'], 5: ['CENTRO'] },
    // Exceções de exemplo para a semana de 16 a 20/11/2026 (podem ser apagadas na tela de parâmetros).
    excecoes: { '2026-11-17': [], '2026-11-18': ['CAPITAL'], '2026-11-19': ['INTERIOR'], '2026-11-20': [] },
    feriados: ['2026-11-20', '2026-12-25', '2027-01-01'],
    maquinas: {},
  };

  const hm = (s) => {
    const m = String(s || '').match(/^(\d{1,2}):(\d{2})$/);
    return m ? +m[1] * 60 + +m[2] : null;
  };
  const hhmm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(Math.round(n % 60)).padStart(2, '0')}`;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const dow = (iso) => new Date(iso + 'T12:00:00').getDay();
  const addDays = (iso, n) => {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return U.isoDate(d);
  };
  const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const diaCurto = (iso) => (iso ? `${DIAS[dow(iso)]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
  const DIAS_LONGOS = [
    'Domingo',
    'Segunda-feira',
    'Terça-feira',
    'Quarta-feira',
    'Quinta-feira',
    'Sexta-feira',
    'Sábado',
  ];
  const diaLongo = (iso) => (iso ? `${DIAS_LONGOS[dow(iso)]}, ${U.fmtDate(iso)}` : '');

  // ---------- parâmetros ----------
  async function lerParametros() {
    const cfg = (await P.storage.load('config')).find((c) => c.chave === CFG && c.ativo !== false);
    const p = { ...clone(PADRAO), ...(cfg ? clone(cfg.valor) : {}) };
    p.turno = { ...PADRAO.turno, ...(p.turno || {}) };
    p.maquinas = { ...(p.maquinas || {}) };
    // Correções de versões anteriores: almoço era 11:30–13:00 (correto: 12:00–13:30); corte e vinco era 45 min / 600 cx/h.
    if (p.turno.almocoInicio === '11:30' && p.turno.almocoFim === '13:00') {
      p.turno.almocoInicio = '12:00';
      p.turno.almocoFim = '13:30';
    }
    const cv = p.maquinas['CV-01'];
    if (cv && +cv.setup === 45 && +cv.vel === 600) {
      delete cv.setup;
      delete cv.vel;
    }
    // Setups antigos gravados pela versão 1 (valores medidos) dão lugar ao padrão de 25 min definido pela fábrica.
    if (!p.setupRevisado) {
      const velhos = {
        'RISC-02': 42,
        'RISC-03': 38,
        'RISC-01': 52,
        'IMP-02': 36,
        'IMP-01': 41,
        'IMP-03': 36,
        'CV-01': 20,
        'COL-01': 22,
        'COL-MANUAL-01': 10,
      };
      for (const [c, v] of Object.entries(velhos))
        if (p.maquinas[c] && +p.maquinas[c].setup === v) delete p.maquinas[c].setup;
      p.setupRevisado = true;
      if (cfg) p._salvar = true;
    }
    if (!(+p.setupPadrao >= 0)) p.setupPadrao = 25;
    return p;
  }
  async function salvarParametros(p, motivo = 'Parâmetros da programação alterados') {
    p = clone(p);
    delete p._salvar;
    const repo = P.repo('config'),
      atual = (await repo.list()).find((c) => c.chave === CFG);
    if (atual) return repo.update(atual.id, { valor: clone(p) }, { motivo });
    return repo.create({ chave: CFG, valor: clone(p) }, { motivo });
  }
  // Parâmetro efetivo de uma máquina: o que foi gravado na programação → cadastro da máquina → medido no MDMBox.
  function paramMaquina(m, p) {
    const base = MAQ_PADRAO[m.codigo] || {},
      salvo = (p.maquinas || {})[m.codigo] || {};
    const cls = base.cls || CLASSE_DO_TIPO[P.rules.classeMaquina(m)] || '';
    const num = (v) => (v == null || v === '' || !isFinite(+v) ? null : +v);
    const r = {
      codigo: m.codigo,
      id: m.id,
      nome: m.nome,
      cls,
      rot: salvo.rot || base.rot || m.nome,
      setup: num(salvo.setup) ?? num(p.setupPadrao) ?? 25,
      setupProprio: num(salvo.setup) != null,
      vel: num(salvo.vel) ?? num(m.capacidadeHora) ?? base.vel ?? null,
      op: salvo.op ?? (m.operadorResponsavel || base.op || ''),
      comp: num(salvo.comp) ?? num(m.puxadaMaxMm) ?? base.comp ?? null,
      largMin: num(salvo.largMin) ?? base.largMin ?? null,
      largMax: num(salvo.largMax) ?? num(m.larguraUtilMm) ?? base.largMax ?? null,
      dias: salvo.dias || base.dias || null,
      velMin: base.velMin || null,
      velMax: base.velMax || null,
      semFator: !!base.semFator,
      soGrande: salvo.soGrande ?? base.soGrande ?? false,
      ordem: base.ordem || 50,
      reserva: !!base.reserva || !!m.reserva,
      mostrar: salvo.mostrar ?? !!cls,
    };
    r.fonte =
      num(salvo.vel) != null
        ? 'parâmetros da programação'
        : num(m.capacidadeHora) != null
          ? 'cadastro da máquina'
          : base.vel
            ? 'medido no MDMBox (jun–nov)'
            : 'não configurado';
    return r;
  }
  function maquinasDaProgramacao(maquinas, p) {
    return maquinas
      .filter((m) => m.ativo !== false && m.codigo !== 'ACAB-01')
      .map((m) => ({ m, x: paramMaquina(m, p) }))
      .filter(
        ({ m, x }) => x.mostrar && x.cls && (P.rules.disponivelParaProgramar(m) || m.status === 'RESERVA_ATIVADA')
      )
      .map(({ x }) => x)
      .sort((a, b) => a.ordem - b.ordem || a.codigo.localeCompare(b.codigo));
  }

  // ---------- turno ----------
  function janelas(t) {
    const ini = hm(t.inicio),
      fim = hm(t.fim),
      cortes = [[hm(t.almocoInicio), hm(t.almocoFim)], ...(t.pausas || []).map(([a, b]) => [hm(a), hm(b)])]
        .filter(([a, b]) => a != null && b != null && b > a)
        .sort((x, y) => x[0] - y[0]);
    const out = [];
    let cur = ini;
    for (const [a, b] of cortes) {
      if (a > cur) out.push([cur, Math.min(a, fim)]);
      cur = Math.max(cur, b);
    }
    if (fim > cur) out.push([cur, fim]);
    return out;
  }
  // Relógio (HH:MM) → minuto útil do turno (quanto de trabalho cabe antes desse horário).
  function minutoUtil(h, t) {
    const m = hm(h);
    if (m == null) return 0;
    return janelas(t).reduce((s, [a, b]) => s + Math.max(0, Math.min(b, m) - a), 0);
  }
  // Situação da OF em relação ao prazo, pela última etapa (dia + minuto em que termina).
  //  ok = pronta até o dia útil anterior · manha = termina no dia da saída até o limite da manhã (caminhão à tarde) · atraso = depois disso.
  function situacaoPrazo(pz, dia, fimMin, p) {
    if (!pz || !pz.prontoAte || !dia) return 'ok';
    if (dia <= pz.prontoAte) return 'ok';
    if (dia === pz.saida && fimMin != null && fimMin <= minutoUtil(p.limiteManha || '12:00', p.turno) + 0.5)
      return 'manha';
    return 'atraso';
  }
  const minutosUteis = (t) => janelas(t).reduce((s, [a, b]) => s + b - a, 0);
  // Minuto útil (0 = início do turno) → relógio, pulando pausas e almoço. "fim" = true devolve o fim do bloco anterior quando cai na borda.
  function relogio(min, t, fim = false) {
    const J = janelas(t);
    let r = min;
    for (let i = 0; i < J.length; i++) {
      const [a, b] = J[i],
        len = b - a;
      if (r < len || (fim && r === len) || i === J.length - 1) return hhmm(a + Math.max(0, r));
      r -= len;
    }
    return '';
  }
  function capacidadeDia(iso, p, mq) {
    if (!iso) return 0;
    if ((p.feriados || []).includes(iso)) return 0;
    if (!(p.diasTrabalho || [1, 2, 3, 4, 5]).includes(dow(iso))) return 0;
    if (mq && mq.dias && !mq.dias.includes(dow(iso))) return 0;
    return minutosUteis(p.turno);
  }
  const diaUtil = (iso, p) =>
    !(p.feriados || []).includes(iso) && (p.diasTrabalho || [1, 2, 3, 4, 5]).includes(dow(iso));
  function proximoDiaUtil(iso, p, passo = 1) {
    let d = iso;
    for (let i = 0; i < 30; i++) {
      d = addDays(d, passo);
      if (diaUtil(d, p)) return d;
    }
    return d;
  }

  // ---------- rotas ----------
  function rota(o) {
    const s = norm(o.localidadeEntrega || ''),
      obs = norm([o.situacaoInformada, o.observacoes, o.situacaoEntrega].join(' '));
    if (/retira/.test(s) || /retira/.test(obs)) return 'RETIRA';
    if (!s) return '';
    for (const [k, list] of Object.entries(CIDADES)) if (list.some((c) => s.includes(c))) return k;
    return 'OUTRA';
  }
  const caminhoesDoDia = (iso, p) =>
    Object.prototype.hasOwnProperty.call(p.excecoes || {}, iso)
      ? p.excecoes[iso]
      : (p.feriados || []).includes(iso)
        ? []
        : (p.caminhoes || {})[dow(iso)] || [];
  // Primeiro caminhão da rota em data > "depois" (ou >= quando inclusive).
  function proximoCaminhao(r, depois, p, inclusive = false) {
    if (!r || r === 'OUTRA' || r === 'RETIRA') return null;
    let d = inclusive ? addDays(depois, -1) : depois;
    for (let i = 0; i < 45; i++) {
      d = addDays(d, 1);
      if (caminhoesDoDia(d, p).includes(r)) return d;
    }
    return null;
  }
  // Caminhão-alvo da OF: o primeiro depois da data em que ela deve ficar pronta (prazo da planilha). Sem prazo: o próximo a partir de hoje.
  function caminhaoAlvo(o, p, hoje = U.today()) {
    const r = rota(o),
      meta = o.prazoEntrega || hoje;
    return proximoCaminhao(r, meta < hoje ? addDays(hoje, -1) : meta, p);
  }

  // Prazo da OF: a data da planilha é a SAÍDA prevista do caminhão. A produção tem que estar pronta no dia útil anterior.
  // Prazo vencido → próximo caminhão da rota a partir de hoje (marcado como atrasada). Sem prazo → próximo caminhão da rota.
  function prazoOF(o, p, hoje = U.today()) {
    const r = rota(o);
    let saida = o.prazoEntrega || null,
      atrasada = false,
      aviso = '',
      estimada = false;
    if (saida && saida < hoje) {
      atrasada = true;
      saida = proximoCaminhao(r, addDays(hoje, -1), p) || (diaUtil(hoje, p) ? hoje : proximoDiaUtil(hoje, p));
    }
    if (!saida) {
      saida = proximoCaminhao(r, addDays(hoje, -1), p);
      estimada = !!saida;
    }
    if (
      saida &&
      !atrasada &&
      !estimada &&
      ['CENTRO', 'CAPITAL', 'INTERIOR'].includes(r) &&
      !caminhoesDoDia(saida, p).includes(r)
    ) {
      const prox = proximoCaminhao(r, addDays(saida, -1), p);
      aviso = `${diaCurto(saida)} não é dia de caminhão de ${ROTAS[r].split(' /')[0]}${prox ? ' (o próximo é ' + diaCurto(prox) + ')' : ''}`;
    }
    const prontoAte = saida ? proximoDiaUtil(saida, p, -1) : null;
    return { rota: r, saida, prontoAte, atrasada, estimada, aviso };
  }

  // ---------- produto: medidas, onda, peso ----------
  function medidas(prod) {
    const q = String(prod || '').toUpperCase(),
      m = [...q.matchAll(/(\d{2,4})\s*[X×]\s*(\d{2,4})(?:\s*[X×]\s*(\d{2,4}))?/g)];
    if (!m.length) return null;
    const t = m.filter((x) => x[3]);
    if (t.length) return t[t.length - 1].slice(1, 4).map(Number);
    return m[m.length - 1].slice(1, 3).map(Number);
  }
  function onda(prod) {
    const p = String(prod || '').toUpperCase();
    if (/\/\s*BC\b|ONDA DUPLA|\bBC\d/.test(p)) return 'BC';
    if (p.includes('ECOLINE')) return 'ECOLINE';
    if (p.includes('KRAFT')) return 'KRAFT';
    if (p.includes('BRANCO')) return 'BRANCO';
    if (/ONDA C\b|\bC\d{2}\b/.test(p)) return 'C';
    return 'B';
  }
  function chapa(o) {
    const d = medidas(o.produto);
    if (o.larguraChapaMm && o.comprimentoChapaMm)
      return {
        L: Math.max(o.larguraChapaMm, o.comprimentoChapaMm),
        W: Math.min(o.larguraChapaMm, o.comprimentoChapaMm),
        partes: o.tipoFabricacao === 'DUAS_BANDAS' ? 2 : 1,
        tipo: 'cad',
      };
    if (!d) return null;
    if (d.length === 3) {
      const [L, W, H] = d;
      let Lb = 2 * L + 2 * W + 40,
        partes = 1;
      if (Lb > 2190 || o.tipoFabricacao === 'DUAS_BANDAS') {
        Lb = L + W + 40;
        partes = 2;
      }
      return { L: Lb, W: W + H, partes, tipo: 'caixa' };
    }
    return { L: Math.max(d[0], d[1]), W: Math.min(d[0], d[1]), partes: 1, tipo: 'plano' };
  }
  const refPeso = () => {
    const m = new Map();
    (window.PCP_PESOS_REFERENCIA || []).forEach(
      (r) => r.unitKg > 0 && m.set(String(r.of).replace(/\D/g, ''), r.unitKg)
    );
    return m;
  };
  let _ref = null;
  // Peso unitário: cadastro da OF → referência de peso por OF → estimativa pela medida da chapa × gramatura (marcada como estimada).
  function pesoUnit(o) {
    if (P.pesoAuto) {
      const r = P.pesoAuto.resolver(o);
      return {
        kg: r.kg,
        fonte: r.codigo === 'EST' ? 'estimado' : r.automatico ? 'automático' : 'OF',
        detalhe: r.fonte,
      };
    }
    const w = P.metasPeso ? P.metasPeso.unitWeight(o) : null;
    if (w > 0) return { kg: w, fonte: 'OF' };
    _ref = _ref || refPeso();
    const r = _ref.get(String(o.numeroOF || '').replace(/\D/g, ''));
    if (r > 0) return { kg: r, fonte: 'referência' };
    const c = chapa(o);
    if (!c) return { kg: null, fonte: '' };
    const top = /TAMPO/.test(String(o.produto).toUpperCase()) ? 2 : 1;
    return { kg: ((c.L * c.W) / 1e6) * (GRAMATURA[onda(o.produto)] || 0.34) * c.partes * top, fonte: 'estimado' };
  }

  // ---------- roteiro sugerido ----------
  function cabe(x, c) {
    return c && x.comp && c.L <= x.comp && (!x.largMin || c.W >= x.largMin) && (!x.largMax || c.W <= x.largMax);
  }
  function escolherFlexo(c, maqs) {
    const fx = maqs.filter((x) => x.cls === 'flexo' && !x.reserva);
    const normais = fx.filter((x) => !x.soGrande && cabe(x, c));
    if (normais.length) return normais;
    const grandes = fx.filter((x) => cabe(x, c));
    return grandes.length ? grandes : fx.filter((x) => x.soGrande).concat(fx.filter((x) => !x.soGrande));
  }
  // Retorna [{cls, etapa, nome, qtd, ppc, opcoes:[codigos], nota, areaM2}] em ordem de fluxo.
  // Roteiro efetivo: o escolhido pelo PCP (o.roteiroManual = ['ris','flexo',...]) ou o sugerido pela medida/etapas.
  function roteiro(o, maqs) {
    const c = chapa(o),
      a = c ? (c.L * c.W) / 1e6 : null,
      auto = roteiroBase(o, maqs),
      vistos = new Set();
    let r = auto.filter((e) => !vistos.has(e.cls) && vistos.add(e.cls));
    if (Array.isArray(o.roteiroManual) && o.roteiroManual.length)
      r = o.roteiroManual
        .filter((k) => ORDEM_CLASSE[k])
        .map((k) => r.find((e) => e.cls === k) || etapaAvulsa(o, k, maqs, auto));
    return r
      .map((e) => ({
        ...e,
        ordem: ORDEM_CLASSE[e.cls],
        areaM2: a,
        manual: !!(o.roteiroManual && o.roteiroManual.length),
      }))
      .sort((x, y) => x.ordem - y.ordem);
  }
  // Etapa que não estava no roteiro sugerido (ex.: tabuleiro que o PCP decidiu imprimir).
  function etapaAvulsa(o, k, maqs, auto) {
    const rest = Math.max(0, (o.qtdSolicitada || 0) - (o.qtdProduzida || 0)),
      c = chapa(o),
      ppcBase = (auto[0] && auto[0].ppc) || (c && c.partes === 2 ? 2 : 1),
      ppc = k === 'col' ? 1 : ppcBase;
    const opcoes =
      k === 'flexo'
        ? escolherFlexo(c, maqs).map((y) => y.codigo)
        : maqs.filter((x) => x.cls === k && !x.reserva).map((x) => x.codigo);
    return {
      cls: k,
      etapa: ETAPA_DA_CLASSE[k][0],
      nome: ETAPA_DA_CLASSE[k][1],
      qtd: rest * ppc,
      ppc,
      opcoes,
      nota: '',
    };
  }
  const ordemDaEtapa = (codigoEtapa) => ORDEM_CLASSE[CLASSE_DA_OPERACAO[codigoEtapa]] || null;
  function roteiroBase(o, maqs) {
    const rest = Math.max(0, (o.qtdSolicitada || 0) - (o.qtdProduzida || 0));
    if (!rest) return [];
    const byId = new Map(maqs.map((x) => [x.id, x])),
      cod = (cls) => maqs.filter((x) => x.cls === cls && !x.reserva).map((x) => x.codigo);
    const c = chapa(o),
      prod = String(o.produto || '').toUpperCase(),
      notas = [];
    // 1) Etapas já cadastradas na OF com máquina: respeitar.
    const cad = (o.etapas || [])
      .slice()
      .sort((a, b) => (a.ordem || 0) - (b.ordem || 0))
      .map((e) => ({ e, x: byId.get(e.maquinaId), cls: CLASSE_DA_OPERACAO[e.operacao] }))
      .filter((r) => r.x || r.cls);
    const ppc = c && c.partes === 2 ? 2 : /TAMPO/.test(prod) && /FUNDO/.test(prod) ? 2 : 1;
    if (cad.length)
      return cad.map(({ e, x, cls }) => {
        const k = x ? x.cls : cls;
        return {
          cls: k,
          etapa: ETAPA_DA_CLASSE[k][0],
          nome: e.nome || ETAPA_DA_CLASSE[k][1],
          qtd: k === 'col' ? rest : rest * ppc,
          ppc: k === 'col' ? 1 : ppc,
          opcoes: x ? [x.codigo] : k === 'flexo' ? escolherFlexo(c, maqs).map((y) => y.codigo) : cod(k),
          nota: '',
        };
      });
    // 2) Sem etapas: deduz pela descrição (mesma lógica usada nas programações semanais).
    const st = (cls, qtd, opcoes, k = ppc) => ({
      cls,
      etapa: ETAPA_DA_CLASSE[cls][0],
      nome: ETAPA_DA_CLASSE[cls][1],
      qtd,
      ppc: k,
      opcoes: opcoes || cod(cls),
      nota: '',
    });
    let r;
    if (/TAMPO/.test(prod) && /FUNDO/.test(prod)) {
      r = [st('ris', rest * 2), st('cv', rest * 2)];
      notas.push('Tampo + fundo: 2 peças por jogo');
    } else if (/TABULEIRO|DIVISORIA|DIVISÓRIA|CHAPA \//.test(prod)) r = [st('ris', rest, null, 1)];
    else if (c && c.tipo !== 'plano') {
      const fx = escolherFlexo(c, maqs).map((y) => y.codigo);
      r = [st('ris', rest * ppc), st('flexo', rest * ppc, fx)];
      if (ppc === 1) r.push(st('col', rest, null, 1));
      else notas.push('Caixa em 2 partes: grampear');
    } else if (c)
      r = [
        st(
          'flexo',
          rest,
          escolherFlexo(c, maqs).map((y) => y.codigo),
          1
        ),
        st('cv', rest, null, 1),
      ];
    else {
      r = [st('ris', rest, null, 1), st('flexo', rest, cod('flexo').slice(0, 1), 1), st('col', rest, null, 1)];
      notas.push('Sem medida no produto: roteiro padrão, confira');
    }
    if (r[0]) r[0].nota = notas.join(' · ');
    return r;
  }

  // ---------- tempos ----------
  // Velocidade que depende do tamanho da peça (corte e vinco: 800 cx/h em peça pequena até 600 cx/h em peça grande).
  function velocidade(x, card) {
    if (!(x.velMin && x.velMax) || !(card.areaM2 > 0)) return x.vel;
    const t = Math.min(1, Math.max(0, (card.areaM2 - 0.25) / (1.0 - 0.25)));
    return Math.round(x.velMax - t * (x.velMax - x.velMin));
  }
  const chaveCliente = (s) =>
    norm(s)
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12);
  function duracao(card, prev, x, p) {
    const f = x.semFator ? 1 : p.fator || 1,
      mesmo = prev && chaveCliente(prev.cliente) === chaveCliente(card.cliente);
    // O fator de melhoria vale só para a velocidade; o setup é o tempo informado (máquina ou cartão), reduzido quando o cliente se repete.
    const setupBase = card.setupMin != null && card.setupMin !== '' ? +card.setupMin : (x.setup ?? 0);
    const setup = setupBase * (mesmo ? p.mesmoCliente || 1 : 1);
    const prodMin = velocidade(x, card) ? ((card.qtd || 0) / (velocidade(x, card) * f)) * 60 : 0;
    return { setup, prodMin, total: setup + prodMin, mesmo };
  }
  // cards de UMA máquina em UM dia → cada um com ini/fim (min úteis), relógio e estouro do turno.
  // minIni (opcional): Map id → minuto mais cedo em que o cartão pode começar (etapa anterior da mesma OF no mesmo dia).
  // inicio: minuto útil a partir do qual as etapas ainda não feitas podem começar (hoje = agora). Etapas feitas não ocupam tempo.
  function linhaDoTempo(cards, x, iso, p, minIni, inicio = 0) {
    const cap = capacidadeDia(iso, p, x),
      base = minutosUteis(p.turno),
      manha = minutoUtil(p.turno.almocoInicio, p.turno);
    let t = inicio || 0,
      prev = null;
    return cards
      .slice()
      .sort((a, b) => (a.sequencia || 0) - (b.sequencia || 0))
      .map((c) => {
        if (c.concluido) {
          prev = c;
          return {
            ...c,
            ini: null,
            fim: null,
            espera: 0,
            setupCalc: 0,
            prodMin: 0,
            mesmoCliente: false,
            hIni: '',
            hFim: '',
            estouro: false,
            foraDoDia: cap === 0,
            periodo: 'feito',
          };
        }
        const d = duracao(c, prev, x, p),
          espera = minIni && minIni.get(c.id) > t ? minIni.get(c.id) - t : 0,
          ini = t + espera,
          fim = ini + d.total;
        t = fim;
        prev = c;
        const periodo = ini >= manha - 0.5 ? 'tarde' : fim <= manha + 0.5 ? 'manha' : 'manha-tarde';
        return {
          ...c,
          ini,
          fim,
          espera,
          setupCalc: d.setup,
          prodMin: d.prodMin,
          mesmoCliente: d.mesmo,
          hIni: relogio(ini, p.turno),
          hFim: relogio(fim, p.turno, true),
          estouro: fim > (cap || base) + 0.5,
          foraDoDia: cap === 0,
          periodo,
        };
      });
  }
  // Minuto útil do turno neste instante (para recalcular o dia de hoje a partir de agora).
  function minutoAgora(p, d = new Date()) {
    return minutoUtil(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, p.turno);
  }
  // Quadro de um dia inteiro: cada máquina em sequência, e a etapa seguinte da mesma OF só começa depois que a anterior
  // já soltou o primeiro lote (início anterior + 25% da duração, no máximo 30 min). Retorna Map maquinaId → linha do tempo.
  function quadroDoDia(cards, maqs, iso, p, inicio = 0) {
    const doDia = cards.filter((c) => c.data === iso),
      out = new Map();
    let minIni = new Map();
    for (let k = 0; k < 6; k++) {
      for (const x of maqs)
        out.set(
          x.id,
          linhaDoTempo(
            doDia.filter((c) => c.maquinaId === x.id),
            x,
            iso,
            p,
            minIni,
            inicio
          )
        );
      const todos = [...out.values()].flat(),
        novo = new Map();
      for (const c of todos) {
        if (c.concluido) continue;
        const doOF = todos.filter((y) => y.pedidoId === c.pedidoId && y.ordemEtapa < c.ordemEtapa && !y.concluido),
          mx = Math.max(0, ...doOF.map((y) => y.ordemEtapa)),
          ant = doOF.filter((y) => y.ordemEtapa === mx);
        if (ant.length) novo.set(c.id, Math.max(...ant.map((a) => a.ini + Math.min(30, (a.fim - a.ini) * 0.25))));
      }
      if ([...novo].every(([id, v]) => Math.abs((minIni.get(id) || 0) - v) < 0.5)) break;
      minIni = novo;
    }
    return out;
  }

  // ---------- sugestão automática ----------
  // ofs: [{o, etapas:[{...roteiro, ordem}]}] — só etapas ainda não programadas. existentes: cards já gravados (consomem capacidade).
  function sugerir(ofs, existentes, maqs, p, inicio, dias = 10, opts = {}) {
    const iniDe = (dt) => (opts.hoje && dt === opts.hoje ? opts.agoraMin || 0 : 0);
    const byCod = new Map(maqs.map((x) => [x.codigo, x])),
      idCod = new Map(maqs.map((x) => [x.id, x.codigo]));
    const datas = [];
    let d = inicio;
    if (!diaUtil(d, p)) d = proximoDiaUtil(d, p);
    for (let i = 0; i < dias; i++) {
      datas.push(d);
      d = proximoDiaUtil(d, p);
    }
    const uso = new Map(),
      ult = new Map(),
      seq = new Map(),
      K = (c, dt) => c + '|' + dt;
    for (const c of existentes) {
      const cod = idCod.get(c.maquinaId);
      if (!cod) continue;
      const x = byCod.get(cod),
        k = K(cod, c.data);
      const tl = linhaDoTempo(
        existentes.filter((y) => y.maquinaId === c.maquinaId && y.data === c.data),
        x,
        c.data,
        p,
        null,
        iniDe(c.data)
      ).filter((y) => !y.concluido);
      uso.set(k, tl.length ? tl[tl.length - 1].fim : iniDe(c.data));
      const l = tl[tl.length - 1];
      if (l) ult.set(k, l);
      seq.set(k, Math.max(seq.get(k) || 0, c.sequencia || 0));
    }
    const novos = [],
      avisos = [];
    const atrasos = [];
    for (const { o, etapas, prontoDesde, prontoAte, saida } of ofs) {
      let ultimoDia = null,
        ultimoFim = null;
      let minDia = prontoDesde && prontoDesde > datas[0] ? prontoDesde : datas[0],
        minMin = 0;
      for (const e of etapas) {
        let melhor = null;
        for (const cod of e.opcoes) {
          const x = byCod.get(cod);
          if (!x) continue;
          for (const dt of datas) {
            if (dt < minDia) continue;
            const cap = capacidadeDia(dt, p, x);
            if (!cap) continue;
            const k = K(cod, dt),
              usado = uso.has(k) ? uso.get(k) : iniDe(dt),
              prev = ult.get(k);
            const dur = duracao({ cliente: o.cliente, qtd: e.qtd, areaM2: e.areaM2 }, prev, x, p).total;
            const ini = Math.max(usado, dt === minDia ? minMin : 0),
              fim = ini + dur;
            if (fim > cap + 0.5 && !(usado <= iniDe(dt) && dur > cap)) continue;
            const nota =
              datas.indexOf(dt) * 10000 +
              fim -
              (prev && chaveCliente(prev.cliente) === chaveCliente(o.cliente) ? 45 : 0);
            if (!melhor || nota < melhor.nota) melhor = { cod, x, dt, ini, fim, nota };
            break;
          }
        }
        if (!melhor) {
          avisos.push(`OF ${o.numeroOF || o.numero}: ${e.nome} não coube nos próximos ${dias} dias úteis.`);
          break;
        }
        const k = K(melhor.cod, melhor.dt),
          s = (seq.get(k) || 0) + 1;
        const card = {
          pedidoId: o.id,
          numeroOF: o.numeroOF || '',
          cliente: o.cliente,
          maquinaId: melhor.x.id,
          maquinaCodigo: melhor.cod,
          data: melhor.dt,
          sequencia: s,
          qtd: e.qtd,
          ppc: e.ppc || 1,
          etapa: e.etapa,
          etapaNome: e.nome,
          ordemEtapa: e.ordem,
          setupMin: null,
          obs: e.nota || '',
          concluido: false,
          tipo: 'PRODUCAO',
          origem: 'sugestão automática',
        };
        novos.push(card);
        ultimoDia = melhor.dt;
        ultimoFim = melhor.fim;
        seq.set(k, s);
        uso.set(k, melhor.fim);
        ult.set(k, { cliente: o.cliente });
        minDia = melhor.dt;
        minMin = melhor.ini + Math.min(30, (melhor.fim - melhor.ini) * 0.25); // a etapa seguinte pode começar quando o primeiro lote sai
        if (minMin >= capacidadeDia(minDia, p, melhor.x)) {
          minDia = proximoDiaUtil(minDia, p);
          minMin = 0;
        }
      }
      const sit = situacaoPrazo({ prontoAte, saida }, ultimoDia, ultimoFim, p);
      if (sit !== 'ok')
        atrasos.push({
          o,
          ultimoDia,
          prontoAte,
          saida,
          situacao: sit,
          hora: ultimoFim != null ? relogio(ultimoFim, p.turno, true) : '',
        });
    }
    return { novos, avisos, atrasos };
  }

  P.programacao = {
    ORDEM_CLASSE,
    CLASSES,
    ordemDaEtapa,
    etapaAvulsa,
    CFG,
    MAQ_PADRAO,
    ROTAS,
    PADRAO,
    ETAPA_DA_CLASSE,
    lerParametros,
    salvarParametros,
    paramMaquina,
    maquinasDaProgramacao,
    janelas,
    minutosUteis,
    relogio,
    capacidadeDia,
    diaUtil,
    proximoDiaUtil,
    rota,
    caminhoesDoDia,
    proximoCaminhao,
    caminhaoAlvo,
    prazoOF,
    velocidade,
    minutoUtil,
    minutoAgora,
    situacaoPrazo,
    medidas,
    onda,
    chapa,
    pesoUnit,
    roteiro,
    duracao,
    linhaDoTempo,
    quadroDoDia,
    sugerir,
    addDays,
    dow,
    diaCurto,
    diaLongo,
    hm,
    hhmm,
    chaveCliente,
  };
})();
