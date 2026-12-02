/* Sincronização do Estoque de chapas com o MDMBox.
   Fonte: a exportação da tela Estoque → Chapas → Consulta chapas / OC (arquivo ConsChpOC.xls), que o MDMBox grava em
   \\<servidor>\MDMBox\Temp\<usuário>\. O servidor do PCP acha o arquivo mais novo e o navegador lê com o SheetJS.
   Regra: o MDMBox manda no saldo. Cada chapa do MDMBox (chave) vira um lote aqui; quando o saldo muda, fica um movimento
   "Ajuste · MDMBox" no histórico do lote. As reservas por OF feitas no PCP são mantidas. */
(function () {
  const P = window.PCP,
    U = P.util,
    COL = 'chapas',
    SYNC_ID = 'mdmbox-sync';
  const SNAP = () => window.PCP_CHAPAS_MDMBOX || { lotes: [] };

  // ---------- papelão ----------
  // "ONDA B-40 PNR" → "B-40 PNR"
  const codigoDoPapelao = (s) =>
    String(s || '')
      .toUpperCase()
      .replace(/\s+-\s+.*$/, '')
      .replace(/^ONDA\s+/, '')
      .replace(/\s+/g, ' ')
      .trim();
  // Código usado nos pedidos: B-40 → B2E40, C-50 → C2E50, BC-60 → BC60.
  function tipoDoPapelao(cod) {
    const m = codigoDoPapelao(cod).match(/^(BC|B|C|E)-(\d{2})/);
    if (!m) return codigoDoPapelao(cod).split(' ')[0] || '';
    return m[1] === 'BC' ? 'BC' + m[2] : m[1] + '2E' + m[2];
  }
  const META_PAPEL = () => {
    const o = {};
    for (const l of SNAP().lotes) o[l.codigo] = { nome: l.nomePapel, gramatura: l.gramatura, onda: l.onda };
    return o;
  };
  // Fornecedor pelo nome do papel ou pela sigla do papelão no ERP (ex.: "B-40 PNR" → Papelão Norte). Siglas fictícias de exemplo.
  const SIGLAS = { N: 'Papelão Norte', S: 'Papelão Sul', L: 'Papelão Leste', O: 'Papelão Oeste' };
  function fornecedorDoPapel(cod, nome) {
    const t = String(nome || '').toUpperCase(),
      suf = codigoDoPapelao(cod).split(' ')[1] || '';
    for (const f of Object.values(SIGLAS))
      if (t.includes(f.toUpperCase().replace('Ã', 'A')) || t.includes(f.toUpperCase())) return f;
    const m = suf.match(/^P([NSLO])/);
    return m ? SIGLAS[m[1]] : '';
  }
  // Gramatura (g/m²) aproximada quando o papelão não está na tabela: pela onda e pelo número.
  const gramaturaPadrao = (cod) => {
    const m = codigoDoPapelao(cod).match(/^(BC|B|C)-(\d{2})/);
    if (!m) return 340;
    return m[1] === 'BC' ? 600 : m[1] === 'C' ? (+m[2] >= 70 ? 514 : 412) : +m[2] >= 60 ? 426 : +m[2] >= 50 ? 400 : 340;
  };

  // ---------- leitura da planilha ConsChpOC ----------
  const NUM = (v) => {
    if (typeof v === 'number') return v;
    const s = String(v ?? '').trim();
    if (!s) return 0;
    const t = /,\d{1,3}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/\./g, '');
    const x = +t;
    return isFinite(x) ? x : 0;
  };
  const H = (s) => U.norm(String(s || '')).replace(/[^a-z0-9]/g, '');
  const CAMPOS = {
    chave: ['chave'],
    onda: ['onda'],
    papelao: ['papelao'],
    larg: ['larg', 'largura'],
    comp: ['comp', 'comprimento'],
    saldo: ['saldochp', 'saldo', 'saldochapa', 'qtfisica'],
    saldoReserva: ['saldocreserva', 'saldocomreserva'],
    reservaSaida: ['qtreservasaida', 'reservasaida'],
    reservaEntrada: ['qtreservaentrada', 'reservaentrada'],
    aReceber: ['areceber'],
  };
  // linhas: matriz (array de arrays). Devolve { itens, fornecedores } ou lança erro amigável.
  function lerConsulta(linhas) {
    const hi = linhas.findIndex((r) => {
      const h = (r || []).map(H);
      return h.includes('papelao') && (h.includes('larg') || h.includes('largura')) && h.includes('chave');
    });
    if (hi < 0)
      throw new Error(
        'Este arquivo não é a Consulta de chapas / OC do MDMBox (não achei as colunas Chave, Papelão e Larg).'
      );
    const cab = linhas[hi].map(H),
      col = {};
    for (const [k, al] of Object.entries(CAMPOS)) {
      const i = cab.findIndex((h) => al.includes(h));
      if (i >= 0) col[k] = i;
    }
    if (col.saldo == null) throw new Error('Não achei a coluna "Saldo Chp" na planilha do MDMBox.');
    const fornIdx =
      col.aReceber != null ? cab.map((h, i) => (i > col.aReceber && h ? i : -1)).filter((i) => i >= 0) : [];
    const fornecedores = fornIdx.map((i) => String(linhas[hi][i]).trim());
    const itens = [];
    for (const r of linhas.slice(hi + 1)) {
      if (!r) continue;
      const pap = String(r[col.papelao] ?? '').trim(),
        larg = Math.round(NUM(r[col.larg])),
        comp = Math.round(NUM(r[col.comp]));
      if (!pap || !(larg > 0) || !(comp > 0)) continue;
      const g = (k) => (col[k] == null ? 0 : Math.round(NUM(r[col[k]])));
      const porFornecedor = {};
      fornIdx.forEach((i, k) => {
        const q = Math.round(NUM(r[i]));
        if (q) porFornecedor[fornecedores[k]] = q;
      });
      itens.push({
        chave: g('chave'),
        onda: String(r[col.onda] ?? '').trim(),
        codigo: codigoDoPapelao(pap),
        largura: larg,
        comprimento: comp,
        saldo: g('saldo'),
        saldoComReserva: g('saldoReserva'),
        reserva: g('reservaSaida'),
        reservaEntrada: g('reservaEntrada'),
        aReceber: g('aReceber'),
        porFornecedor,
      });
    }
    if (!itens.length) throw new Error('A planilha do MDMBox veio sem linhas de chapas.');
    return { itens, fornecedores, temAReceber: col.aReceber != null };
  }
  function lerArquivo(buf, nome) {
    let linhas = null,
      erro = null;
    if (window.XLSX) {
      try {
        const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
        linhas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
      } catch (e) {
        erro = e;
      }
    }
    if ((!linhas || !linhas.length) && P.xlsLegado) {
      try {
        const r = P.xlsLegado.read(buf);
        linhas = Array.isArray(r)
          ? r
          : (r && (r.rows || r.linhas || (r.sheets && r.sheets[0] && r.sheets[0].rows))) || null;
      } catch (e) {
        erro = erro || e;
      }
    }
    if (!linhas || !linhas.length)
      throw new Error(`Não consegui ler ${nome || 'o arquivo'}${erro ? ': ' + erro.message : ''}.`);
    return lerConsulta(linhas);
  }
  // Posição física (relatório), já convertida em js/data/chapas-mdmbox.js.
  function itensDaPosicao(snap = SNAP()) {
    return {
      itens: snap.lotes.map((l) => ({
        chave: l.chave,
        onda: l.onda,
        codigo: l.codigo,
        largura: l.largura,
        comprimento: l.comprimento,
        saldo: l.qtFisica,
        saldoComReserva: l.qtSaldo,
        reserva: l.qtReserva,
        vincos: l.vincos,
        ultMov: l.ultMov,
        gramatura: l.gramatura,
        nomePapel: l.nomePapel,
      })),
      temAReceber: false,
    };
  }

  // ---------- aplicar no estoque ----------
  const chaveMedida = (cod, l, c) => `${codigoDoPapelao(cod)}|${l}|${c}`;
  const reservadoPCP = (l) => (l.reservas || []).reduce((s, r) => s + (r.qtd || 0), 0);
  async function status() {
    return (await P.storage.load(COL)).find((r) => r.id === SYNC_ID) || null;
  }

  // origem: { fonte: 'consulta'|'posicao'|'manual', arquivo, modificado (ISO do arquivo), usuario }
  async function aplicar(lido, origem = {}) {
    const todos = await P.storage.load(COL),
      agora = U.nowISO(),
      quem = (P.session && P.session.usuario()) || '';
    const st = todos.find((r) => r.id === SYNC_ID);
    if (
      !origem.forcar &&
      st &&
      origem.modificado &&
      st.modificado &&
      origem.modificado <= st.modificado &&
      origem.fonte === st.fonte
    )
      return { semNovidade: true, status: st };
    const lotes = todos.filter((r) => r.ativo !== false && r.id !== SYNC_ID);
    const porChave = new Map(),
      porMedida = new Map();
    for (const l of lotes) {
      if (l.mdm && l.mdm.chave) porChave.set(l.mdm.chave, l);
      if (l.origem === 'MDMBOX') porMedida.set(chaveMedida(l.papelao || l.tipo, l.largura, l.comprimento), l);
    }
    const meta = META_PAPEL(),
      snapPorChave = new Map(SNAP().lotes.map((l) => [l.chave, l]));
    const items = [],
      vistos = new Set();
    let novos = 0,
      alterados = 0,
      zerados = 0;
    const rotulo = origem.fonte === 'posicao' ? 'posição física' : 'consulta de chapas';
    for (const it of lido.itens) {
      const k = chaveMedida(it.codigo, it.largura, it.comprimento);
      const l = (it.chave && porChave.get(it.chave)) || porMedida.get(k);
      if (!l && !(it.saldo > 0) && !(it.aReceber > 0)) continue;
      const sp = snapPorChave.get(it.chave) || {},
        mp = meta[it.codigo] || {};
      const antes = l ? l.mdm || {} : {};
      const mdm = {
        ...antes,
        chave: it.chave || antes.chave || 0,
        reserva: it.reserva || 0,
        saldoComReserva: it.saldoComReserva,
        vincos: it.vincos || antes.vincos || sp.vincos || null,
        ultMov: it.ultMov || antes.ultMov || sp.ultMov || '',
        sincronizadoEm: agora,
        fonte: origem.fonte || '',
      };
      if (lido.temAReceber) {
        mdm.aReceber = it.aReceber || 0;
        mdm.porFornecedor = it.porFornecedor || {};
        mdm.reservaEntrada = it.reservaEntrada || 0;
      }
      const gram = it.gramatura || sp.gramatura || mp.gramatura || (l && l.gramatura) || gramaturaPadrao(it.codigo);
      const base = {
        tipo: tipoDoPapelao(it.codigo),
        papelao: it.codigo,
        nomePapel: it.nomePapel || sp.nomePapel || mp.nome || (l && l.nomePapel) || '',
        onda: it.onda || sp.onda || mp.onda || '',
        gramatura: gram,
        fornecedor: fornecedorDoPapel(it.codigo, it.nomePapel || sp.nomePapel || mp.nome),
        largura: it.largura,
        comprimento: it.comprimento,
        origem: 'MDMBOX',
        mdm,
      };
      if (l) {
        vistos.add(l.id);
        const q0 = l.quantidade || 0,
          q1 = Math.max(0, it.saldo || 0),
          movs = [...(l.movimentos || [])];
        let reservas = l.reservas || [];
        if (q1 !== q0) {
          movs.push({
            em: agora,
            usuario: quem,
            tipo: 'AJUSTE',
            qtd: q1 - q0,
            origem: 'mdmbox',
            obs: `MDMBox (${rotulo}): ${U.fmtNum(q0)} → ${U.fmtNum(q1)}`,
          });
          alterados++;
        }
        if (reservadoPCP({ reservas }) > q1) {
          let sobra = q1;
          reservas = reservas
            .map((r) => {
              const q = Math.min(r.qtd, sobra);
              sobra -= q;
              return { ...r, qtd: q };
            })
            .filter((r) => r.qtd > 0);
        }
        items.push({
          id: l.id,
          data: {
            ...base,
            quantidade: q1,
            reservas,
            destino: reservas.length ? l.destino : l.destino && (l.reservas || []).length ? '' : l.destino || '',
            movimentos: movs,
          },
        });
      } else {
        novos++;
        items.push({
          data: {
            ...base,
            quantidade: Math.max(0, it.saldo || 0),
            nf: '',
            destino: '',
            reservas: [],
            obs: '',
            entradaEm: agora,
            movimentos: [
              {
                em: agora,
                usuario: quem,
                tipo: 'ENTRADA',
                qtd: Math.max(0, it.saldo || 0),
                origem: 'mdmbox',
                obs: `Saldo trazido do MDMBox (${rotulo}, chave ${it.chave || '—'})`,
              },
            ],
          },
        });
      }
    }
    // Chapas do MDMBox que sumiram da lista: no MDMBox o saldo zerou (e não há OC a receber).
    for (const l of lotes) {
      if (l.origem !== 'MDMBOX' || vistos.has(l.id)) continue;
      const temAlgo = (l.quantidade || 0) > 0 || (lido.temAReceber && l.mdm && l.mdm.aReceber > 0);
      if (!temAlgo) continue;
      const mdm = { ...(l.mdm || {}), sincronizadoEm: agora, reserva: 0 };
      if (lido.temAReceber) {
        mdm.aReceber = 0;
        mdm.porFornecedor = {};
      }
      const movs = [...(l.movimentos || [])];
      if (l.quantidade)
        movs.push({
          em: agora,
          usuario: quem,
          tipo: 'AJUSTE',
          qtd: -l.quantidade,
          origem: 'mdmbox',
          obs: `MDMBox (${rotulo}): não aparece mais com saldo → 0`,
        });
      items.push({ id: l.id, data: { quantidade: 0, reservas: [], mdm, movimentos: movs } });
      if (l.quantidade) zerados++;
    }
    const resumo = { novos, alterados, zerados, linhas: lido.itens.length };
    const novoSt = {
      fonte: origem.fonte || '',
      arquivo: origem.arquivo || '',
      modificado: origem.modificado || agora,
      aplicadoEm: agora,
      usuario: quem,
      ...resumo,
    };
    if (st) items.push({ id: SYNC_ID, data: novoSt });
    else items.push({ data: { id: SYNC_ID, ...novoSt } });
    // importMany cria com id novo; o registro de controle precisa do id fixo e de ativo:false (não aparece como lote).
    const n = await P.repo(COL).importMany(
      items.filter((x) => !(x.data.id === SYNC_ID && !x.id)),
      { motivo: `Sincronização com o MDMBox — ${rotulo}${origem.arquivo ? ' (' + origem.arquivo + ')' : ''}` }
    );
    if (!st) {
      const a = await P.storage.load(COL);
      a.push({ id: SYNC_ID, ativo: false, versao: 1, criadoEm: agora, atualizadoEm: agora, ...novoSt });
      await P.storage.save(COL, a);
    }
    return { ...resumo, registros: n, status: novoSt };
  }

  // ---------- servidor ----------
  const modoServidor = () => P.auth && P.auth.modo === 'servidor';
  const podeSincronizar = () => !P.auth || P.auth.podeGravar(COL);
  async function infoServidor() {
    const r = await fetch('api/mdmbox/chapas', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'X-PCP': '1' },
    });
    let j = {};
    try {
      j = await r.json();
    } catch (e) {
      /* sem corpo */
    }
    if (r.status === 404)
      return {
        ok: false,
        antigo: true,
        motivo: 'O servidor do PCP é de uma versão antiga: atualize também a pasta "servidor" e reinicie o servidor.',
      };
    if (r.ok && j.existe === false) return { ok: false, semArquivo: true, motivo: j.erro, pasta: j.pasta };
    return r.ok && j.existe ? { ok: true, ...j } : { ok: false, motivo: j.erro || `Erro ${r.status}` };
  }
  let rodando = false,
    ultimo = null;
  async function sincronizarDoServidor({ forcar = false } = {}) {
    if (!modoServidor()) return { ok: false, motivo: 'A atualização automática só funciona com o servidor do PCP.' };
    if (!podeSincronizar()) return { ok: false, motivo: 'Seu usuário só visualiza o estoque de chapas.' };
    if (rodando) return { ok: false, motivo: 'Já está atualizando.' };
    rodando = true;
    try {
      const info = await infoServidor();
      if (!info.ok) return (ultimo = info);
      const st = await status();
      if (!forcar && st && st.fonte === 'consulta' && st.modificado >= info.modificado)
        return (ultimo = { ok: true, semNovidade: true, info, status: st });
      const r = await fetch('api/mdmbox/chapas?baixar=1', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-PCP': '1' },
      });
      if (!r.ok) return (ultimo = { ok: false, motivo: `Não consegui baixar o arquivo do MDMBox (erro ${r.status}).` });
      const lido = lerArquivo(await r.arrayBuffer(), info.arquivo);
      const res = await aplicar(lido, {
        fonte: 'consulta',
        arquivo: info.arquivo,
        modificado: info.modificado,
        forcar,
      });
      ultimo = { ok: true, info, ...res };
      if (!res.semNovidade) window.dispatchEvent(new CustomEvent('pcp:chapas-mdmbox', { detail: ultimo }));
      return ultimo;
    } catch (e) {
      return (ultimo = { ok: false, motivo: e.message });
    } finally {
      rodando = false;
    }
  }
  let timer = null;
  function iniciar() {
    if (timer || !modoServidor() || !podeSincronizar()) return;
    const vez = () => sincronizarDoServidor().catch(() => {});
    setTimeout(vez, 4000);
    timer = setInterval(vez, 60000);
  }

  P.mdmboxChapas = {
    codigoDoPapelao,
    tipoDoPapelao,
    fornecedorDoPapel,
    gramaturaPadrao,
    lerConsulta,
    lerArquivo,
    itensDaPosicao,
    aplicar,
    status,
    infoServidor,
    sincronizarDoServidor,
    iniciar,
    ultimo: () => ultimo,
    SYNC_ID,
  };
})();
