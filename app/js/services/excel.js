/* Importação/exportação Excel (SheetJS). Leitura e validação ficam separadas da gravação: parseOrders() nunca grava. */
(function () {
  const P = window.PCP,
    { norm, fmtDate, today } = P.util;
  const COLS = [
    { k: 'numeroOF', h: 'Nº OF', al: ['nºof', 'n of', 'numero of', 'numero da of', 'ordem de fabricacao', 'of'] },
    {
      k: 'numero',
      h: 'NºPEDIDO',
      al: [
        'numero',
        'pedido',
        'nº pedido',
        'n pedido',
        'no pedido',
        'n do pedido',
        'numero do pedido',
        'numero do pedido comercial',
      ],
      req: 1,
    },
    { k: 'cliente', h: 'Cliente', al: [], req: 1 },
    { k: 'produto', h: 'Produto', al: [], req: 1 },
    { k: 'descricao', h: 'Descrição', al: [] },
    { k: 'qtdSolicitada', h: 'Quantidade solicitada', al: ['qtd solicitada', 'quantidade', 'qtd'], req: 1 },
    { k: 'qtdProduzida', h: 'Quantidade produzida', al: ['qtd produzida', 'produzido'] },
    { k: 'dataPedido', h: 'DATA', al: ['data do pedido', 'data pedido'] },
    { k: 'prazoEntrega', h: 'DATA ENTREGA', al: ['prazo', 'entrega', 'data de entrega', 'prazo de entrega'] },
    {
      k: 'localidadeEntrega',
      h: 'LOCALIZAÇÃO',
      al: ['localizacao', 'localidade', 'cidade', 'cidade entrega', 'local de entrega'],
    },
    { k: 'situacaoMaterial', h: 'Situação do material', al: ['status material'] },
    { k: 'situacaoPagamento', h: 'Situação do pagamento', al: ['status pagamento'] },
    { k: 'situacaoEntrega', h: 'Situação da entrega', al: ['status entrega'] },
    { k: 'situacaoInformada', h: 'Situação informada no Excel', al: ['situacao informada'] },
    { k: 'prioridade', h: 'Prioridade', al: [] },
    { k: 'status', h: 'Status', al: [] },
    { k: 'etapas', h: 'Etapas', al: ['etapa', 'maquina/etapa', 'maquina etapa necessaria'] },
    { k: 'corImpressao', h: 'Cor da impressão', al: ['cor impressao', 'cor'] },
    { k: 'qtdCores', h: 'Quantidade de cores', al: ['qtd cores', 'qtd de cores', 'cores'] },
    { k: 'grupoImpressao', h: 'Grupo de impressão', al: ['grupo impressao', 'grupo'] },
    { k: 'tipoChapa', h: 'Tipo de chapa', al: ['chapa'] },
    { k: 'dimensoes', h: 'Dimensões', al: ['dimensao'] },
    { k: 'urgente', h: 'Urgente', al: ['urgencia'] },
    { k: 'observacoes', h: 'Observações', al: ['observacao', 'obs'] },
    { k: 'dataProgramada', h: 'Data programada', al: [] },
    { k: 'dataRealProducao', h: 'Data real de produção', al: [] },
    { k: 'dataConclusao', h: 'Data de conclusão', al: [] },
  ];
  const SILENT = ['quantidade restante', 'alerta de prazo']; // colunas só de exportação
  const lab = (k) => (COLS.find((c) => c.k === k) || { h: k }).h;
  const NUM = ['qtdSolicitada', 'qtdProduzida', 'qtdCores'],
    DATE = ['dataPedido', 'prazoEntrega', 'dataProgramada', 'dataRealProducao', 'dataConclusao'];
  const TXT = [
    'numeroOF',
    'cliente',
    'produto',
    'descricao',
    'localidadeEntrega',
    'corImpressao',
    'grupoImpressao',
    'tipoChapa',
    'dimensoes',
    'observacoes',
    'situacaoInformada',
  ];

  function ensure() {
    if (typeof XLSX === 'undefined')
      throw new Error(
        'Biblioteca SheetJS não carregada. Coloque xlsx.full.min.js na pasta vendor/ (veja o README) ou conecte-se à internet.'
      );
  }
  async function readFile(file) {
    ensure();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const name = wb.SheetNames.find((n) => norm(n) === 'pedidos') || wb.SheetNames[0];
    return { sheet: name, aoa: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: true }) };
  }
  function prio(v) {
    const s = norm(v);
    if (!s) return null;
    const m = s.match(/^p?\s*([1-4])\b/);
    if (m) return 'P' + m[1];
    return (
      { emergencia: 'P1', alta: 'P2', normal: 'P3', baixa: 'P4' }[s.split(/[ —-]+/).pop()] ||
      { emergencia: 'P1', alta: 'P2', normal: 'P3', baixa: 'P4' }[s] ||
      false
    );
  }
  function parseEtapas(txt, byKey, err) {
    return String(txt)
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((p, i) => {
        const j = p.lastIndexOf(':');
        let nome = p,
          cod = '';
        if (j > 0) {
          nome = p.slice(0, j).trim();
          cod = p.slice(j + 1).trim();
        }
        let maq = '';
        if (cod) {
          const m = byKey.get(norm(cod));
          if (!m) err('etapas', `Etapa "${nome}": máquina "${cod}" não cadastrada.`);
          else maq = m.id;
        }
        return { id: P.util.uid('etp'), ordem: i + 1, nome, maquinaId: maq };
      });
  }
  // Identificação provisória: NÃO é número da OF; só permite reencontrar a mesma linha
  // enquanto não houver OF. Se existirem candidatos repetidos, exigir conferência manual.
  const identidade = (o) => [o.numero, o.cliente, o.produto].map(norm).join('|');
  const valorTexto = (v) => String(v == null ? '' : v).trim();
  const cabecalho = (aoa) => {
    let melhor = null;
    for (let n = 0; n < Math.min(30, aoa.length); n++) {
      const a = aoa[n] || [],
        idx = {},
        ignoradas = [];
      a.forEach((h, i) => {
        const name = norm(h);
        if (!name || SILENT.includes(name)) return;
        const c = COLS.find((c) => [c.h, ...c.al].some((alias) => norm(alias) === name));
        if (c && idx[c.k] == null) idx[c.k] = i;
        else ignoradas.push(String(h));
      });
      const score = COLS.filter((c) => idx[c.k] != null).length;
      if (!melhor || score > melhor.score) melhor = { indice: n, idx, ignoradas, score };
    }
    return melhor;
  };
  function estadoOperacional(v) {
    const s = norm(v).replace(/\s+/g, ' ').trim();
    if (s === 'chapa' || s === 'aguardando chapa')
      return {
        status: 'Aguardando material',
        situacaoMaterial: 'AGUARDANDO_CHAPA',
        nota: 'Chapa indisponível — fabricação bloqueada até confirmação da chegada.',
      };
    if (s === 'pronto')
      return {
        status: 'Concluído',
        situacaoEntrega: 'AGUARDANDO_RETIRADA',
        nota: 'Fabricação concluída — aguardando retirada pelo cliente.',
      };
    if (s === 'pagamento' || s === 'aguardando pagamento')
      return {
        status: 'Parado',
        situacaoPagamento: 'AGUARDANDO_PAGAMENTO',
        nota: 'Pagamento pendente — não iniciar fabricação.',
      };
    return null;
  }
  // Lê as linhas da planilha; NÃO grava. Aceita a planilha da fábrica com cabeçalhos na linha 2,
  // múltiplas linhas por pedido comercial e linhas sem número da OF.
  function parseOrders(aoa, ctx) {
    const out = { fatal: [], avisos: [], rows: [], cabecalhoLinha: 0 };
    const cab = cabecalho(aoa);
    if (!cab || cab.score < 3) {
      out.fatal.push(
        'Não encontrei os cabeçalhos. A planilha precisa ter ao menos NºPEDIDO, CLIENTE, PRODUTO e QUANTIDADE.'
      );
      return out;
    }
    const idx = cab.idx;
    out.cabecalhoLinha = cab.indice + 1;
    for (const c of COLS.filter((col) => col.req && idx[col.k] == null))
      out.fatal.push(`Coluna obrigatória ausente: "${c.h}".`);
    if (out.fatal.length) return out;
    if (cab.indice > 0)
      out.avisos.push(`Cabeçalhos reconhecidos na linha ${cab.indice + 1}; as linhas anteriores foram ignoradas.`);
    if (cab.ignoradas.length)
      out.avisos.push('Colunas não reconhecidas ou repetidas: ' + cab.ignoradas.join(', ') + '.');
    if (idx.numeroOF == null)
      out.avisos.push(
        'Coluna Nº OF não encontrada. A importação provisória é permitida; informe a OF em uma próxima planilha.'
      );
    const orders = ctx.orders || [],
      machines = ctx.machines || [];
    const porOF = new Map(),
      porIdentidade = new Map(),
      byKey = new Map();
    const push = (map, key, item) => {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    };
    orders.forEach((o) => {
      if (o.numeroOF) push(porOF, norm(o.numeroOF), o);
      push(porIdentidade, identidade(o), o);
    });
    machines.forEach((m) => {
      byKey.set(norm(m.codigo), m);
      byKey.set(norm(m.nome), m);
    });
    const seenOF = new Map(),
      seenProv = new Map(),
      seenId = new Map();
    for (let i = cab.indice + 1; i < aoa.length; i++) {
      const r = aoa[i] || [];
      if (!r.some((c) => valorTexto(c))) continue;
      const row = i + 1,
        errors = [],
        warnings = [],
        err = (k, msg) => errors.push({ campo: lab(k), msg });
      const g = (k) => (idx[k] == null ? '' : r[idx[k]]);
      const filled = (k) => idx[k] != null && valorTexto(g(k)) !== '';
      const d = {};
      for (const k of TXT) d[k] = valorTexto(g(k));
      d.numero = valorTexto(g('numero'));
      for (const k of NUM) {
        const v = P.util.num(g(k));
        if (v === false) {
          err(k, `número inválido ("${g(k)}").`);
          d[k] = null;
        } else d[k] = v;
      }
      for (const k of DATE) {
        if (k === 'prazoEntrega') continue;
        const v = P.util.parseDate(g(k));
        if (v === false) {
          err(k, `data inválida ("${g(k)}").`);
          d[k] = '';
        } else d[k] = v || '';
      }
      const rawPrazo = g('prazoEntrega'),
        prazoTexto = valorTexto(rawPrazo);
      const prazo = P.util.parseDate(rawPrazo);
      const operacional = prazo === false && prazoTexto ? estadoOperacional(prazoTexto) : null;
      d.prazoEntrega = prazo === false ? '' : prazo || '';
      if (prazo === false && prazoTexto) {
        if (/^[0-9]{1,4}[\/.-][0-9]{1,2}[\/.-][0-9]{1,4}$/.test(prazoTexto))
          err('prazoEntrega', `data inválida (\"${prazoTexto}\"). Use DD/MM/AAAA.`);
        d.situacaoInformada = prazoTexto;
        if (operacional) {
          for (const k of ['status', 'situacaoMaterial', 'situacaoPagamento', 'situacaoEntrega'])
            if (k in operacional) d[k] = operacional[k];
          warnings.push(operacional.nota);
        } else
          warnings.push(`Texto "${prazoTexto}" no campo DATA ENTREGA: anotação preservada, classificação pendente.`);
      }
      const statusOriginal = valorTexto(g('status'));
      if (statusOriginal) {
        const st = P.schema.STATUS_PEDIDO.find((a) => norm(a) === norm(statusOriginal));
        if (st) d.status = st;
        else err('status', `valor inválido ("${statusOriginal}").`);
      }
      // Status próprios, se existirem no Excel, têm precedência sobre a inferência de DATA ENTREGA.
      for (const k of ['situacaoMaterial', 'situacaoPagamento', 'situacaoEntrega'])
        if (filled(k)) d[k] = valorTexto(g(k));
      const numeroOF = d.numeroOF;
      const idKey = identidade(d);
      let candidates = numeroOF ? porOF.get(norm(numeroOF)) || [] : [];
      let vinculoProvisorio = false;
      if (numeroOF && !candidates.length) {
        const possiveis = (porIdentidade.get(idKey) || []).filter((o) => !o.numeroOF);
        if (possiveis.length === 1) {
          candidates = possiveis;
          vinculoProvisorio = true;
        } else if (possiveis.length > 1)
          err(
            'numeroOF',
            'Existem vários registros provisórios correspondentes: informe a vinculação manualmente antes de importar.'
          );
      } else if (!numeroOF) candidates = porIdentidade.get(idKey) || [];
      if (candidates.length > 1)
        err('numeroOF', 'Há mais de um registro compatível. Não é seguro escolher a OF automaticamente.');
      const exist = candidates.length === 1 ? candidates[0] : null;
      if (numeroOF) {
        if (seenOF.has(norm(numeroOF)))
          err('numeroOF', `OF repetida na própria planilha (linha ${seenOF.get(norm(numeroOF))}).`);
        else seenOF.set(norm(numeroOF), row);
      } else {
        if (seenProv.has(idKey))
          err(
            'numeroOF',
            `Pedido, cliente e produto repetidos sem OF (linha ${seenProv.get(idKey)}). Preencha as OFs para distinguir esses itens.`
          );
        else seenProv.set(idKey, row);
        warnings.push('Nº da OF ausente: cadastro provisório, aguardando identificação definitiva.');
      }
      if (exist && seenId.has(exist.id))
        err('numeroOF', `Duas linhas tentam atualizar o mesmo registro (linhas ${seenId.get(exist.id)} e ${row}).`);
      if (exist) seenId.set(exist.id, row);
      if (exist && !ctx.atualizar)
        err(
          'numeroOF',
          'Registro já cadastrado. Marque “Atualizar OFs existentes” para conferir e atualizar sem duplicar.'
        );
      const isUpd = !!exist && !!ctx.atualizar;
      const p = prio(g('prioridade'));
      if (p === false) err('prioridade', 'Use P1, P2, P3 ou P4.');
      if (p) d.prioridade = p;
      else if (!isUpd) d.prioridade = 'P3';
      if (!isUpd && !p) warnings.push('Prioridade não informada: assumido P3 — Normal.');
      if (!d.status && !isUpd) d.status = 'Aguardando programação';
      const u = norm(g('urgente'));
      if (filled('urgente')) {
        if (['sim', 's', '1', 'true', 'x', 'yes'].includes(u)) d.urgente = true;
        else if (['nao', 'n', '0', 'false', 'no'].includes(u)) d.urgente = false;
        else err('urgente', 'use Sim ou Não.');
      } else if (!isUpd) d.urgente = false;
      if (filled('etapas')) d.etapas = parseEtapas(g('etapas'), byKey, err);
      else if (!isUpd) d.etapas = [];
      if (!isUpd) {
        if (d.qtdProduzida == null) d.qtdProduzida = 0;
        if (!d.tipoFabricacao) d.tipoFabricacao = 'PADRAO';
      }
      let patch, rec;
      if (isUpd) {
        patch = {};
        // Campos em branco não apagam o cadastro. Jamais atualizar automaticamente produção
        // apontada, rotas, dimensões, prazos originais ou OF existente ausente do arquivo.
        for (const c of COLS) {
          const k = c.k;
          if (['prazoOriginal', 'qtdProduzida', 'etapas', 'dataRealProducao', 'dataConclusao'].includes(k)) continue;
          if (k === 'prazoEntrega' && operacional) continue;
          if (k === 'numeroOF' && !numeroOF) continue;
          if (filled(k) && k in d && d[k] !== undefined) patch[k] = d[k];
        }
        if (prazo === false && prazoTexto) {
          patch.situacaoInformada = prazoTexto;
          if (operacional)
            for (const k of ['status', 'situacaoMaterial', 'situacaoPagamento', 'situacaoEntrega'])
              if (k in operacional) patch[k] = operacional[k];
          // Uma anotação desatualizada da planilha não pode desfazer uma liberação
          // manual de pagamento/material, retirar produto já entregue ou voltar a produção.
          const protegido = {
            situacaoPagamento: ['CONFIRMADO'],
            situacaoMaterial: ['DISPONIVEL'],
            situacaoEntrega: ['ENTREGUE', 'RETIRADO'],
            status: ['Em produção', 'Parcialmente produzido', 'Concluído', 'Cancelado'],
          };
          for (const [k, valores] of Object.entries(protegido)) {
            if (k in patch && valores.includes(exist[k]) && patch[k] !== exist[k]) {
              warnings.push(
                `Campo protegido preservado: ${lab(k)} (${exist[k]}); a informação do Excel não o substituiu.`
              );
              delete patch[k];
            }
          }
        }
        // OF concluída ou cancelada no sistema não volta a abrir por causa da planilha (use “Reabrir” em Pedidos).
        if ('status' in patch && ['Concluído', 'Cancelado'].includes(exist.status) && patch.status !== exist.status) {
          warnings.push(
            `OF ${exist.status === 'Concluído' ? 'concluída' : 'cancelada'} no sistema: o status da planilha não a reabre.`
          );
          delete patch.status;
        }
        // Mostrar diferenças relevantes antes do clique de confirmação.
        const mudancas = Object.keys(patch).filter((k) => JSON.stringify(patch[k]) !== JSON.stringify(exist[k]));
        if (mudancas.length)
          warnings.push('Campos que serão atualizados: ' + mudancas.map((k) => lab(k)).join(', ') + '.');
        if (vinculoProvisorio)
          warnings.push(`OF ${numeroOF} será vinculada ao registro provisório existente; confirme na prévia.`);
        else if (!numeroOF && exist.numeroOF)
          warnings.push(`OF ${exist.numeroOF} já cadastrada será preservada; a célula vazia não a apaga.`);
        rec = { ...exist, ...patch };
      } else {
        patch = d;
        rec = d;
      }
      if (!rec.numeroOF && !rec.prazoEntrega) warnings.push('OF e prazo ainda pendentes.');
      else if (!rec.prazoEntrega) warnings.push('Prazo de entrega não definido.');
      if (!rec.localidadeEntrega) warnings.push('Localidade de entrega não informada.');
      const camposErro = new Set(errors.map((e) => e.campo));
      for (const e of P.schema.validateOrder(rec, { orders: [], machines }))
        if (!camposErro.has(lab(e.campo))) err(e.campo, e.msg);
      if (rec.qtdProduzida > rec.qtdSolicitada) warnings.push('Quantidade produzida maior que a solicitada.');
      out.rows.push({
        row,
        action: isUpd ? 'atualizar' : 'novo',
        id: isUpd ? exist.id : null,
        data: patch,
        show: rec,
        errors,
        warnings,
      });
    }
    if (!out.rows.length) out.fatal.push('Nenhuma linha de dados encontrada abaixo do cabeçalho.');
    return out;
  }

  const etapasStr = (o, mById) =>
    (o.etapas || [])
      .map((e) => e.nome + (e.maquinaId && mById.get(e.maquinaId) ? ':' + mById.get(e.maquinaId).codigo : ''))
      .join('; ');
  function ordersAoa(orders, machines) {
    const mById = new Map(machines.map((m) => [m.id, m]));
    const head = [...COLS.map((c) => c.h), 'Quantidade restante', 'Alerta de prazo'];
    return [
      head,
      ...orders.map((o) => [
        ...COLS.map((c) =>
          c.k === 'etapas'
            ? etapasStr(o, mById)
            : DATE.includes(c.k)
              ? fmtDate(o[c.k])
              : c.k === 'urgente'
                ? o.urgente
                  ? 'Sim'
                  : 'Não'
                : (o[c.k] ?? '')
        ),
        P.rules.restante(o),
        P.rules.alertaPrazo(o) || '',
      ]),
    ];
  }
  function machinesAoa(machines) {
    const fs = P.schema.MACHINE_FIELDS;
    const val = (m, f) =>
      f.k === 'status'
        ? P.schema.STATUS_MAQUINA[m.status] || m.status
        : f.type === 'checks'
          ? (m[f.k] || []).map((c) => (f.options.find((o) => o[0] === c) || [c, c])[1]).join('; ')
          : (m[f.k] ?? '');
    return [fs.map((f) => f.label), ...machines.map((m) => fs.map((f) => val(m, f)))];
  }
  function historyAoa(list) {
    return [
      ['Data/hora', 'Usuário', 'Entidade', 'Registro', 'Ação', 'Alterações', 'Motivo'],
      ...list.map((h) => [
        P.util.fmtDateTime(h.ts),
        h.usuario,
        h.entidade,
        h.rotulo,
        h.acao,
        (h.campos || []).map((c) => `${c.campo}: ${P.history.short(c.de)} → ${P.history.short(c.para)}`).join(' | '),
        h.motivo || '',
      ]),
    ];
  }
  function save(sheets, filename) {
    ensure();
    const wb = XLSX.utils.book_new();
    for (const [name, aoa] of sheets) {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = aoa[0].map((h, i) => ({
        wch: Math.min(
          40,
          Math.max(String(h).length + 2, ...aoa.slice(1, 60).map((r) => String(r[i] ?? '').length + 1))
        ),
      }));
      XLSX.utils.book_append_sheet(wb, ws, name);
    }
    XLSX.writeFile(wb, filename);
  }
  function templateSheets() {
    const d = new Date(),
      add = (n) => {
        const x = new Date(d);
        x.setDate(x.getDate() + n);
        return P.util.isoDate(x);
      };
    const ex = (o) => COLS.map((c) => (DATE.includes(c.k) ? fmtDate(o[c.k] || '') : (o[c.k] ?? '')));
    const base = {
      qtdProduzida: 0,
      dataPedido: today(),
      prioridade: 'P3',
      status: 'Aguardando programação',
      urgente: 'Não',
      observacoes: 'EXEMPLO TESTE — apague esta linha',
    };
    const rows = [
      ex({
        ...base,
        numero: 'TESTE-001',
        cliente: 'Cliente Teste A',
        produto: 'Caixa TESTE',
        qtdSolicitada: 1000,
        prazoEntrega: add(7),
        etapas: 'Impressão:IMP-01; Corte e Vinco:CV-01',
        corImpressao: 'TESTE',
        qtdCores: 2,
        grupoImpressao: 'GRUPO-TESTE',
        tipoChapa: 'Chapa TESTE',
        dimensoes: '400x300x200',
      }),
      ex({
        ...base,
        numero: 'TESTE-002',
        cliente: 'Cliente Teste B',
        produto: 'Caixa TESTE 2',
        qtdSolicitada: 2500,
        prazoEntrega: add(10),
        prioridade: 'P2',
        etapas: 'Riscagem:RISC-01',
      }),
    ];
    const help = [
      ['Instruções'],
      [
        'Sua planilha é a base oficial. Uma linha por produto/OF. Os cabeçalhos podem estar na linha 2 ou em outra linha inicial.',
      ],
      [
        'Obrigatórias: NºPEDIDO, CLIENTE, PRODUTO e QUANTIDADE. Nº OF e DATA ENTREGA podem ficar vazios (com pendências sinalizadas).',
      ],
      ['Datas: DD/MM/AAAA. Quantidades: números (5000 ou 5.000).'],
      ['Prioridade: P1, P2, P3 ou P4 (vazio = P3).'],
      ['Status: ' + P.schema.STATUS_PEDIDO.join(', ') + ' (vazio = Aguardando programação).'],
      ['Urgente: Sim ou Não.'],
      [
        'Etapas: lista livre separada por ponto e vírgula. Formato "Nome da etapa:CÓDIGO DA MÁQUINA" — a máquina é opcional e precisa estar cadastrada. Ex.: Impressão:IMP-01; Corte e Vinco:CV-01',
      ],
      [
        'OF já cadastrada: só é atualizada com a opção de atualização. Sem OF, o vínculo provisório usa pedido+cliente+produto, recusando ambiguidades.',
      ],
      ['Apague as linhas de exemplo (TESTE) antes de importar dados reais.'],
    ];
    return [
      ['Pedidos', [COLS.map((c) => c.h), ...rows]],
      ['Instruções', help],
    ];
  }
  const aviso = () =>
    typeof XLSX === 'undefined'
      ? '<div class="warnbox" style="margin-bottom:12px"><b>Excel indisponível:</b> a biblioteca SheetJS não foi encontrada. Salve <code>xlsx.full.min.js</code> na pasta <code>vendor/</code> (veja <code>vendor/LEIA-ME.txt</code>) ou abra com internet. Máquinas, Pedidos, Histórico e Sistema funcionam normalmente.</div>'
      : '';
  P.excel = { aviso, COLS, readFile, parseOrders, ordersAoa, machinesAoa, historyAoa, save, templateSheets };
})();
