/* Inventário de chapas: contagem física do zero e vínculo com o estoque que já existe.
   - O inventário fica na própria coleção "chapas" como registro escondido (registro: 'INVENTARIO', ativo: false),
     assim o servidor não precisa mudar e quem pode alterar o estoque pode contar.
   - Cada linha contada é gravada sozinha, com nova tentativa automática se outra pessoa gravou no mesmo instante
     (duas pessoas contando em celulares diferentes).
   - No fechamento, cada medida contada (papelão + medida, nos dois sentidos) é vinculada ao lote que já existe:
     o saldo vira o contado, com movimento "Ajuste · inventário" no histórico, e as reservas por OF continuam (limitadas ao saldo).
     Medida contada sem lote vira lote novo. Lote que não foi contado fica zerado (opcional), nunca é apagado. */
(function () {
  const P = window.PCP,
    U = P.util,
    COL = 'chapas',
    TIPO_REG = 'INVENTARIO';
  const ehInv = (r) => r && r.registro === TIPO_REG;
  const ehLote = (r) => r && r.ativo !== false && !r.registro && r.id !== 'mdmbox-sync';
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const chave = (tipo, a, b) =>
    `${String(tipo || '')
      .trim()
      .toUpperCase()}|${Math.min(+a, +b)}|${Math.max(+a, +b)}`;
  // Fornecedor comparável: "Papelão Norte" = "PN" = "papelao norte ltda". Ajuste APELIDOS para os seus fornecedores.
  const APELIDOS = { pn: 'norte', ps: 'sul', pl: 'leste', po: 'oeste' };
  function fornNorm(f) {
    const t = U.norm(String(f || '')).replace(/[^a-z0-9]/g, '');
    if (!t) return '';
    if (APELIDOS[t]) return APELIDOS[t];
    const s = t.replace(/^(papelao|papel|papeis)/, '').replace(/(ltda|sa|me|embalagens|industria)+$/, '');
    for (const v of Object.values(APELIDOS)) if (s.startsWith(v)) return v;
    return s.slice(0, 6);
  }

  // Lê, altera e grava a coleção; se outra pessoa gravou no mesmo instante, lê de novo e repete.
  async function alterar(fn) {
    for (let i = 0; ; i++) {
      const todos = await P.storage.load(COL),
        r = fn(todos);
      if (r === false) return null;
      try {
        await P.storage.save(COL, todos);
        return r;
      } catch (e) {
        if (!(e && e.pcpAviso && /Outra pessoa/.test(e.message)) || i >= 4) throw e;
        await espera(250 * (i + 1));
      }
    }
  }
  const quem = () => (P.session && P.session.usuario()) || '';

  async function lista() {
    return (await P.storage.load(COL))
      .filter(ehInv)
      .sort((a, b) => String(b.abertoEm).localeCompare(String(a.abertoEm)));
  }
  async function aberto() {
    return (await lista()).find((i) => i.status === 'ABERTO') || null;
  }
  async function abrir(nome) {
    const agora = U.nowISO();
    const inv = {
      id: U.uid('inv'),
      registro: TIPO_REG,
      ativo: false,
      versao: 1,
      criadoEm: agora,
      atualizadoEm: agora,
      nome: nome || `Inventário ${U.fmtDate(U.today())}`,
      status: 'ABERTO',
      abertoEm: agora,
      abertoPor: quem(),
      itens: [],
    };
    const r = await alterar((todos) => {
      if (todos.some((x) => ehInv(x) && x.status === 'ABERTO')) return false;
      todos.push(inv);
      return inv;
    });
    if (!r) throw new Error('Já existe um inventário aberto.');
    await P.history.log({
      entidade: COL,
      registroId: inv.id,
      rotulo: inv.nome,
      acao: 'inventário aberto',
      motivo: `${inv.nome} aberto por ${inv.abertoPor || '—'}`,
    });
    return r;
  }
  function validarItem(it) {
    const tipo = String(it.tipo || '')
        .trim()
        .toUpperCase(),
      a = Math.round(+it.largura),
      b = Math.round(+it.comprimento),
      q = Math.round(+it.quantidade);
    if (!tipo) throw new Error('Escolha o papelão.');
    if (!(a > 0) || !(b > 0)) throw new Error('Informe largura e comprimento em mm.');
    if (!(q >= 0)) throw new Error('Informe a quantidade contada.');
    return {
      tipo,
      fornecedor: String(it.fornecedor || '').trim(),
      largura: a,
      comprimento: b,
      quantidade: q,
      local: String(it.local || '').trim(),
      pedidoId: it.pedidoId || '',
      numeroOF: it.numeroOF || '',
      cliente: it.cliente || '',
      obs: String(it.obs || '').trim(),
    };
  }
  async function comInventario(invId, fn) {
    return alterar((todos) => {
      const inv = todos.find((x) => x.id === invId && ehInv(x));
      if (!inv) throw new Error('Inventário não encontrado.');
      if (inv.status !== 'ABERTO') throw new Error('Este inventário já foi fechado.');
      const r = fn(inv);
      inv.atualizadoEm = U.nowISO();
      inv.versao = (inv.versao || 1) + 1;
      return r;
    });
  }
  const adicionar = async (invId, it) => {
    const v = validarItem(it),
      linha = { id: U.uid('cnt'), ...v, contadoPor: quem(), em: U.nowISO() };
    return comInventario(invId, (inv) => {
      inv.itens = [...(inv.itens || []), linha];
      return linha;
    });
  };
  const editar = async (invId, itemId, it) => {
    const v = validarItem(it);
    return comInventario(invId, (inv) => {
      const i = (inv.itens || []).findIndex((x) => x.id === itemId);
      if (i < 0) throw new Error('Linha não encontrada (outra pessoa pode ter excluído).');
      inv.itens[i] = { ...inv.itens[i], ...v, editadoPor: quem(), editadoEm: U.nowISO() };
      return inv.itens[i];
    });
  };
  const remover = (invId, itemId) =>
    comInventario(invId, (inv) => {
      inv.itens = (inv.itens || []).filter((x) => x.id !== itemId);
      return true;
    });
  async function cancelar(invId, motivo) {
    await alterar((todos) => {
      const inv = todos.find((x) => x.id === invId && ehInv(x));
      if (!inv || inv.status !== 'ABERTO') return false;
      Object.assign(inv, {
        status: 'CANCELADO',
        canceladoEm: U.nowISO(),
        canceladoPor: quem(),
        motivoCancelamento: motivo || '',
      });
      return true;
    });
    await P.history.log({
      entidade: COL,
      registroId: invId,
      rotulo: 'Inventário',
      acao: 'inventário cancelado',
      motivo: motivo || 'Inventário cancelado; o estoque não foi alterado',
    });
  }

  // Soma por medida (papelão + medida), com o detalhe por fornecedor e por OF.
  function agrupar(itens) {
    const m = new Map();
    for (const it of itens || []) {
      const k = chave(it.tipo, it.largura, it.comprimento);
      const g = m.get(k) || {
        k,
        tipo: it.tipo,
        largura: it.largura,
        comprimento: it.comprimento,
        total: 0,
        linhas: 0,
        locais: new Set(),
        porForn: new Map(),
        porOF: new Map(),
      };
      g.total += it.quantidade || 0;
      g.linhas++;
      if (it.local) g.locais.add(it.local);
      const fk = fornNorm(it.fornecedor),
        f = g.porForn.get(fk) || { chave: fk, nome: it.fornecedor || '', qtd: 0 };
      f.qtd += it.quantidade || 0;
      if (!f.nome && it.fornecedor) f.nome = it.fornecedor;
      g.porForn.set(fk, f);
      if (it.pedidoId) {
        const o = g.porOF.get(it.pedidoId) || {
          pedidoId: it.pedidoId,
          numeroOF: it.numeroOF,
          cliente: it.cliente,
          qtd: 0,
        };
        o.qtd += it.quantidade || 0;
        g.porOF.set(it.pedidoId, o);
      }
      m.set(k, g);
    }
    return m;
  }

  // Compara o contado com o estoque e diz o que vai acontecer com cada lote.
  function conciliar(inv, todos, { zerarNaoContados = true } = {}) {
    const cont = agrupar(inv.itens),
      lotes = todos.filter(ehLote),
      porChave = new Map();
    for (const l of lotes) {
      const k = chave(l.tipo, l.largura, l.comprimento);
      if (!porChave.has(k)) porChave.set(k, []);
      porChave.get(k).push(l);
    }
    const linhas = [];
    for (const k of new Set([...cont.keys(), ...porChave.keys()])) {
      const g = cont.get(k),
        ls = (porChave.get(k) || []).slice().sort((a, b) => (b.quantidade || 0) - (a.quantidade || 0)),
        sistema = ls.reduce((s, l) => s + (l.quantidade || 0), 0);
      if (!g && !sistema) continue;
      const acoes = [],
        resto = [...ls];
      if (g) {
        const forns = [...g.porForn.values()].sort((a, b) => b.qtd - a.qtd);
        for (const f of forns) {
          let i = f.chave ? resto.findIndex((l) => fornNorm(l.fornecedor) === f.chave) : -1;
          if (i < 0 && (!f.chave || forns.length === 1)) i = resto.length ? 0 : -1; // sem fornecedor ou um só fornecedor: o lote principal da medida
          if (i < 0 && f.chave) i = resto.findIndex((l) => !fornNorm(l.fornecedor)); // lote sem fornecedor
          if (i >= 0) {
            const l = resto.splice(i, 1)[0];
            acoes.push({
              acao: 'AJUSTAR',
              loteId: l.id,
              de: l.quantidade || 0,
              para: f.qtd,
              fornecedor: f.nome || l.fornecedor || '',
              fornecedorAntes: l.fornecedor || '',
            });
          } else acoes.push({ acao: 'NOVO', loteId: null, de: 0, para: f.qtd, fornecedor: f.nome });
        }
      }
      for (const l of resto)
        if ((l.quantidade || 0) > 0)
          acoes.push(
            zerarNaoContados
              ? { acao: 'ZERAR', loteId: l.id, de: l.quantidade, para: 0, fornecedor: l.fornecedor || '' }
              : { acao: 'MANTER', loteId: l.id, de: l.quantidade, para: l.quantidade, fornecedor: l.fornecedor || '' }
          );
      const contado = g ? g.total : 0,
        depois = acoes.reduce((s, a) => s + a.para, 0) + resto.filter((l) => !(l.quantidade > 0)).length * 0;
      const ref = g || ls[0];
      linhas.push({
        k,
        tipo: (g ? g.tipo : ls[0].tipo) || '',
        largura: ref.largura,
        comprimento: ref.comprimento,
        contado,
        sistema,
        depois,
        diferenca: depois - sistema,
        acoes,
        locais: g ? [...g.locais] : [],
        porOF: g ? [...g.porOF.values()] : [],
        situacao: !g ? 'NAO_CONTADA' : !ls.length ? 'NOVA' : contado === sistema ? 'IGUAL' : 'DIFERENTE',
      });
    }
    linhas.sort(
      (a, b) =>
        String(a.tipo).localeCompare(String(b.tipo)) ||
        Math.min(a.largura, a.comprimento) - Math.min(b.largura, b.comprimento) ||
        Math.max(a.largura, a.comprimento) - Math.max(b.largura, b.comprimento)
    );
    const tot = (f) => linhas.reduce((s, l) => s + f(l), 0);
    return {
      linhas,
      resumo: {
        medidas: linhas.length,
        contadas: linhas.filter((l) => l.situacao !== 'NAO_CONTADA').length,
        iguais: linhas.filter((l) => l.situacao === 'IGUAL').length,
        diferentes: linhas.filter((l) => l.situacao === 'DIFERENTE').length,
        novas: linhas.filter((l) => l.situacao === 'NOVA').length,
        naoContadas: linhas.filter((l) => l.situacao === 'NAO_CONTADA').length,
        totalContado: tot((l) => l.contado),
        totalSistema: tot((l) => l.sistema),
        totalDepois: tot((l) => l.depois),
      },
    };
  }

  // Fecha o inventário e atualiza o estoque.
  async function fechar(invId, { zerarNaoContados = true } = {}) {
    const todos = await P.storage.load(COL),
      inv = todos.find((x) => x.id === invId && ehInv(x));
    if (!inv) throw new Error('Inventário não encontrado.');
    if (inv.status !== 'ABERTO') throw new Error('Este inventário já foi fechado.');
    if (!(inv.itens || []).length) throw new Error('Nenhuma chapa foi contada ainda.');
    const { linhas, resumo } = conciliar(inv, todos, { zerarNaoContados }),
      agora = U.nowISO(),
      usu = quem(),
      ref = { id: inv.id, nome: inv.nome, em: agora };
    const porId = new Map(todos.map((x) => [x.id, x])),
      items = [];
    let ajustados = 0,
      novos = 0,
      zerados = 0,
      conferidos = 0;
    for (const ln of linhas) {
      for (const a of ln.acoes) {
        if (a.acao === 'MANTER') continue;
        const ofs = ln.porOF.map((o) => ({ ...o }));
        if (a.loteId) {
          const l = porId.get(a.loteId),
            movs = [...(l.movimentos || [])];
          if (a.para !== a.de)
            movs.push({
              em: agora,
              usuario: usu,
              tipo: 'AJUSTE',
              qtd: a.para - a.de,
              origem: 'inventario',
              obs: `${inv.nome}: ${U.fmtNum(a.de)} → ${U.fmtNum(a.para)}${a.acao === 'ZERAR' ? ' (não encontrada na contagem)' : ''}`,
            });
          // reservas: as que já existiam (limitadas ao novo saldo) + as OFs marcadas na contagem
          let reservas = (l.reservas || []).map((r) => ({ ...r }));
          if (a.acao === 'AJUSTAR')
            for (const o of ofs)
              if (!reservas.some((r) => r.pedidoId === o.pedidoId))
                reservas.push({
                  pedidoId: o.pedidoId,
                  numeroOF: o.numeroOF,
                  cliente: o.cliente,
                  qtd: o.qtd,
                  em: agora,
                  origem: 'inventario',
                });
          let sobra = a.para;
          reservas = reservas
            .map((r) => {
              const q = Math.min(r.qtd || 0, sobra);
              sobra -= q;
              return { ...r, qtd: q };
            })
            .filter((r) => r.qtd > 0);
          const data = {
            quantidade: a.para,
            reservas,
            movimentos: movs,
            ultimoInventario: ref,
            ...(a.acao === 'AJUSTAR' && ln.locais.length ? { local: ln.locais.join(', ') } : {}),
            ...(a.acao === 'AJUSTAR' && !l.fornecedor && a.fornecedor ? { fornecedor: a.fornecedor } : {}),
            ...(!reservas.length && (l.reservas || []).length ? { destino: '' } : {}),
          };
          items.push({ id: l.id, data });
          if (a.acao === 'ZERAR') zerados++;
          else if (a.para !== a.de) ajustados++;
          else conferidos++;
        } else {
          let sobra = a.para;
          const reservas = ofs
            .map((o) => {
              const q = Math.min(o.qtd, sobra);
              sobra -= q;
              return {
                pedidoId: o.pedidoId,
                numeroOF: o.numeroOF,
                cliente: o.cliente,
                qtd: q,
                em: agora,
                origem: 'inventario',
              };
            })
            .filter((r) => r.qtd > 0);
          items.push({
            data: {
              tipo: ln.tipo,
              fornecedor: a.fornecedor || '',
              largura: ln.largura,
              comprimento: ln.comprimento,
              quantidade: a.para,
              origem: 'INVENTARIO',
              nf: '',
              destino: reservas.length ? [...new Set(reservas.map((r) => r.cliente).filter(Boolean))].join(', ') : '',
              reservas,
              local: ln.locais.join(', '),
              obs: '',
              entradaEm: agora,
              ultimoInventario: ref,
              movimentos: [
                {
                  em: agora,
                  usuario: usu,
                  tipo: 'ENTRADA',
                  qtd: a.para,
                  origem: 'inventario',
                  obs: `Contada no ${inv.nome}`,
                },
              ],
            },
          });
          novos++;
        }
      }
    }
    const resultado = { ...resumo, ajustados, novos, zerados, conferidos, zerarNaoContados };
    items.push({ id: inv.id, data: { status: 'FECHADO', fechadoEm: agora, fechadoPor: usu, resultado } });
    await P.repo(COL).importMany(items, {
      motivo: `${inv.nome} fechado: ${ajustados} ajustado(s), ${novos} novo(s), ${zerados} zerado(s), ${conferidos} sem diferença`,
    });
    return resultado;
  }

  P.inventarioChapas = {
    lista,
    aberto,
    abrir,
    adicionar,
    editar,
    remover,
    cancelar,
    agrupar,
    conciliar,
    fechar,
    chave,
    fornNorm,
    ehInv,
    ehLote,
  };
})();
