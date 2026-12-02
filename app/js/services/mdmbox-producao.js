/* Produção lida do MDMBox (Consulta geral da produção → Apontamentos → Exportar).
   1) Grava os apontamentos novos/revisados em "Produção importada" (mesma regra da importação manual: Chave origem do MDMBox).
   2) Leva cada apontamento das máquinas para a Programação diária e os Indicadores:
      - acha o cartão da mesma OF na mesma etapa (riscador, flexo, corte e vinco, coladeira) e marca ✓ feito com a quantidade do MDMBox;
      - se fez menos de 90% do cartão, cria o cartão do restante no próximo dia útil (igual ao ✓ Feito manual);
      - se o cartão já tinha sido marcado à mão, a quantidade passa a ser a do MDMBox (sem contar duas vezes nos Indicadores);
      - sem cartão: entra nos Indicadores como "feito fora da programação".
   O código 8 (ACABAMENTO/EXP) é a finalização do PCP: fica só em Produção importada (feito/falta dos pedidos), não é máquina. */
(function () {
  const P = window.PCP,
    U = P.util,
    CFG = 'mdmbox_producao',
    MAP_KEY = 'producao_mapa_maquinas_v1',
    TOL = 0.9;
  const S = () => P.producaoImportada,
    G = () => P.programacao;
  const conv = (q, ppc) => (ppc > 1 ? Math.round(q / ppc) : q);
  // Equivalência padrão MDMBox → código do PCP (LEIA-ME-NOMES-OFICIAIS). O vínculo salvo em Produção importada tem prioridade.
  const PADRAO_MDM = {
    'FLEXO 1830X600': 'IMP-01',
    'FLEXO 1830X6': 'IMP-01',
    'FLEXO XY 2000X830': 'IMP-02',
    'FLEXO XY 2000': 'IMP-02',
    'FLEXO 2300X1200': 'IMP-03',
    'CORTADORA 2500 CORTE E VINCO': 'CV-01',
    'RISCADOR PRINCIPAL': 'RISC-01',
    'COLADEIRA COLATEC': 'COL-01',
    'COLADEIRA COLATEC': 'COL-01',
    'COLAGEM MANUAL': 'COL-MANUAL-01',
    'RISCADOR 1': 'RISC-02',
    'RISCADOR 2': 'RISC-03',
  };
  function maquinaPadrao(nome, maquinas) {
    const N = S().normalizeMachine,
      k = Object.keys(PADRAO_MDM).find((x) => N(x) === N(nome || ''));
    const m = k && maquinas.find((y) => y.ativo !== false && y.codigo === PADRAO_MDM[k]);
    return m ? m.id : '';
  }

  // Etapa do apontamento: pela classe da máquina no cadastro; se não estiver vinculada, pelo nome do MDMBox.
  function ordemDoApontamento(a, maquinas, params) {
    const m = maquinas.find((x) => x.id === a.maquinaId);
    if (m && G()) {
      const x = G().paramMaquina(m, params || {});
      if (x && x.cls && G().ORDEM_CLASSE[x.cls]) return G().ORDEM_CLASSE[x.cls];
    }
    const t = U.norm(a.maquina || '');
    if (/riscad/.test(t)) return 1;
    if (/flexo|flexomaq|impress/.test(t)) return 2;
    if (/corte|vinco|\bcv\b|rotativ|plana/.test(t)) return 3;
    if (/colad/.test(t)) return 4;
    return 0;
  }

  // ---------- leitura ----------
  function lerArquivo(buf) {
    let aoa = null,
      erro = null;
    if (window.XLSX) {
      try {
        const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false });
        const ops = wb.SheetNames.map((n) =>
          XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: false })
        );
        ops.sort((a, b) => ((S().header(b) || {}).score || 0) - ((S().header(a) || {}).score || 0));
        aoa = ops[0];
      } catch (e) {
        erro = e;
      }
    }
    if ((!aoa || !aoa.length) && P.xlsLegado) {
      try {
        aoa = P.xlsLegado.read(buf);
      } catch (e) {
        erro = erro || e;
      }
    }
    if (!aoa || !aoa.length)
      throw new Error('Não consegui ler a exportação da produção' + (erro ? ': ' + erro.message : '.'));
    return aoa;
  }

  async function cfg() {
    const c = (await P.storage.load('config')).find((x) => x.chave === CFG && x.ativo !== false);
    return c ? { ...c.valor } : null;
  }
  async function salvarCfg(v) {
    const repo = P.repo('config'),
      atual = (await repo.list()).find((x) => x.chave === CFG);
    if (atual) await repo.update(atual.id, { valor: v }, { motivo: 'Leitura da produção do MDMBox' });
    else await repo.create({ chave: CFG, valor: v }, { motivo: 'Leitura da produção do MDMBox ligada' });
  }

  // ---------- 1) apontamentos ----------
  async function importarApontamentos(aoa, arquivo) {
    const repo = P.repo('apontamentosImportados');
    const [existentes, maquinas, pedidos, config] = await Promise.all([
      repo.list({ inativos: true }),
      P.repo('maquinas').list(),
      P.repo('pedidos').list(),
      P.storage.load('config'),
    ]);
    const mapa = { ...((config.find((x) => x.chave === MAP_KEY) || {}).valor || {}) };
    const prev = S().parse(aoa, { existing: existentes, machines: maquinas, orders: pedidos, machineMap: mapa });
    if (prev.fatal.length) throw new Error(prev.fatal.join(' '));
    for (const r of prev.rows)
      if (!r.data.maquinaId && !S().isFinalizacao(r.data)) {
        r.data.maquinaId = maquinaPadrao(r.data.maquina, maquinas);
        if (r.data.maquinaId) r.warnings = r.warnings.filter((w) => !/Máquina não vinculada/.test(w));
      }
    const porOrigem = new Map(existentes.filter((x) => x.chaveOrigem).map((x) => [String(x.chaveOrigem), x])),
      chaves = new Set(existentes.map((x) => x.chave));
    const novos = prev.rows
      .filter((r) => !r.errors.length && !r.duplicate)
      .filter((r) => {
        const o = r.data.chaveOrigem && porOrigem.get(r.data.chaveOrigem);
        return o ? S().fingerprint(o) !== S().fingerprint(r.data) : !chaves.has(r.data.chave);
      });
    const agora = U.nowISO();
    const itens = novos.map((r) => {
      const o = r.data.chaveOrigem && porOrigem.get(r.data.chaveOrigem);
      return {
        id: o ? o.id : undefined,
        data: {
          ...r.data,
          arquivoOrigem: arquivo,
          importadoEm: agora,
          tipoApontamento: S().classify(r.data),
          origem: 'MDMBOX_AUTO',
          observacaoImportacao: r.warnings.join('; '),
          ...(o ? { aplicadoProgramacao: o.aplicadoProgramacao || null, revisado: true } : {}),
        },
      };
    });
    if (itens.length) await repo.importMany(itens, { motivo: 'Produção lida do MDMBox: ' + arquivo });
    return {
      linhas: prev.rows.length,
      novos: itens.filter((i) => !i.id).length,
      revisados: itens.filter((i) => i.id).length,
      erros: prev.rows.filter((r) => r.errors.length).length,
    };
  }

  // ---------- 2) programação e indicadores ----------
  async function aplicarNaProgramacao({ desde }) {
    const podeProg = !P.auth || (P.auth.podeGravar('programacao') && P.auth.podeGravar('producao'));
    if (!podeProg || !G()) return { feitos: 0, corrigidos: 0, fora: 0, semMaquina: 0, pulado: true };
    const [apont, cards, producao, maquinas, pedidos, metas, params] = await Promise.all([
      P.storage.load('apontamentosImportados'),
      P.storage.load('programacao'),
      P.storage.load('producao'),
      P.repo('maquinas').list(),
      P.repo('pedidos').list(),
      P.repo('metasMaquinas').list(),
      G().lerParametros(),
    ]);
    const I = P.indicadores,
      hoje = U.today(),
      agora = U.nowISO(),
      quem = 'MDMBox';
    const ped = new Map(pedidos.map((o) => [o.id, o]));
    // Apontamentos das máquinas ainda não levados para a programação (os revisados voltam: a quantidade pode ter mudado).
    const pend = apont.filter(
      (a) =>
        a.ativo !== false &&
        !S().isFinalizacao(a) &&
        a.data &&
        a.data >= desde &&
        a.data <= hoje &&
        (!a.aplicadoProgramacao || a.revisado) &&
        a.quantidade >= 0
    );
    if (!pend.length) return { feitos: 0, corrigidos: 0, fora: 0, semMaquina: 0 };
    const unidade = (maqId, dia) => {
      const meta = I && I.metaNaData(metas, maqId, dia),
        m = maquinas.find((x) => x.id === maqId);
      return (meta && meta.unidade) || (I && m && I.unidadeMaquina(m)) || 'Caixas';
    };
    const prodPorOrigem = new Map(
      producao.filter((r) => r.ativo !== false && r.chaveOrigem).map((r) => [String(r.chaveOrigem), r])
    );
    const prodItens = [],
      marcarApont = [],
      fora = [],
      cardsAntes = new Map(cards.map((c) => [c.id, JSON.stringify(c)]));
    let feitos = 0,
      corrigidos = 0,
      semMaquina = 0;
    const novoProd = (a, c, extra = {}) => {
      const ppc = (c && c.ppc) || 1,
        o = ped.get(a.pedidoId);
      return {
        data: a.data,
        maquinaId: a.maquinaId,
        quantidade: conv(Math.round(a.quantidade), ppc),
        unidade: unidade(a.maquinaId, a.data),
        pedidoId: a.pedidoId || '',
        operacao: (c && c.etapaNome) || a.maquina || '',
        observacao: [
          `MDMBox: ${a.maquina} · OF ${a.numeroOF}${o ? '' : ' (OF não cadastrada no PCP)'}`,
          a.operador ? 'operador ' + a.operador : '',
          a.refugo ? `refugo ${a.refugo}` : '',
          ppc > 1 ? `${a.quantidade} peças = ${conv(a.quantidade, ppc)} jogos` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        informadoPor: quem,
        origem: 'mdmbox',
        chaveOrigem: String(a.chaveOrigem || a.chave),
        programacaoId: c ? c.id : '',
        ...extra,
      };
    };
    const gravarProd = (a, c) => {
      const ja = prodPorOrigem.get(String(a.chaveOrigem || a.chave)),
        v = novoProd(a, c);
      prodItens.push(ja ? { id: ja.id, data: v } : { data: v });
      return ja ? ja.id : null;
    };

    // Agrupa por OF + etapa: vários apontamentos da mesma etapa somam no mesmo cartão.
    const grupos = new Map();
    for (const a of pend) {
      if (!a.maquinaId) {
        semMaquina++;
        continue;
      }
      const ordem = ordemDoApontamento(a, maquinas, params),
        k = `${a.pedidoId || 'OF' + a.numeroOF}|${ordem}`;
      if (!grupos.has(k)) grupos.set(k, { pedidoId: a.pedidoId, ordem, itens: [] });
      grupos.get(k).itens.push(a);
    }
    for (const g of grupos.values()) {
      g.itens.sort((x, y) => String(x.inicio || x.data).localeCompare(String(y.inicio || y.data)));
      const doGrupo =
        g.pedidoId && g.ordem
          ? cards.filter((c) => c.ativo !== false && c.pedidoId === g.pedidoId && c.ordemEtapa === g.ordem)
          : [];
      const maqs = new Set(g.itens.map((a) => a.maquinaId)),
        novos = g.itens.filter((a) => !a.aplicadoProgramacao || a.aplicadoProgramacao === 'fora');
      const revisados = g.itens.filter((a) => a.aplicadoProgramacao && a.aplicadoProgramacao !== 'fora');
      // Revisões de apontamentos já aplicados: só corrige o lançamento nos Indicadores e o total do cartão.
      for (const a of revisados) {
        const c = cards.find((x) => x.id === a.aplicadoProgramacao);
        gravarProd(a, c);
        marcarApont.push({ id: a.id, data: { revisado: false } });
        if (c) {
          const tot = apont
            .filter((x) => x.aplicadoProgramacao === c.id && x.ativo !== false)
            .reduce((s, x) => s + (x.id === a.id ? a.quantidade : x.quantidade), 0);
          c.qtdFeita = tot;
          corrigidos++;
        }
      }
      if (!novos.length) continue;
      const soma = novos.reduce((s, a) => s + Math.round(a.quantidade || 0), 0),
        dia = novos.reduce((m, a) => (a.data > m ? a.data : m), '');
      const chavesNovas = novos.map((a) => String(a.chaveOrigem || a.chave));
      // a) cartão já marcado à mão (sem MDMBox): o MDMBox passa a valer, sem duplicar nos Indicadores.
      const manual = doGrupo
        .filter((c) => c.concluido && c.origemFeito !== 'mdmbox' && !(c.mdmChaves || []).length)
        .sort(
          (x, y) =>
            maqs.has(y.maquinaId) - maqs.has(x.maquinaId) ||
            String(y.dataFeita || y.data).localeCompare(String(x.dataFeita || x.data))
        )[0];
      // b) cartão em aberto: o da mesma máquina primeiro, depois o mais antigo.
      const aberto = doGrupo
        .filter((c) => !c.concluido)
        .sort(
          (x, y) =>
            maqs.has(y.maquinaId) - maqs.has(x.maquinaId) ||
            String(x.data).localeCompare(String(y.data)) ||
            (x.sequencia || 0) - (y.sequencia || 0)
        )[0];
      // c) cartão que o MDMBox já tinha concluído antes (apontamento de outro dia da mesma etapa): soma nele.
      const jaMdm = doGrupo
        .filter((c) => c.concluido && c.origemFeito === 'mdmbox')
        .sort((x, y) => String(y.dataFeita).localeCompare(String(x.dataFeita)))[0];
      if (manual) {
        const pr = producao.find((r) => r.id === manual.producaoId && r.ativo !== false);
        novos.forEach((a, i) => {
          const v = novoProd(a, manual);
          if (i === 0 && pr && !pr.chaveOrigem)
            prodItens.push({
              id: pr.id,
              data: { ...v, observacao: v.observacao + ` · substituiu o ✓ Feito manual (${pr.quantidade})` },
            });
          else gravarProd(a, manual);
        });
        manual.qtdFeita = soma;
        manual.mdmChaves = chavesNovas;
        manual.mdmConferidoEm = agora;
        manual.dataFeita = dia || manual.dataFeita;
        if (soma >= manual.qtd * TOL)
          cards.forEach((y) => {
            if (y.restanteDe === manual.id && y.ativo !== false && !y.concluido) y.ativo = false;
          });
        novos.forEach((a) => marcarApont.push({ id: a.id, data: { aplicadoProgramacao: manual.id, revisado: false } }));
        corrigidos++;
        continue;
      }
      if (aberto) {
        novos.forEach((a) => gravarProd(a, aberto));
        Object.assign(aberto, {
          concluido: true,
          qtdFeita: soma,
          dataFeita: dia,
          origemFeito: 'mdmbox',
          mdmChaves: chavesNovas,
          producaoId: null,
        });
        if (soma < aberto.qtd * TOL) {
          const prox = G().proximoDiaUtil(aberto.data < hoje ? hoje : aberto.data, params),
            falta = aberto.qtd - soma;
          const n = {
            ...aberto,
            id: U.uid('prg'),
            qtd: falta,
            data: prox,
            sequencia: 999,
            concluido: false,
            qtdFeita: null,
            producaoId: null,
            dataFeita: null,
            origemFeito: null,
            mdmChaves: null,
            fixo: false,
            restanteDe: aberto.id,
            versao: 1,
            criadoEm: agora,
            atualizadoEm: agora,
            obs: [`Restante da OF (MDMBox: feito ${U.fmtNum(soma)} de ${U.fmtNum(aberto.qtd)})`, aberto.obs]
              .filter(Boolean)
              .join(' · '),
          };
          cards.push(n);
        }
        novos.forEach((a) => marcarApont.push({ id: a.id, data: { aplicadoProgramacao: aberto.id, revisado: false } }));
        feitos++;
        // Última etapa da OF concluída pelo MDMBox: vai para a Programação de entregas (pronto, sem data — o comercial programa).
        let ultima = false;
        try {
          const o = ped.get(g.pedidoId),
            maqs = G().maquinasDaProgramacao(maquinas, params),
            rt = o ? G().roteiro({ ...o, qtdProduzida: 0 }, maqs) : [];
          ultima = rt.length ? g.ordem >= Math.max(...rt.map((e) => e.ordem)) : g.ordem === 4;
        } catch (e) {
          ultima = g.ordem === 4;
        }
        if (ultima && soma > 0 && P.entregas && (!P.auth || P.auth.podeGravar('entregas'))) {
          try {
            const o = ped.get(g.pedidoId);
            const ja = (await P.storage.load('entregas')).some(
              (e) => e.ativo !== false && e.programacaoId === aberto.id
            );
            if (o && !ja)
              await P.entregas.criarDeOF(
                o,
                {
                  quantidade: conv(soma, aberto.ppc || 1),
                  dataPronto: dia,
                  origem: 'mdmbox',
                  programacaoId: aberto.id,
                },
                `OF ${o.numeroOF || ''} pronta (MDMBox: ${aberto.etapaNome} concluída) e enviada para a programação de entregas`
              );
          } catch (e) {
            console.warn('entregas:', e);
          }
        }
        continue;
      }
      if (jaMdm) {
        novos.forEach((a) => gravarProd(a, jaMdm));
        jaMdm.qtdFeita = (jaMdm.qtdFeita || 0) + soma;
        jaMdm.mdmChaves = [...(jaMdm.mdmChaves || []), ...chavesNovas];
        novos.forEach((a) => marcarApont.push({ id: a.id, data: { aplicadoProgramacao: jaMdm.id, revisado: false } }));
        corrigidos++;
        continue;
      }
      // d) sem cartão: feito fora da programação.
      for (const a of novos) {
        if (a.aplicadoProgramacao === 'fora') continue;
        gravarProd(a, null);
        marcarApont.push({ id: a.id, data: { aplicadoProgramacao: 'fora', revisado: false } });
        fora.push({
          numeroOF: a.numeroOF,
          cliente: a.cliente,
          maquina: a.maquina,
          quantidade: a.quantidade,
          data: a.data,
          cadastrada: !!a.pedidoId,
        });
      }
    }
    // Grava: produção (Indicadores), programação e marcação dos apontamentos.
    if (prodItens.length) await P.repo('producao').importMany(prodItens, { motivo: 'Produção lida do MDMBox' });
    // O producaoId do cartão aponta para o primeiro lançamento do MDMBox daquela etapa.
    const prodAgora = await P.storage.load('producao'),
      primeiro = new Map();
    for (const r of prodAgora)
      if (r.ativo !== false && r.origem === 'mdmbox' && r.programacaoId && !primeiro.has(r.programacaoId))
        primeiro.set(r.programacaoId, r.id);
    for (const c of cards)
      if (c.origemFeito === 'mdmbox' && !c.producaoId && primeiro.get(c.id)) c.producaoId = primeiro.get(c.id);
    let mudou = 0;
    for (const c of cards) {
      const a = cardsAntes.get(c.id);
      if (!a || a !== JSON.stringify(c)) {
        if (a) {
          c.versao = (c.versao || 1) + 1;
          c.atualizadoEm = agora;
        }
        mudou++;
      }
    }
    if (mudou) {
      await P.storage.save('programacao', cards);
      await P.history.log({
        entidade: 'programacao',
        registroId: 'programacao',
        rotulo: 'Programação (MDMBox)',
        acao: 'programação: produção do MDMBox',
        motivo: `MDMBox: ${feitos} etapa(s) marcada(s) como feita(s), ${corrigidos} conferida(s)/corrigida(s), ${fora.length} feita(s) fora da programação`,
      });
    }
    if (marcarApont.length)
      await P.repo('apontamentosImportados').importMany(marcarApont, {
        motivo: 'Apontamentos do MDMBox levados para a Programação diária',
      });
    return { feitos, corrigidos, fora: fora.length, foraLista: fora, semMaquina };
  }

  // ---------- ciclo completo ----------
  async function processar(buf, { arquivo, modificado, forcar } = {}) {
    const atual = (await cfg()) || {};
    if (!forcar && atual.modificado && modificado && modificado <= atual.modificado && atual.arquivo === arquivo)
      return { semNovidade: true, status: atual };
    const desde = atual.desde || G().addDays(U.today(), -1); // não leva para os Indicadores o histórico antigo de antes da ligação
    const a = await importarApontamentos(lerArquivo(buf), arquivo);
    const b = await aplicarNaProgramacao({ desde });
    const status = {
      arquivo,
      modificado: modificado || U.nowISO(),
      aplicadoEm: U.nowISO(),
      usuario: (P.session && P.session.usuario()) || '',
      desde,
      ...a,
      feitos: b.feitos,
      corrigidos: b.corrigidos,
      fora: b.fora,
      semMaquina: b.semMaquina,
      foraLista: [
        ...(b.foraLista || []),
        ...(atual.foraLista || []).filter((x) => x.data >= G().addDays(U.today(), -7)),
      ].slice(0, 80),
    };
    if (!P.auth || P.auth.podeGravar('config')) await salvarCfg(status);
    return status;
  }

  const modoServidor = () => P.auth && P.auth.modo === 'servidor';
  const podeLer = () => !P.auth || P.auth.podeGravar('apontamentosImportados');
  let rodando = false,
    ultimo = null,
    timer = null;
  async function sincronizarDoServidor({ forcar = false } = {}) {
    if (!modoServidor()) return { ok: false, motivo: 'A leitura automática só funciona com o servidor do PCP.' };
    if (!podeLer()) return { ok: false, motivo: 'Seu usuário não tem permissão para alterar a produção.' };
    if (rodando) return { ok: false, motivo: 'Já está lendo.' };
    rodando = true;
    try {
      const r = await fetch('api/mdmbox/producao', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-PCP': '1' },
      });
      let j = {};
      try {
        j = await r.json();
      } catch (e) {
        /* */
      }
      if (r.status === 404)
        return (ultimo = {
          ok: false,
          motivo: 'O servidor do PCP é de uma versão antiga: atualize também a pasta "servidor".',
        });
      if (!r.ok || !j.existe) return (ultimo = { ok: false, semArquivo: true, motivo: j.erro || `Erro ${r.status}` });
      const atual = (await cfg()) || {};
      if (!forcar && atual.modificado && atual.modificado >= j.modificado && atual.arquivo === j.arquivo)
        return (ultimo = { ok: true, semNovidade: true, status: atual });
      const b = await fetch('api/mdmbox/producao?baixar=1', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-PCP': '1' },
      });
      if (!b.ok) return (ultimo = { ok: false, motivo: `Não consegui baixar a exportação (erro ${b.status}).` });
      const st = await processar(await b.arrayBuffer(), { arquivo: j.arquivo, modificado: j.modificado, forcar });
      ultimo = { ok: true, ...st };
      if (!st.semNovidade && window.dispatchEvent)
        window.dispatchEvent(new CustomEvent('pcp:producao-mdmbox', { detail: ultimo }));
      return ultimo;
    } catch (e) {
      return (ultimo = { ok: false, motivo: e.message });
    } finally {
      rodando = false;
    }
  }
  function iniciar() {
    if (timer || !modoServidor() || !podeLer()) return;
    const vez = () => sincronizarDoServidor().catch(() => {});
    setTimeout(vez, 7000);
    timer = setInterval(vez, 60000);
  }
  const resumo = (s) =>
    !s
      ? ''
      : s.semNovidade
        ? 'Nenhuma exportação nova da produção no MDMBox.'
        : `MDMBox: ${s.novos} apontamento(s) novo(s)${s.revisados ? `, ${s.revisados} revisado(s)` : ''} · ${s.feitos} etapa(s) marcada(s) como feita(s)${s.corrigidos ? ` · ${s.corrigidos} conferida(s)` : ''}${s.fora ? ` · ${s.fora} feita(s) fora da programação` : ''}.`;

  P.mdmboxProducao = {
    lerArquivo,
    importarApontamentos,
    aplicarNaProgramacao,
    processar,
    sincronizarDoServidor,
    iniciar,
    status: cfg,
    ultimo: () => ultimo,
    resumo,
    ordemDoApontamento,
  };
})();
