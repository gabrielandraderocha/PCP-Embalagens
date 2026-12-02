/* Importador de apontamentos de produção: nunca altera automaticamente pedidos,
 * produção manual, situação das máquinas ou metas. */
(function () {
  const P = window.PCP,
    U = P.util;
  const aliases = {
    data: ['data referencia', 'data de referencia', 'data', 'data ref'],
    turno: ['turno'],
    maquina: ['nome maquina', 'nome da maquina', 'maquina', 'maq nome'],
    codigoMaquina: ['maq', 'codigo maquina', 'cod maquina', 'maquina codigo'],
    numeroOF: ['numero of', 'numero da of', 'n of', 'nº of', 'of', 'ordem fabricacao'],
    pedido: ['qt pedido', 'qtd pedido', 'quantidade pedida', 'qtde pedido', 'pedido quantidade'],
    quantidade: [
      'qt produzida',
      'qt produzido',
      'qtd produzida',
      'quantidade produzida',
      'qt produz',
      'produzido',
      'qtd produzido',
    ],
    refugo: ['refugo', 'refugos', 'perda', 'perdas'],
    diferenca: ['diferenca q', 'diferenca qt', 'diferenca', 'diferenca quantidade'],
    inicio: ['inicio producao', 'inicio da producao', 'inicio'],
    fim: ['fim producao', 'fim da producao', 'fim'],
    tempo: ['tempo', 'duracao', 'tempo producao'],
    cliente: ['cliente'],
    referencia: ['referencia', 'produto', 'descricao produto'],
    horas: ['hr centesimal', 'hr centesinal', 'horas centesimais', 'horas', 'hora centesimal'],
    area: ['area'],
    metroLinear: ['metro linear', 'metro linea'],
    chaveOrigem: ['chave origem', 'id origem', 'id apontamento'],
    origemCodigo: ['origem'],
    operador: ['operador'],
    kgProduzido: ['kg produzido'],
    m2Produzidos: ['m2 produzidos'],
    pesoPapelao: ['peso papelao', 'peso papelão'],
    batidas: ['qt batidas'],
    pecasForma: ['pcs forma', 'pçs forma'],
  };
  const N = (s) =>
    U.norm(s)
      .replace(/[º°]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const keyOf = (h) => Object.keys(aliases).find((k) => aliases[k].some((x) => N(x) === N(h)));
  function csv(text, separator) {
    text = String(text).replace(/^\uFEFF/, '');
    if (!separator) {
      const first = text.split(/\r?\n/).find((x) => x.trim()) || '';
      separator = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
    }
    const rows = [];
    let r = [],
      s = '',
      quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') {
          s += '"';
          i++;
        } else quoted = !quoted;
      } else if (c === separator && !quoted) {
        r.push(s);
        s = '';
      } else if ((c === '\n' || c === '\r') && !quoted) {
        if (c === '\r' && text[i + 1] === '\n') i++;
        r.push(s);
        if (r.some((x) => String(x).trim())) rows.push(r);
        r = [];
        s = '';
      } else s += c;
    }
    if (quoted) throw Error('CSV com aspas não fechadas.');
    r.push(s);
    if (r.some((x) => String(x).trim())) rows.push(r);
    return rows;
  }
  async function read(file) {
    if (/\.csv$/i.test(file.name)) {
      const buf = await file.arrayBuffer();
      let txt = new TextDecoder('utf-8', { fatal: false }).decode(buf);
      if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1252').decode(buf);
      return csv(txt);
    }
    if (!/\.xlsx?$/i.test(file.name)) throw Error('Selecione arquivo CSV, XLSX ou XLS.');
    if (typeof XLSX === 'undefined') {
      if (/\.xls$/i.test(file.name) && P.xlsLegado) return P.xlsLegado.read(await file.arrayBuffer());
      throw Error(
        'Leitor XLSX não disponível. Abra com internet ou instale SheetJS em vendor/. XLS legado e CSV funcionam sem internet.'
      );
    }
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
    // A exportação da fábrica pode gerar outras abas: localizar o cabeçalho válido.
    const options = wb.SheetNames.map((name) => ({
      name,
      rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: false }),
    }));
    options.sort((a, b) => (header(b.rows)?.score || 0) - (header(a.rows)?.score || 0));
    return options[0]?.rows || [];
  }
  const value = (v) => String(v ?? '').trim();
  function number(v) {
    if (v === '' || v == null) return null;
    const n = U.num(v);
    return n === false ? NaN : n;
  }
  // Quantidades do relatório são INTEIRAS. Algumas exportações entregam 1.500
  // como número decimal 1.5 (e 3.657 como 3.657). Só reescala quando a
  // diferença registrada na mesma linha prova o fator; não supõe milhar.
  function reconcileQuantities(obj) {
    const p = obj.pedido,
      q = obj.quantidade,
      d = obj.diferencaInformada;
    if (!Number.isFinite(d) || !Number.isFinite(p) || !Number.isFinite(q)) return;
    if (Number.isSafeInteger(p) && Number.isSafeInteger(q) && q - p === d) return;
    const cp = [p],
      cq = [q],
      cd = [d];
    if (
      (!Number.isInteger(p) || (!Number.isInteger(q) && Math.abs(p) < 1000)) &&
      Number.isSafeInteger(Math.round(p * 1000)) &&
      Math.abs(p * 1000 - Math.round(p * 1000)) < 1e-7
    )
      cp.push(Math.round(p * 1000));
    if (
      !Number.isInteger(q) &&
      Number.isSafeInteger(Math.round(q * 1000)) &&
      Math.abs(q * 1000 - Math.round(q * 1000)) < 1e-7
    )
      cq.push(Math.round(q * 1000));
    if (
      !Number.isInteger(d) &&
      Number.isSafeInteger(Math.round(d * 1000)) &&
      Math.abs(d * 1000 - Math.round(d * 1000)) < 1e-7
    )
      cd.push(Math.round(d * 1000));
    // Aceita somente interpretação única e compatível com a diferença.
    const valid = [];
    for (const a of cp)
      for (const b of cq)
        for (const c of cd)
          if (Number.isSafeInteger(a) && Number.isSafeInteger(b) && Number.isSafeInteger(c) && b - a === c)
            valid.push([a, b, c]);
    const unique = [...new Map(valid.map((x) => [JSON.stringify(x), x])).values()];
    if (unique.length === 1) {
      const [a, b, c] = unique[0];
      if (a !== p || b !== q || c !== d) {
        obj.pedido = a;
        obj.quantidade = b;
        obj.diferencaInformada = c;
        obj.numerosCorrigidos = true;
      }
    }
  }
  function date(v) {
    return U.parseDate(v);
  }
  function serialDate(n) {
    const ms = Math.round((Number(n) - 25569) * 86400000),
      dt = new Date(ms);
    return isNaN(dt)
      ? ''
      : `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')} ${String(dt.getUTCHours()).padStart(2, '0')}:${String(dt.getUTCMinutes()).padStart(2, '0')}:${String(dt.getUTCSeconds()).padStart(2, '0')}`;
  }
  function ofValue(v) {
    const t = value(v);
    if (/^\d+(?:\.0+)?$/.test(t)) {
      const n = Number(t);
      return Number.isSafeInteger(n) ? n.toLocaleString('pt-BR') : t;
    }
    return t;
  }
  function datetime(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date && !isNaN(v))
      return `${U.isoDate(v)} ${String(v.getHours()).padStart(2, '0')}:${String(v.getMinutes()).padStart(2, '0')}:${String(v.getSeconds()).padStart(2, '0')}`;
    if (typeof v === 'number' && v > 20000 && v < 90000) return serialDate(v);
    const s = value(v);
    if (/^\d{5}(?:\.\d+)?$/.test(s) && Number(s) > 20000) return serialDate(Number(s));
    const m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) {
      const d = date(`${m[1]}/${m[2]}/${m[3]}`);
      return d ? `${d} ${String(+m[4]).padStart(2, '0')}:${m[5]}:${m[6] || '00'}` : '';
    }
    const iso = s.match(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)(?::(\d\d))?/);
    return iso && date(iso[1]) ? `${iso[1]} ${iso[2]}:${iso[3] || '00'}` : '';
  }
  function header(aoa) {
    let best = null;
    for (let i = 0; i < Math.min(25, aoa.length); i++) {
      const map = {},
        row = aoa[i] || [];
      row.forEach((h, j) => {
        const key = keyOf(h);
        if (key && map[key] == null) map[key] = j;
      });
      const score = Object.keys(map).length;
      if (!best || score > best.score) best = { row: i, map, score };
    }
    return best;
  }
  // Chave estável entre reimportações, incluindo duas linhas genuinamente idênticas.
  function fingerprint(r) {
    return JSON.stringify(
      [
        'data',
        'turno',
        'codigoMaquina',
        'maquina',
        'numeroOF',
        'pedido',
        'quantidade',
        'refugo',
        'inicio',
        'fim',
        'tempo',
        'cliente',
        'referencia',
      ].map((k) => r[k] ?? '')
    );
  }
  // Código 8 do exportador = confirmação administrativa pelo PCP, não máquina física.
  // Reclassifica registros antigos em memória sem mutar o histórico persistido.
  function isFinalizacao(r) {
    const code = value(r?.codigoMaquina).replace(/^0+/, '');
    const nome = N(r?.maquina || '');
    return (
      code === '8' || nome === 'acabamento exp' || nome === 'acabamento exp edicao' || nome === 'acabamento expedicao'
    );
  }
  function classify(r) {
    return isFinalizacao(r) ? 'FINALIZACAO_PCP' : 'OPERACAO_MAQUINA';
  }
  function parse(aoa, { existing = [], machines = [], orders = [], machineMap = {} } = {}) {
    const out = { fatal: [], rows: [], header: 0 };
    const h = header(aoa);
    if (!h || !['data', 'maquina', 'numeroOF', 'quantidade'].every((k) => h.map[k] != null)) {
      out.fatal.push(
        'Não reconheci as colunas obrigatórias: Data referência, Nome máquina, Número OF e Qt produzida. Envie o arquivo original ou use o modelo.'
      );
      return out;
    }
    out.header = h.row + 1;
    const prev = new Set(existing.map((r) => r.chave));
    const repeated = new Map();
    const priorBySource = new Map(existing.filter((r) => value(r.chaveOrigem)).map((r) => [value(r.chaveOrigem), r]));
    const omap = new Map();
    orders
      .filter((o) => o.numeroOF && o.ativo !== false)
      .forEach((o) => {
        const k = N(o.numeroOF).replace(/\s/g, '');
        if (!omap.has(k)) omap.set(k, []);
        omap.get(k).push(o);
      });
    for (let i = h.row + 1; i < aoa.length; i++) {
      const cells = aoa[i] || [];
      if (!cells.some((x) => value(x))) continue;
      const g = (k) => (h.map[k] == null ? '' : cells[h.map[k]]);
      // Linha TOTAL do exportador: contém somas, mas não traz data, OF e máquina.
      if (!value(g('numeroOF')) && !value(g('maquina')) && !value(g('data'))) continue;
      const obj = {
        data: date(g('data')),
        turno: value(g('turno')),
        maquina: value(g('maquina')),
        codigoMaquina: value(g('codigoMaquina')),
        numeroOF: ofValue(g('numeroOF')),
        pedido: number(g('pedido')),
        quantidade: number(g('quantidade')),
        refugo: number(g('refugo')) ?? 0,
        diferencaInformada: number(g('diferenca')),
        tempo: value(g('tempo')),
        horas: number(g('horas')),
        inicio: datetime(g('inicio')),
        fim: datetime(g('fim')),
        cliente: value(g('cliente')),
        referencia: value(g('referencia')),
        area: number(g('area')),
        metroLinear: number(g('metroLinear')),
        chaveOrigem: value(g('chaveOrigem')).replace(/\.0+$/, ''),
        origemCodigo: value(g('origemCodigo')),
        operador: value(g('operador')),
        kgProduzido: number(g('kgProduzido')),
        m2Produzidos: number(g('m2Produzidos')),
        pesoPapelao: number(g('pesoPapelao')),
        batidas: number(g('batidas')),
        pecasForma: number(g('pecasForma')),
      };
      reconcileQuantities(obj);
      const errors = [],
        warnings = [];
      if (obj.numerosCorrigidos) warnings.push('Formato de milhar ajustado e conferido pela diferença da planilha');
      if (!obj.data) errors.push('Data de referência inválida');
      if (!obj.maquina) errors.push('Máquina vazia');
      if (!obj.numeroOF) errors.push('Número da OF vazio');
      if (!Number.isSafeInteger(obj.quantidade) || obj.quantidade < 0) errors.push('Quantidade produzida inválida');
      if (obj.pedido !== null && (!Number.isSafeInteger(obj.pedido) || obj.pedido < 0))
        errors.push('Quantidade pedida inválida');
      if (!Number.isSafeInteger(obj.refugo) || obj.refugo < 0) errors.push('Refugo inválido');
      if (value(g('inicio')) && !obj.inicio) warnings.push('Horário de início não reconhecido');
      if (value(g('fim')) && !obj.fim) warnings.push('Horário de fim não reconhecido');
      if (obj.inicio && obj.fim && obj.fim < obj.inicio) warnings.push('Fim anterior ao início');
      if (obj.data && obj.inicio && obj.inicio.slice(0, 10) !== obj.data)
        warnings.push('Início fora da data de referência');
      if (obj.data && obj.fim && obj.fim.slice(0, 10) !== obj.data) warnings.push('Fim fora da data de referência');
      if (
        obj.diferencaInformada !== null &&
        Number.isFinite(obj.pedido) &&
        Number.isFinite(obj.quantidade) &&
        obj.diferencaInformada !== obj.quantidade - obj.pedido
      )
        warnings.push('Diferença da planilha não confere');
      // Uma operação parcial ou excedente NÃO define o estado da OF; a margem
      // de +/-10% é calculada no acumulado de finalização PCP por OF.

      const mk = N(obj.maquina),
        mc = N(obj.codigoMaquina);
      const mappedId = machineMap[mk];
      const mapped = machines.find((m) => m.ativo !== false && m.id === mappedId);
      const aliases = {
        'FLEXO 1830X6': ['FLEXO 1830X6', 'FLEXO 1830X600'],
        'FLEXO XY 2000': ['FLEXO XY 2000', 'FLEXO XY 2000X830'],
        'COLADEIRA COLATEC': ['COLADEIRA COLATEC', 'COLADEIRA COLATEC'],
        'RISCADOR PRINCIPAL': ['RISCADOR PRINCIPAL'],
        'ACABAMENTO EXP': ['ACABAMENTO/EXP', 'ACABAMENTO'],
      };
      const matches = machines.filter(
        (m) =>
          m.ativo !== false &&
          (N(m.nome) === mk ||
            (mc && N(m.codigo) === mc) ||
            Object.values(aliases).some(
              (list) => list.some((x) => N(x) === mk) && list.some((x) => N(x) === N(m.nome))
            ))
      );
      obj.maquinaId = mapped ? mapped.id : matches.length === 1 ? matches[0].id : '';
      if (!obj.maquinaId && !isFinalizacao(obj)) warnings.push('Máquina não vinculada automaticamente ao cadastro');
      const os = omap.get(N(obj.numeroOF).replace(/\s/g, '')) || [];
      obj.pedidoId = os.length === 1 ? os[0].id : '';
      if (os.length !== 1) warnings.push(os.length ? 'OF ambígua no cadastro' : 'OF ainda não cadastrada no PCP');
      const raw = fingerprint(obj),
        count = (repeated.get(raw) || 0) + 1;
      repeated.set(raw, count);
      obj.chave = raw + '#' + count;
      obj.tipoApontamento = classify(obj);
      // Chave origem é o ID persistente fornecido pelo programa.
      // Uma linha com o mesmo ID e valores diferentes será revisão, não nova produção.
      const old = obj.chaveOrigem ? priorBySource.get(obj.chaveOrigem) : null;
      const changed = old && fingerprint(old) !== raw;
      if (changed) warnings.push('Revisão do apontamento de origem: conferir alterações antes de atualizar');
      const duplicate = old ? !changed : prev.has(obj.chave);
      out.rows.push({ line: i + 1, data: obj, errors, warnings, duplicate, revisionId: changed ? old.id : null });
    }
    if (!out.rows.length) out.fatal.push('Nenhum apontamento encontrado após o cabeçalho.');
    return out;
  }
  P.producaoImportada = {
    read,
    csv,
    parse,
    header,
    fingerprint,
    normalizeMachine: N,
    isFinalizacao,
    classify,
    reconcileQuantities,
  };
})();
