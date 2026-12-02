/* Tela Programação: quadro do dia por máquina, fila de OFs a programar, arrastar/soltar, edição, divisão,
   sugestão automática e Excel por máquina para entregar a cada operador. */
(function () {
  const P = window.PCP,
    U = P.util,
    esc = U.esc,
    G = P.programacao,
    X = P.fichaXlsx;
  const COL = 'programacao';
  const st = { dia: null, busca: '', rota: '', bloqueadas: false, ocultarFeitos: false, ordFila: '' };
  let ctx = null,
    root = null;

  // ---------- dados ----------
  async function carregar(jaAjustou) {
    const [maquinas, pedidos0, cards, apont, params, fin] = await Promise.all([
      P.storage.load('maquinas'),
      P.repo('pedidos').list(),
      P.repo(COL).list(),
      P.storage.load('apontamentosImportados'),
      G.lerParametros(),
      P.pesoAuto ? P.pesoAuto.finalizadoPorOF() : new Map(),
    ]);
    // Feito = maior entre o produzido no cadastro e o finalizado no MDMBox (ACABAMENTO/EXP).
    const pedidos = pedidos0.map((o) => {
      const f = fin.get(String(o.numeroOF || '').replace(/\D/g, '')) || 0;
      return f > (o.qtdProduzida || 0) ? { ...o, qtdProduzida: f } : o;
    });
    const podeGravar = (c) => !P.auth || P.auth.podeGravar(c);
    if (params._salvar && podeGravar('config')) {
      await G.salvarParametros(params, 'Setup padrão de 25 min aplicado');
      delete params._salvar;
    }
    const maqs = G.maquinasDaProgramacao(maquinas, params);
    const byId = new Map(maqs.map((x) => [x.id, x])),
      byCod = new Map(maqs.map((x) => [x.codigo, x]));
    const ped = new Map(pedidos.map((o) => [o.id, o]));
    // Produzido no MDMBox por OF + máquina (para mostrar no cartão).
    const feitos = new Map();
    for (const a of apont) {
      if (a.ativo === false || !a.numeroOF || !a.maquinaId) continue;
      const k = String(a.numeroOF).replace(/\D/g, '') + '|' + a.maquinaId;
      feitos.set(k, (feitos.get(k) || 0) + (Number(a.quantidade) || 0));
    }
    // Cartões antigos numeravam a etapa pela posição no roteiro; agora a ordem é fixa por tipo (riscador 1, impressão 2, corte e vinco 3, colagem 4).
    const fora = cards.filter((c) => G.ordemDaEtapa(c.etapa) && c.ordemEtapa !== G.ordemDaEtapa(c.etapa));
    if (fora.length && podeGravar('programacao')) {
      const all = await P.storage.load(COL);
      all.forEach((r) => {
        const k = G.ordemDaEtapa(r.etapa);
        if (k && r.ordemEtapa !== k) r.ordemEtapa = k;
      });
      await P.storage.save(COL, all);
      fora.forEach((c) => (c.ordemEtapa = G.ordemDaEtapa(c.etapa)));
    }
    const meus = cards.filter((c) => c.tipo !== 'INDISPONIVEL');
    const porOF = new Map();
    meus.forEach((c) => {
      if (!porOF.has(c.pedidoId)) porOF.set(c.pedidoId, []);
      porOF.get(c.pedidoId).push(c);
    });
    const info = new Map();
    for (const o of pedidos) {
      const r = G.roteiro(o, maqs),
        pw = G.pesoUnit(o),
        rt = G.rota(o);
      const pz = G.prazoOF(o, params);
      info.set(o.id, {
        roteiro: r,
        peso: pw,
        rota: rt,
        prazo: pz,
        caminhao: pz.saida,
        prontoAte: pz.prontoAte,
        bloqueio: bloqueio(o),
        area: r[0] ? r[0].areaM2 : null,
      });
    }
    ctx = { maquinas, maqs, byId, byCod, pedidos, ped, cards: meus, porOF, info, params, feitos };
    if (!jaAjustou && (!P.auth || P.auth.podeGravar('programacao')) && (await ajustarQuantidades()))
      return carregar(true);
    if (!st.dia) {
      const h = U.today();
      st.dia = G.diaUtil(h, params) ? h : G.proximoDiaUtil(h, params);
    }
    return ctx;
  }
  function bloqueio(o) {
    if (o.situacaoMaterial === 'AGUARDANDO_CHAPA' || o.status === 'Aguardando material') return 'SEM CHAPA';
    if (o.situacaoPagamento === 'AGUARDANDO_PAGAMENTO') return 'PAGAMENTO';
    if (o.status === 'Parado') return 'PARADO';
    return '';
  }
  const porPrazo = (a, b) =>
    (a.inf.prontoAte || '9999').localeCompare(b.inf.prontoAte || '9999') ||
    G.chaveCliente(a.o.cliente).localeCompare(G.chaveCliente(b.o.cliente)) ||
    String(a.o.numeroOF).localeCompare(String(b.o.numeroOF), undefined, { numeric: true });
  // O painel de prazos abre/fecha só quando o usuário clica; a escolha fica gravada neste computador.
  const quandoFoi = (iso) => {
    if (!iso) return '';
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    return min < 1
      ? 'agora'
      : min < 60
        ? `há ${min} min`
        : min < 1440
          ? `há ${Math.round(min / 60)} h`
          : U.fmtDateTime(iso);
  };
  if (window.addEventListener)
    window.addEventListener('pcp:producao-mdmbox', () => {
      if (
        root &&
        root.isConnected &&
        /programacao/.test(location.hash || '#/programacao') &&
        !document.querySelector('dialog[open]')
      )
        render();
    });
  const riscoAberto = () => {
    try {
      return localStorage.getItem('pcp.programacao.riscoAberto') === '1';
    } catch (e) {
      return false;
    }
  };
  const posEtapa = (inf, ordem) => {
    const r = (inf && inf.roteiro) || [],
      i = r.findIndex((e) => e.ordem === ordem);
    return `${i >= 0 ? i + 1 : '+'}/${r.length || '?'}`;
  };
  const ativa = (o) => o && o.ativo !== false && !['Concluído', 'Cancelado'].includes(o.status);
  // Etapas do roteiro ainda sem programação suficiente.
  function pendentes(o) {
    const inf = ctx.info.get(o.id),
      cs = ctx.porOF.get(o.id) || [];
    return inf.roteiro.filter(
      (e) => cs.filter((c) => c.ordemEtapa === e.ordem).reduce((s, c) => s + (c.qtd || 0), 0) < e.qtd
    );
  }
  const kgCard = (c) => {
    const o = ctx.ped.get(c.pedidoId),
      w = o ? ctx.info.get(o.id).peso.kg : null;
    return w ? ((c.qtd || 0) / (c.ppc || 1)) * w : null;
  };
  const fmtKg = (v) => (v == null ? '—' : U.fmtNum(Math.round(v)) + ' kg');
  const fmtT = (kg) =>
    (kg / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' t';
  const minTxt = (m) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`;

  // Linha do tempo de todos os cartões de um dia (por máquina) + alertas.
  function dia(iso) {
    ctx.dias = ctx.dias || new Map();
    if (!ctx.dias.has(iso))
      ctx.dias.set(
        iso,
        G.quadroDoDia(
          ctx.cards.map((c) => ({
            ...c,
            cliente: (ctx.ped.get(c.pedidoId) || {}).cliente || c.cliente,
            areaM2: (ctx.info.get(c.pedidoId) || {}).area || null,
          })),
          ctx.maqs,
          iso,
          ctx.params,
          iso === U.today() ? G.minutoAgora(ctx.params) : 0
        )
      );
    return ctx.dias.get(iso);
  }
  // Início/fim (minuto útil) de cada etapa programada da OF, para checar a ordem e o caminhão.
  function tempos(pedidoId) {
    return (ctx.porOF.get(pedidoId) || [])
      .filter((c) => c.data)
      .map((c) => {
        const tl = (dia(c.data).get(c.maquinaId) || []).find((y) => y.id === c.id);
        return { c, ini: tl ? tl.ini : 0, fim: tl ? tl.fim : 0 };
      });
  }
  function alertas(c) {
    const o = ctx.ped.get(c.pedidoId),
      A = [];
    if (!o) return [{ t: 'OF não encontrada no cadastro', n: 2 }];
    if (c.concluido) return [];
    {
      const tot = totalEtapa(o, c.ordemEtapa),
        occ = ocupado(o.id, c.ordemEtapa, null, false);
      if (tot && occ > tot && !c.autorizado)
        A.push({ t: `etapa repetida: ${U.fmtNum(occ)} de ${U.fmtNum(tot)}`, n: 2 });
    }
    const inf = ctx.info.get(o.id),
      ts = tempos(o.id),
      eu = ts.find((t) => t.c.id === c.id);
    if (inf.bloqueio) A.push({ t: inf.bloqueio, n: 2 });
    if (eu)
      for (const t of ts)
        if (
          !t.c.concluido &&
          t.c.ordemEtapa < c.ordemEtapa &&
          (t.c.data > c.data || (t.c.data === c.data && t.ini > eu.ini + 1))
        ) {
          A.push({ t: `${t.c.etapaNome || 'etapa anterior'} está depois desta`, n: 2 });
          break;
        }
    const ultima = Math.max(...inf.roteiro.map((e) => e.ordem), 0);
    if (eu) {
      const prox = ts.find((t) => t.c.ordemEtapa > c.ordemEtapa && t.c.data < c.data);
      if (prox) A.push({ t: `${prox.c.etapaNome || 'etapa seguinte'} está antes desta`, n: 2 });
    }
    if (c.ordemEtapa === ultima && inf.prontoAte && c.data > inf.prontoAte) {
      const sit = G.situacaoPrazo(inf.prazo, c.data, eu ? eu.fim : null, ctx.params),
        h = eu ? G.relogio(eu.fim, ctx.params.turno, true) : '';
      if (sit === 'manha')
        A.push({ t: `sai hoje à tarde: pronta ${h} (ideal era ${G.diaCurto(inf.prontoAte)})`, n: 1 });
      else
        A.push({
          t:
            c.data === inf.caminhao
              ? `termina ${h} no dia da saída: passa do limite da manhã (${ctx.params.limiteManha})`
              : `não fica pronta até ${G.diaCurto(inf.prontoAte)} (sai ${G.diaCurto(inf.caminhao)})`,
          n: 2,
        });
    }
    if (inf.prazo && inf.prazo.atrasada)
      A.push({ t: `saída da planilha vencida (${U.fmtDate(o.prazoEntrega).slice(0, 5)})`, n: 1 });
    if (inf.prazo && inf.prazo.aviso) A.push({ t: inf.prazo.aviso, n: 1 });
    const x = ctx.byId.get(c.maquinaId);
    if (x && x.cls === 'flexo') {
      const ch = G.chapa(o);
      if (ch && x.comp && (ch.L > x.comp || (x.largMax && ch.W > x.largMax) || (x.largMin && ch.W < x.largMin)))
        A.push({ t: `chapa ${ch.L}×${ch.W} fora do limite da ${x.rot}`, n: 2 });
    }
    return A;
  }

  // ---------- gravação (um registro de histórico por ação) ----------
  async function gravar(fn, motivo, acao = 'programação alterada') {
    const all = await P.storage.load(COL),
      now = U.nowISO(),
      antes = new Map(all.map((r) => [r.id, JSON.stringify(r)]));
    const add = (r) => {
      const n = {
        tipo: 'PRODUCAO',
        ...r,
        id: r.id || U.uid('prg'),
        versao: 1,
        ativo: true,
        criadoEm: now,
        atualizadoEm: now,
      };
      all.push(n);
      return n;
    };
    (fn(all, add) || []).forEach(add);
    let n = 0;
    all.forEach((r) => {
      const a = antes.get(r.id);
      if (!a) n++;
      else if (a !== JSON.stringify(r)) {
        r.versao = (r.versao || 1) + 1;
        r.atualizadoEm = now;
        n++;
      }
    });
    if (!n) return 0;
    await P.storage.save(COL, all);
    await P.history.log({
      entidade: COL,
      registroId: 'programacao',
      rotulo: 'Programação ' + U.fmtDate(st.dia),
      acao,
      motivo,
    });
    return n;
  }
  const resequenciar = (all, maquinaId, data, ordemIds) => {
    const col = all.filter((r) => r.ativo !== false && r.maquinaId === maquinaId && r.data === data);
    const ids = ordemIds || col.sort((a, b) => (a.sequencia || 0) - (b.sequencia || 0)).map((r) => r.id);
    ids.forEach((id, i) => {
      const r = all.find((y) => y.id === id);
      if (r) r.sequencia = i + 1;
    });
  };
  function novoCard(o, e, x, data, extra = {}) {
    return {
      pedidoId: o.id,
      numeroOF: o.numeroOF || '',
      cliente: o.cliente,
      maquinaId: x.id,
      maquinaCodigo: x.codigo,
      data,
      sequencia: 999,
      qtd: e.qtd,
      ppc: e.ppc || 1,
      etapa: e.etapa,
      etapaNome: e.nome,
      ordemEtapa: e.ordem,
      setupMin: null,
      obs: e.nota || '',
      concluido: false,
      ...extra,
    };
  }

  // ---------- tela ----------
  async function render(r) {
    root = r || root;
    await carregar();
    const p = ctx.params,
      d = st.dia,
      linhas = dia(d);
    const semana = [];
    {
      const w = G.dow(d),
        seg = G.addDays(d, -((w + 6) % 7));
      for (let i = 0; i < 6; i++) semana.push(G.addDays(seg, i));
    }
    const cam = G.caminhoesDoDia(d, p);
    let kgFim = 0,
      nOF = new Set(),
      estouros = 0,
      nAlertas = 0;
    const colunas = ctx.maqs
      .map((x) => {
        const tl = linhas.get(x.id),
          pend = tl.filter((c) => !c.concluido),
          feitosN = tl.length - pend.length,
          cap = G.capacidadeDia(d, p, x),
          hojeIni = d === U.today() ? G.minutoAgora(p) : 0;
        const usado = pend.length ? pend[pend.length - 1].fim : hojeIni,
          kg = tl.reduce((s, c) => s + (kgCard(c) || 0), 0),
          nManha = pend.filter((c) => c.periodo !== 'tarde').length,
          nTarde = pend.length - nManha;
        if (pend.length && usado > (cap || 0) + 0.5) estouros++;
        let almocoMarcado = false;
        const cartoes = tl
          .filter((c) => !(st.ocultarFeitos && c.concluido))
          .map((c) => {
            let div = '';
            if (!c.concluido && c.periodo === 'tarde' && !almocoMarcado) {
              almocoMarcado = true;
              div = `<div class="pg-almoco">🍽 almoço ${esc(p.turno.almocoInicio)}–${esc(p.turno.almocoFim)} · <b>tarde</b></div>`;
            }
            const o = ctx.ped.get(c.pedidoId) || {},
              inf = ctx.info.get(c.pedidoId) || { roteiro: [] },
              A = alertas(c);
            nOF.add(c.pedidoId);
            nAlertas += A.filter((a) => a.n === 2).length;
            const ult = Math.max(...inf.roteiro.map((e) => e.ordem), 0);
            if (c.ordemEtapa === ult) kgFim += kgCard(c) || 0;
            const feito = ctx.feitos.get(String(o.numeroOF || '').replace(/\D/g, '') + '|' + c.maquinaId);
            return (
              div +
              `<article class="pg-card${c.concluido ? ' feito' : ''}${A.some((a) => a.n === 2) ? ' ruim' : ''}${c.estouro ? ' estouro' : ''}" draggable="true" data-card="${c.id}">
          <div class="pg-c1"><b class="pg-seq">${c.sequencia || ''}</b>${c.concluido ? '<span class="pg-h">✓ feito</span>' : `<span class="pg-h">${c.hIni}–${c.hFim}</span><span class="pg-per ${c.periodo}">${c.periodo === 'tarde' ? 'tarde' : c.periodo === 'manha' ? 'manhã' : 'manhã→tarde'}</span>`}<span class="pg-of">OF ${esc(o.numeroOF || '—')}</span></div>
          <div class="pg-cli">${esc(o.cliente || c.cliente || '')}</div>
          <div class="pg-prod" title="${esc(o.produto || '')}">${esc(o.produto || '')}</div>
          <div class="pg-c2"><b>${U.fmtNum(c.qtd)}</b>${c.ppc > 1 ? ' pç' : ''} · ${fmtKg(kgCard(c))} · ${esc(c.etapaNome || '')} ${posEtapa(inf, c.ordemEtapa)}</div>
          <div class="pg-tempo"${c.concluido ? ' hidden' : ''}>setup <b>${Math.round(c.setupCalc)} min</b>${c.mesmoCliente ? ' (mesmo cliente)' : c.setupMin != null && c.setupMin !== '' ? ' (do cartão)' : ''} + produção <b>${Math.round(c.prodMin)} min</b></div>
          <div class="pg-tags">${c.fixo ? '<span class="pg-t obs" title="Fixado: o replanejamento automático não mexe">📌 fixo</span>' : ''}${inf.caminhao ? `<span class="pg-t cam">🚚 sai ${G.diaCurto(inf.caminhao)}${inf.rota === 'RETIRA' ? ' (retira)' : ''}</span>` : inf.rota === 'RETIRA' ? '<span class="pg-t cam">retira</span>' : ''}${inf.prontoAte ? `<span class="pg-t">pronto até ${G.diaCurto(inf.prontoAte)}</span>` : ''}${c.mesmoCliente ? '<span class="pg-t ok">mesmo cliente</span>' : ''}${c.espera > 5 ? `<span class="pg-t aviso" title="A máquina fica parada esperando a etapa anterior desta OF">espera ${Math.round(c.espera)} min</span>` : ''}${c.estouro ? '<span class="pg-t ruim">passa das 17:48</span>' : ''}${A.map((a) => `<span class="pg-t ${a.n === 2 ? 'ruim' : 'aviso'}">${esc(a.t)}</span>`).join('')}${feito ? `<span class="pg-t ok">MDMBox: ${U.fmtNum(feito)}</span>` : ''}${c.obs ? `<span class="pg-t obs">${esc(c.obs)}</span>` : ''}</div>
          <div class="pg-btns">${c.concluido ? `<span class="pg-t ok" title="${c.origemFeito === 'mdmbox' || (c.mdmChaves || []).length ? 'Apontado no MDMBox e lançado nos Indicadores' : 'Lançado nos Indicadores'}">✓ feito ${U.fmtNum(c.qtdFeita ?? c.qtd)}</span>` : `<button class="pg-feito" data-feito="${c.id}" title="Marcar como feito e lançar nos Indicadores">✓ Feito</button>`}<button data-up="${c.id}" title="Subir">↑</button><button data-down="${c.id}" title="Descer">↓</button><button data-prev="${c.id}" title="Dia anterior">◀</button><button data-next="${c.id}" title="Próximo dia">▶</button><button data-edit="${c.id}" class="primary" title="Editar">Editar</button></div>
        </article>`
            );
          })
          .join('');
        const pct = cap ? Math.min(100, (usado / cap) * 100) : usado ? 100 : 0;
        return `<section class="pg-col" data-maq="${x.id}">
        <header><div class="pg-mn"><b>${esc(x.rot)}</b><button class="ghost pg-xl" data-xl="${x.id}" title="Baixar Excel desta máquina">⬇ Excel</button></div>
        <small>${esc(x.op || 'operador não informado')}</small>
        <button class="pg-setupbtn" data-setup="${x.id}" title="Alterar o setup desta máquina">setup ${U.fmtNum(x.setup)} min${x.setupProprio ? '' : ' (padrão)'} ✎</button>
        <div class="pg-load" title="${minTxt(usado)} de ${minTxt(cap)}"><i style="width:${pct}%" class="${usado > cap + 0.5 ? 'over' : ''}"></i></div>
        <small>${cap ? (pend.length ? `fim previsto <b>${G.relogio(usado, p.turno, true)}</b>${usado > cap + 0.5 ? ' <b class="pg-over">passa das ' + esc(p.turno.fim) + '</b>' : ''}` : feitosN ? '<b>tudo feito</b>' : 'livre') : '<b>não opera neste dia</b>'} · ${fmtT(kg)}</small>
        <small>${pend.length ? `manhã ${nManha} · tarde ${nTarde}` : ''}${feitosN ? `${pend.length ? ' · ' : ''}✓ ${feitosN} feita${feitosN > 1 ? 's' : ''}` : ''}${!pend.length && !feitosN ? '0 OF' : ''}</small></header>
        <div class="pg-drop" data-drop="${x.id}">${cartoes || '<p class="pg-vazio">Arraste OFs para cá</p>'}</div></section>`;
      })
      .join('');

    const fila = ctx.pedidos
      .filter(ativa)
      .map((o) => ({ o, inf: ctx.info.get(o.id), pend: pendentes(o) }))
      .filter((r) => r.pend.length || (st.busca && r.inf.roteiro.length))
      .filter((r) => st.bloqueadas || !r.inf.bloqueio)
      .filter((r) => !st.rota || r.inf.rota === st.rota)
      .filter(
        (r) =>
          !st.busca || U.norm([r.o.numeroOF, r.o.numero, r.o.cliente, r.o.produto].join(' ')).includes(U.norm(st.busca))
      )
      .sort(
        st.ordFila
          ? (a, b) => {
              const na = parseInt(String(a.o.numeroOF || '').replace(/\D/g, ''), 10),
                nb = parseInt(String(b.o.numeroOF || '').replace(/\D/g, ''), 10);
              if (isFinite(na) !== isFinite(nb)) return isFinite(na) ? -1 : 1;
              return st.ordFila === 'of-asc' ? na - nb : nb - na;
            }
          : porPrazo
      );
    const kgFila = fila.reduce(
      (s, r) => s + (r.inf.peso.kg || 0) * Math.max(0, (r.o.qtdSolicitada || 0) - (r.o.qtdProduzida || 0)),
      0
    );
    const filaHtml =
      fila
        .map(({ o, inf, pend }) => {
          const rest = Math.max(0, (o.qtdSolicitada || 0) - (o.qtdProduzida || 0)),
            kg = inf.peso.kg ? inf.peso.kg * rest : null;
          return `<article class="pg-of-item${inf.bloqueio ? ' bloq' : ''}" draggable="true" data-of="${o.id}">
        <div class="pg-c1"><span class="pg-of">OF ${esc(o.numeroOF || '— (ped. ' + o.numero + ')')}</span>${inf.caminhao ? `<span class="pg-t cam">🚚 sai ${G.diaCurto(inf.caminhao)}</span>` : `<span class="pg-t">${esc(G.ROTAS[inf.rota] || '')}</span>`}</div>
        <div class="pg-cli">${esc(o.cliente)}</div><div class="pg-prod" title="${esc(o.produto)}">${esc(o.produto)}</div>
        <div class="pg-c2"><b>${U.fmtNum(rest)}</b> cx a fazer · ${fmtKg(kg)}${inf.peso.fonte === 'estimado' ? '<span class="mut" title="Peso estimado pela medida × gramatura. Cadastre o peso na OF para ficar exato."> (est.)</span>' : ''}${o.qtdProduzida > 0 && inf.peso.kg ? `<br><span class="mut">feito ${U.fmtNum(o.qtdProduzida)} cx (${fmtKg(o.qtdProduzida * inf.peso.kg)}) de ${U.fmtNum(o.qtdSolicitada)}</span>` : ''}${inf.prontoAte ? `<br>pronto até <b>${G.diaCurto(inf.prontoAte)}</b>${inf.prazo.atrasada ? ' <span class="pg-t ruim">saída vencida</span>' : ''}` : ''}</div>
        <div class="pg-tags">${inf.bloqueio ? `<span class="pg-t ruim">${inf.bloqueio}</span>` : ''}${inf.roteiro.map((e) => `<span class="pg-t ${pend.includes(e) ? '' : 'ok'}">${esc(e.nome)}</span>`).join('<span class="pg-arrow">›</span>')}</div>
        <div class="pg-btns">${pend.length ? '' : '<span class="pg-t ok" style="margin-right:auto">tudo programado</span>'}<button class="primary" data-prog="${o.id}" title="Escolher por quais máquinas a OF passa e programar">Etapas / programar</button></div></article>`;
        })
        .join('') ||
      '<p class="mut">Nenhuma OF pendente com esses filtros. Para achar uma OF já programada (e adicionar etapas), digite o número dela na busca.</p>';

    const hoje = U.today(),
      horiz = G.addDays(hoje, 7),
      riscos = [];
    for (const o of ctx.pedidos.filter(ativa)) {
      const inf = ctx.info.get(o.id);
      if (!inf.prontoAte || inf.prontoAte > horiz || !inf.roteiro.length) continue;
      if (inf.bloqueio && !st.bloqueadas) continue; // sem chapa / pagamento: só com "mostrar sem chapa / pagamento" marcado
      const pend = pendentes(o),
        ult = Math.max(...inf.roteiro.map((e) => e.ordem));
      const ts = tempos(o.id)
          .filter((t) => t.c.ordemEtapa === ult)
          .sort((a, b) => a.c.data.localeCompare(b.c.data) || a.fim - b.fim),
        lt = ts[ts.length - 1],
        fim = lt ? lt.c.data : null;
      const sit = lt ? G.situacaoPrazo(inf.prazo, lt.c.data, lt.fim, p) : 'ok';
      const prob = [],
        aviso = [];
      if (inf.bloqueio) prob.push(inf.bloqueio);
      if (pend.length) prob.push('falta programar: ' + pend.map((e) => e.nome).join(', '));
      else if (sit === 'atraso') prob.push(`termina ${G.diaCurto(fim)} ${G.relogio(lt.fim, p.turno, true)}`);
      else if (sit === 'manha')
        aviso.push(`sai no mesmo dia: pronta ${G.relogio(lt.fim, p.turno, true)} (caminhão à tarde)`);
      if (inf.prazo.atrasada) prob.push('saída da planilha vencida');
      if (prob.length || aviso.length) riscos.push({ o, inf, prob, aviso });
    }
    riscos.sort(porPrazo);
    const nRisco = riscos.filter((r) => r.prob.length).length,
      nManha = riscos.length - nRisco;
    const riscoHtml = riscos.length
      ? `<details class="card pg-risco${nRisco ? '' : ' leve'}" id="pgRisco"${riscoAberto() ? ' open' : ''}><summary><b>${nRisco ? `⚠ ${nRisco} OF(s) com prazo em risco` : '✓ Nenhuma OF atrasada'}</b>${nManha ? ` · <b>${nManha}</b> terminam na manhã do dia da saída (caminhão à tarde)` : ''} <span class="mut">— próximos 7 dias${st.bloqueadas ? '' : ' (sem chapa / pagamento ficam de fora; marque “mostrar sem chapa / pagamento” para incluir)'}.  O objetivo é tudo pronto no dia útil anterior à saída; pela manhã do próprio dia só como exceção, até ${esc(p.limiteManha || '12:00')}.</span></summary><div class="tw" style="margin-top:8px"><table><thead><tr><th>Pronto até</th><th>Sai</th><th>OF</th><th>Cliente</th><th>Problema</th><th class="num">kg a fazer</th><th></th></tr></thead><tbody>${riscos.map(({ o, inf, prob, aviso }) => `<tr><td><b>${G.diaCurto(inf.prontoAte)}</b></td><td>${G.diaCurto(inf.caminhao)} · ${esc((G.ROTAS[inf.rota] || '').split(' /')[0])}</td><td>${esc(o.numeroOF || '—')}</td><td>${esc(o.cliente)}</td><td>${prob.map((t) => `<span class="pg-t ruim">${esc(t)}</span>`).join(' ')}${aviso.map((t) => `<span class="pg-t aviso">${esc(t)}</span>`).join(' ')}</td><td class="num">${inf.peso.kg ? U.fmtNum(Math.round(inf.peso.kg * Math.max(0, (o.qtdSolicitada || 0) - (o.qtdProduzida || 0)))) : '—'}</td><td>${inf.bloqueio ? '' : `<button class="primary" data-prog="${o.id}">Programar</button>`}</td></tr>`).join('')}</tbody></table></div><p class="mut">Dica: <b>Sugerir programação › Replanejar por prazo</b> reorganiza tudo pela data de pronto.</p></details>`
      : '<p class="pg-ok">✓ Todas as OFs com saída nos próximos 7 dias estão programadas para ficar prontas a tempo.</p>';
    const rotasOpt = Object.entries(G.ROTAS)
      .filter(([k]) => k)
      .map(([k, l]) => `<option value="${k}"${st.rota === k ? ' selected' : ''}>${esc(l)}</option>`)
      .join('');
    const chips = semana
      .map((s) => {
        const cs = ctx.cards.filter((c) => c.data === s),
          kg = cs.reduce((t, c) => {
            const inf = ctx.info.get(c.pedidoId);
            return t + (inf && c.ordemEtapa === Math.max(...inf.roteiro.map((e) => e.ordem), 0) ? kgCard(c) || 0 : 0);
          }, 0);
        const tr = G.caminhoesDoDia(s, p),
          fer = (p.feriados || []).includes(s),
          util = G.diaUtil(s, p);
        return `<button class="pg-day${s === d ? ' on' : ''}${util ? '' : ' off'}" data-dia="${s}" data-dropdia="${s}"><b>${G.diaCurto(s)}</b><small>${fer ? 'FERIADO' : util ? `${new Set(cs.map((c) => c.pedidoId)).size} OFs · ${fmtT(kg)}` : 'sem turno'}</small><small class="pg-trk">${tr.length ? '🚚 ' + tr.map((k) => esc(G.ROTAS[k].split(' /')[0])).join(', ') : '&nbsp;'}</small></button>`;
      })
      .join('');

    const mdmSt = P.mdmboxProducao ? await P.mdmboxProducao.status() : null,
      mdmUlt = P.mdmboxProducao ? P.mdmboxProducao.ultimo() : null;
    const podeMdm = P.auth && P.auth.modo === 'servidor' && P.auth.podeGravar('apontamentosImportados');
    const mdmHtml =
      P.mdmboxProducao && !(P.demo && P.demo.ativo())
        ? `<div class="ch-mdm${mdmSt ? ' ok' : ''}" id="pgMdm"><div><b>MDMBox</b> · ${mdmSt ? `produção da exportação de <b>${U.fmtDateTime(mdmSt.modificado)}</b> · lida ${quandoFoi(mdmSt.aplicadoEm)}${mdmSt.feitos ? ` · <b>${mdmSt.feitos}</b> etapa(s) marcada(s) como feita(s)` : ''}${(mdmSt.foraLista || []).length ? ` · <a href="#" data-mdmfora>${mdmSt.foraLista.length} feita(s) fora da programação</a>` : ''}${mdmSt.semMaquina ? ` · ${mdmSt.semMaquina} sem máquina vinculada (vincule em Produção importada)` : ''}` : 'a produção ainda não foi lida do MDMBox.'}${podeMdm ? '<br><small class="mut">Confere a exportação da produção sozinho a cada minuto.</small>' : ''}</div><div class="ch-mdm-bt">${podeMdm ? '<button type="button" class="primary" data-mdmat>Ler produção agora</button>' : ''}<button type="button" class="ghost" data-mdmaj>Como funciona</button></div>${mdmUlt && !mdmUlt.ok && !mdmUlt.semArquivo ? `<div class="ch-mdm-al">${esc(mdmUlt.motivo || '')}</div>` : ''}</div>`
        : '';
    root.innerHTML = `<h1>Programação diária</h1>
      <p class="sub">Arraste as OFs da fila para a máquina, reordene no quadro e baixe o Excel de cada operador. Hoje os horários contam a partir de agora e o que já foi feito não ocupa mais tempo. Horários calculados pelo turno de ${esc(p.turno.inicio)} às ${esc(p.turno.fim)} (${G.minutosUteis(p.turno)} min úteis, almoço e pausas descontados).</p>
      <div class="bar"><button data-nav="-1" title="Dia útil anterior">◀</button><input type="date" id="pgDia" value="${d}"><button data-nav="1" title="Próximo dia útil">▶</button><button data-hoje class="ghost">Hoje</button>
        <span class="grow"></span><button data-sugerir>Sugerir programação</button><button data-param class="ghost">Parâmetros</button><button data-xlall class="primary">⬇ Excel por máquina (${G.diaCurto(d)})</button><button data-xlone class="ghost" title="Um único arquivo com uma aba por máquina">⬇ Arquivo único</button></div>
      <div class="pg-week">${chips}</div>
      ${mdmHtml}${riscoHtml}
      <div class="kpis"><div class="kpi"><small>${esc(G.diaLongo(d))}</small><b>${nOF.size} OFs</b></div><div class="kpi${nRisco ? ' pg-kbad' : ''}"><small>Prazos em risco (7 dias)</small><b>${nRisco}${nManha ? ` <small style="font-size:12px;font-weight:400">+ ${nManha} na manhã da saída</small>` : ''}</b></div><div class="kpi"><small>Termina hoje (última etapa)</small><b>${fmtT(kgFim)}</b></div><div class="kpi"><small>Caminhão saindo neste dia</small><b style="font-size:15px">${cam.length ? cam.map((k) => esc(G.ROTAS[k])).join(', ') : 'nenhum hoje'}</b></div><div class="kpi${estouros ? ' pg-kbad' : ''}"><small>Máquinas acima do turno</small><b>${estouros}</b></div><div class="kpi${nAlertas ? ' pg-kbad' : ''}"><small>Alertas</small><b>${nAlertas}</b></div></div>
      <div class="pg-layout">
        <aside class="pg-fila"><h2>OFs a programar <span class="mut">(${fila.length} · ${fmtT(kgFila)})</span></h2>
          <input id="pgBusca" placeholder="Buscar OF, cliente, produto" value="${esc(st.busca)}">
          <div class="pg-filt"><select id="pgOrd"><option value="">Ordem: pronto até (prazo)</option><option value="of-asc"${st.ordFila === 'of-asc' ? ' selected' : ''}>OF menor → maior</option><option value="of-desc"${st.ordFila === 'of-desc' ? ' selected' : ''}>OF maior → menor</option></select><select id="pgRota"><option value="">Todas as rotas</option>${rotasOpt}</select><label class="chk"><input type="checkbox" id="pgBloq"${st.bloqueadas ? ' checked' : ''}> mostrar sem chapa / pagamento</label></div>
          <div class="pg-filalist" data-dropfila="1">${filaHtml}</div></aside>
        <div class="pg-board">${colunas || '<div class="warnbox">Nenhuma máquina disponível. Confira o cadastro em Máquinas.</div>'}</div>
      </div>
      <p class="mut" style="margin-top:8px"><label class="chk"><input type="checkbox" id="pgFeitos"${st.ocultarFeitos ? ' checked' : ''}> ocultar etapas marcadas como feitas</label> · Cartão vermelho = alerta (caminhão, ordem das etapas, chapa ou limite da máquina). Para tirar uma OF do quadro, abra Editar › Remover.</p>`;
    ligar();
  }

  // ---------- eventos ----------
  function ligar() {
    const $ = (s) => root.querySelector(s),
      all = (s) => root.querySelectorAll(s);
    const ma = root.querySelector('[data-mdmat]');
    if (ma)
      ma.onclick = async () => {
        ma.disabled = true;
        ma.textContent = 'Lendo…';
        const r = await P.mdmboxProducao.sincronizarDoServidor({ forcar: true });
        P.ui.toast(r.ok ? P.mdmboxProducao.resumo(r) : r.motivo, r.ok ? '' : 'err');
        render();
      };
    const mj = root.querySelector('[data-mdmaj]');
    if (mj)
      mj.onclick = () =>
        P.ui.open(`<form method="dialog" class="dlg"><h2>Produção vinda do MDMBox</h2>
      <p>O que a produção lança no MDMBox entra aqui sozinho: o cartão da mesma OF e da mesma etapa (riscador, flexo, corte e vinco, coladeira) fica <b>✓ feito · MDMBox</b> com a quantidade apontada, e a produção vai para os <b>Indicadores</b>.</p>
      <ol><li>No MDMBox: <b>Consulta geral da produção</b>, aba lateral <b>Consulta</b>: período e máquina em branco (todas).</li><li>Aba <b>Apontamentos → Consultar → Exportar</b>.</li><li>Salve na <b>Área de Trabalho do computador do servidor</b> com o nome <b>producao</b> (o MDMBox lembra da pasta e do nome). Pode substituir o arquivo anterior.</li></ol>
      <p class="mut">Fez menos de 90% do cartão: cria o cartão do restante no próximo dia útil. Se você já tinha marcado ✓ Feito à mão, vale a quantidade do MDMBox, sem contar duas vezes. Coladeira (última etapa) concluída manda a OF para a Programação de entregas. Apontamento sem cartão entra nos Indicadores como "feito fora da programação". O ACABAMENTO/EXP (código 8) continua sendo a finalização do PCP em Pedidos.</p>
      <div class="actions"><button value="x" class="primary">Entendi</button></div></form>`);
    const mf = root.querySelector('[data-mdmfora]');
    if (mf)
      mf.onclick = async (ev) => {
        ev.preventDefault();
        const s2 = await P.mdmboxProducao.status();
        const l = (s2 && s2.foraLista) || [];
        P.ui.open(
          `<form method="dialog" class="dlg"><h2>Feito no MDMBox fora da programação</h2><p class="mut">Apontamentos sem cartão nesta programação. Já estão nos Indicadores.</p><div class="tw"><table><thead><tr><th>Dia</th><th>OF</th><th>Cliente</th><th>Máquina</th><th class="num">Qtd</th></tr></thead><tbody>${l.map((x) => `<tr><td>${U.fmtDate(x.data)}</td><td>${esc(x.numeroOF)}${x.cadastrada ? '' : ' <small class="pg-t aviso">não cadastrada</small>'}</td><td>${esc(x.cliente || '')}</td><td>${esc(x.maquina)}</td><td class="num">${U.fmtNum(x.quantidade)}</td></tr>`).join('')}</tbody></table></div><div class="actions"><button value="x" class="primary">Fechar</button></div></form>`
        );
      };
    const rk = $('#pgRisco');
    if (rk)
      rk.ontoggle = () => {
        try {
          localStorage.setItem('pcp.programacao.riscoAberto', rk.open ? '1' : '0');
        } catch (e) {
          /* sem armazenamento */
        }
      };
    $('#pgDia').onchange = (e) => {
      if (e.target.value) {
        st.dia = e.target.value;
        render();
      }
    };
    all('[data-nav]').forEach(
      (b) =>
        (b.onclick = () => {
          st.dia = G.proximoDiaUtil(st.dia, ctx.params, +b.dataset.nav);
          render();
        })
    );
    $('[data-hoje]').onclick = () => {
      st.dia = null;
      render();
    };
    all('[data-dia]').forEach(
      (b) =>
        (b.onclick = () => {
          st.dia = b.dataset.dia;
          render();
        })
    );
    let t;
    $('#pgBusca').oninput = (e) => {
      clearTimeout(t);
      t = setTimeout(() => {
        st.busca = e.target.value;
        render().then(() => {
          const i = root.querySelector('#pgBusca');
          i.focus();
          i.setSelectionRange(i.value.length, i.value.length);
        });
      }, 250);
    };
    $('#pgRota').onchange = (e) => {
      st.rota = e.target.value;
      render();
    };
    $('#pgOrd').onchange = (e) => {
      st.ordFila = e.target.value;
      render();
    };
    $('#pgBloq').onchange = (e) => {
      st.bloqueadas = e.target.checked;
      render();
    };
    $('#pgFeitos').onchange = (e) => {
      st.ocultarFeitos = e.target.checked;
      render();
    };
    $('[data-param]').onclick = parametros;
    $('[data-sugerir]').onclick = sugerir;
    $('[data-xlall]').onclick = () => baixarTodas(false);
    $('[data-xlone]').onclick = () => baixarTodas(true);
    all('[data-xl]').forEach((b) => (b.onclick = () => baixar(ctx.byId.get(b.dataset.xl))));
    all('[data-feito]').forEach((b) => (b.onclick = () => concluir(b.dataset.feito)));
    all('[data-setup]').forEach((b) => (b.onclick = () => setupMaquina(ctx.byId.get(b.dataset.setup))));
    all('[data-edit]').forEach((b) => (b.onclick = () => editar(b.dataset.edit)));
    all('[data-prog]').forEach((b) => (b.onclick = () => programar(b.dataset.prog)));
    all('[data-up],[data-down]').forEach(
      (b) => (b.onclick = () => mover(b.dataset.up || b.dataset.down, b.dataset.up ? -1 : 1))
    );
    all('[data-prev],[data-next]').forEach(
      (b) => (b.onclick = () => trocarDia(b.dataset.prev || b.dataset.next, b.dataset.prev ? -1 : 1))
    );
    // arrastar e soltar (só para quem pode alterar a programação)
    if (P.auth && !P.auth.pode('programacao')) {
      all('[draggable=true]').forEach((el) => el.setAttribute('draggable', 'false'));
      return;
    }
    all('[draggable=true]').forEach((el) => {
      el.ondragstart = (e) => {
        e.dataTransfer.setData('text/plain', el.dataset.card ? 'card:' + el.dataset.card : 'of:' + el.dataset.of);
        e.dataTransfer.effectAllowed = 'move';
        el.classList.add('arr');
      };
      el.ondragend = () => el.classList.remove('arr');
    });
    const alvo = (el, fn) => {
      el.ondragover = (e) => {
        e.preventDefault();
        el.classList.add('sobre');
      };
      el.ondragleave = () => el.classList.remove('sobre');
      el.ondrop = (e) => {
        e.preventDefault();
        el.classList.remove('sobre');
        fn(e.dataTransfer.getData('text/plain'), e);
      };
    };
    all('[data-drop]').forEach((z) =>
      alvo(z, (v, e) => {
        const antes = e.target.closest('[data-card]');
        if (v.startsWith('card:')) soltarCard(v.slice(5), z.dataset.drop, st.dia, antes ? antes.dataset.card : null);
        else if (v.startsWith('of:')) soltarOF(v.slice(3), z.dataset.drop, antes ? antes.dataset.card : null);
      })
    );
    all('[data-dropdia]').forEach((z) =>
      alvo(z, (v) => {
        if (v.startsWith('card:')) soltarCard(v.slice(5), null, z.dataset.dropdia, null);
      })
    );
    const bd = $('.pg-board');
    if (bd)
      bd.addEventListener('dragover', (e) => {
        const r = bd.getBoundingClientRect();
        if (e.clientX > r.right - 70) bd.scrollLeft += 25;
        else if (e.clientX < r.left + 70) bd.scrollLeft -= 25;
      });
    const fl = $('[data-dropfila]');
    if (fl)
      alvo(fl, (v) => {
        if (v.startsWith('card:')) remover(v.slice(5));
      });
  }
  // ---------- roteiro da OF (escolhido pelo PCP) ----------
  const NOME_CLS = { ris: 'Riscagem', flexo: 'Impressão', cv: 'Corte e vinco', col: 'Colagem' };
  // Quando a quantidade do pedido muda (ex.: 6.500 → 2.500), a programação se ajusta: o que já foi feito fica,
  // os cartões pendentes são reduzidos ou retirados para a etapa não passar da nova quantidade. Repetições autorizadas pelo PCP não mudam.
  async function ajustarQuantidades() {
    const mud = new Map(),
      notas = [];
    for (const [pid, cs] of ctx.porOF) {
      const o = ctx.ped.get(pid);
      if (!o || !(o.qtdSolicitada > 0)) continue;
      for (const ordem of new Set(cs.map((c) => c.ordemEtapa))) {
        const tot = totalEtapa(o, ordem);
        if (!(tot > 0)) continue;
        const da = cs.filter((c) => c.ordemEtapa === ordem && !c.autorizado),
          feito = da.filter((c) => c.concluido).reduce((s2, c) => s2 + (c.qtdFeita ?? c.qtd), 0);
        const pend = da
          .filter((c) => !c.concluido)
          .sort((a, b) => String(a.data).localeCompare(String(b.data)) || (a.sequencia || 0) - (b.sequencia || 0));
        let livre = Math.max(0, tot - feito);
        const antes = pend.reduce((s2, c) => s2 + (c.qtd || 0), 0);
        if (antes <= livre) continue;
        for (const c of pend) {
          const q = Math.min(c.qtd || 0, livre);
          livre -= q;
          if (q !== c.qtd) mud.set(c.id, q);
        }
        notas.push(
          `OF ${o.numeroOF || o.numero} ${NOME_CLS[G.CLASSES.find((k) => G.ORDEM_CLASSE[k] === ordem)] || ''}: pendente ${U.fmtNum(antes)} → ${U.fmtNum(Math.max(0, tot - feito))} (pedido ${U.fmtNum(o.qtdSolicitada)}, feito ${U.fmtNum(feito)})`
        );
      }
    }
    if (!mud.size) return false;
    await gravar(
      (all) => {
        all.forEach((r) => {
          if (!mud.has(r.id)) return;
          const q = mud.get(r.id);
          if (q > 0) r.qtd = q;
          else {
            r.ativo = false;
            resequenciar(all, r.maquinaId, r.data);
          }
        });
      },
      'Quantidade do pedido mudou; programação ajustada: ' + notas.join('; '),
      'programação ajustada à quantidade do pedido'
    );
    P.ui.toast(`Programação ajustada à nova quantidade de ${notas.length} etapa(s). Detalhes no Histórico.`);
    return true;
  }
  // ---------- duplicidade: cada etapa da OF só pode somar a quantidade do pedido (dividir entre máquinas pode; repetir não) ----------
  function totalEtapa(o, ordem) {
    const k = G.CLASSES.find((c) => G.ORDEM_CLASSE[c] === ordem);
    if (!k) return null;
    const cheio = { ...o, qtdProduzida: 0 },
      r = G.roteiro(cheio, ctx.maqs).find((e) => e.ordem === ordem) || G.etapaAvulsa(cheio, k, ctx.maqs, []);
    return r ? r.qtd : null;
  }
  // Quanto da etapa já está ocupado: feitas contam o que foi feito; as outras, o programado.
  const ocupado = (pedidoId, ordem, excluir, comAutorizados) =>
    (ctx.porOF.get(pedidoId) || [])
      .filter((c) => c.ordemEtapa === ordem && c.id !== excluir && (comAutorizados !== false || !c.autorizado))
      .reduce((s, c) => s + (c.concluido ? (c.qtdFeita ?? c.qtd) : c.qtd || 0), 0);
  function excesso(o, ordem, novaQtd, excluir) {
    const tot = totalEtapa(o, ordem);
    if (!tot) return null;
    const ja = ocupado(o.id, ordem, excluir),
      feito = (ctx.porOF.get(o.id) || [])
        .filter((c) => c.ordemEtapa === ordem && c.concluido && c.id !== excluir)
        .reduce((s, c) => s + (c.qtdFeita ?? c.qtd), 0);
    return ja + novaQtd > tot
      ? { tot, ja, feito, nova: novaQtd, etapa: NOME_CLS[G.CLASSES.find((k) => G.ORDEM_CLASSE[k] === ordem)] }
      : null;
  }
  // Pede autorização do PCP (usuário administrador + senha) para repetir etapa. Fora do servidor, pede só o motivo.
  function autorizar(o, lista) {
    const srv = P.auth && P.auth.modo === 'servidor';
    return new Promise((res) => {
      const d = P.ui
        .open(`<form method="dialog" class="dlg pg-dlg"><h2>🔒 Autorização do PCP · OF ${esc(o.numeroOF || o.numero)}</h2>
        <div class="wide warnbox">${lista.map((x) => `<b>${esc(x.etapa)}</b>: já há ${U.fmtNum(x.ja)} de ${U.fmtNum(x.tot)} programadas${x.feito ? ` (${U.fmtNum(x.feito)} feitas)` : ''}; você quer acrescentar ${U.fmtNum(x.nova)}.`).join('<br>')}</div>
        <p class="mut wide">Cada etapa só pode somar a quantidade do pedido. Dividir entre máquinas pode; repetir a mesma etapa precisa da senha de um usuário administrador (PCP).</p>
        ${srv ? '<label>Usuário do PCP<input name="u" required autocomplete="off"></label><label>Senha<input name="s" type="password" required autocomplete="off"></label>' : ''}
        <label class="wide">Motivo (fica no histórico)<input name="m" required placeholder="ex.: refazer 500 que saíram com defeito"></label><div id="auErr" class="wide"></div>
        <div class="actions wide"><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Autorizar</button></div></form>`);
      const f = d.querySelector('form');
      let feito = false;
      f.onsubmit = async (ev) => {
        if (ev.submitter && ev.submitter.value !== 'ok') return;
        ev.preventDefault();
        let por = P.session.usuario();
        if (srv) {
          const r = await P.auth.api('POST', 'api/autorizar', {
            usuario: f.u.value.trim().toLowerCase(),
            senha: f.s.value,
          });
          if (!r.ok) {
            d.querySelector('#auErr').innerHTML = `<div class="errbox">${esc(r.j.erro || 'Não autorizado.')}</div>`;
            return;
          }
          por = r.j.nome || f.u.value;
        }
        feito = true;
        await P.history.log({
          entidade: COL,
          registroId: 'programacao',
          rotulo: 'Programação ' + U.fmtDate(st.dia),
          acao: 'duplicidade autorizada',
          motivo: `OF ${o.numeroOF || o.numero}: ${lista.map((x) => `${x.etapa} +${x.nova} (já ${x.ja} de ${x.tot})`).join('; ')}. Autorizado por ${por}. Motivo: ${f.m.value.trim()}`,
        });
        P.ui.close();
        res(true);
      };
      d.onclose = () => {
        if (!feito) res(false);
      };
    });
  }
  async function salvarRoteiro(o, classes, motivo) {
    const orig = await P.repo('pedidos').get(o.id);
    if (!orig) return;
    const auto = G.roteiro({ ...orig, roteiroManual: null }, ctx.maqs).map((e) => e.cls),
      novo = G.CLASSES.filter((k) => classes.includes(k));
    const valor = novo.join() === auto.join() ? null : novo;
    if (JSON.stringify(orig.roteiroManual || null) === JSON.stringify(valor)) return;
    await P.repo('pedidos').update(
      o.id,
      { roteiroManual: valor },
      { motivo: motivo || `Roteiro da OF: ${novo.map((k) => NOME_CLS[k]).join(' › ')}`, acao: 'roteiro alterado' }
    );
  }
  // Pergunta o que fazer quando a OF vai para um tipo de máquina diferente.
  function escolha(titulo, html, opcoes) {
    return new Promise((res) => {
      const d = P.ui.open(
        `<form method="dialog" class="dlg pg-dlg"><h2>${esc(titulo)}</h2><div class="wide">${html}</div><div class="actions wide pg-escolha">${opcoes.map(([v, l, cls]) => `<button value="${v}" class="${cls || ''}" formnovalidate>${l}</button>`).join('')}<button value="x" class="ghost" formnovalidate>Cancelar</button></div></form>`
      );
      d.onclose = () => res(d.returnValue || 'x');
    });
  }
  async function soltarCard(id, maqId, data, antesId) {
    const c = ctx.cards.find((y) => y.id === id);
    if (!c) return;
    const x = maqId ? ctx.byId.get(maqId) : ctx.byId.get(c.maquinaId),
      o = ctx.ped.get(c.pedidoId),
      velha = ctx.byId.get(c.maquinaId);
    let modo = 'mover';
    if (x && velha && x.cls !== velha.cls) {
      modo = await escolha(
        `OF ${o ? o.numeroOF || o.numero : ''}: ${velha.rot} → ${x.rot}`,
        `<p>Esta etapa é <b>${esc(c.etapaNome)}</b>. Na <b>${esc(x.rot)}</b> ela vira <b>${esc(NOME_CLS[x.cls])}</b>. O que você quer fazer?</p><ul class="mut"><li><b>Adicionar etapa</b>: a OF passa pela ${esc(velha.rot)} <u>e também</u> pela ${esc(x.rot)} (o cartão atual fica onde está).</li><li><b>Trocar etapa</b>: a OF não passa mais por ${esc(NOME_CLS[velha.cls])}; o cartão vai para a ${esc(x.rot)}.</li></ul>`,
        [
          ['add', '➕ Adicionar etapa', 'primary'],
          ['troca', '⇄ Trocar etapa', ''],
        ]
      );
      if (modo === 'x') return;
    }
    if (modo === 'add') {
      const inf = ctx.info.get(c.pedidoId),
        classes = [...new Set([...inf.roteiro.map((e) => e.cls), x.cls])];
      await salvarRoteiro(
        o,
        classes,
        `Etapa ${NOME_CLS[x.cls]} adicionada à OF ${o.numeroOF || o.numero} (arrastada para ${x.rot})`
      );
      await carregar();
      const e = ctx.info.get(c.pedidoId).roteiro.find((y) => y.cls === x.cls) || G.etapaAvulsa(o, x.cls, ctx.maqs, []);
      const ja = (ctx.porOF.get(o.id) || [])
        .filter((y) => y.ordemEtapa === G.ORDEM_CLASSE[x.cls])
        .reduce((s, y) => s + (y.qtd || 0), 0);
      let autAdd = false;
      if (ja >= (e.qtd || c.qtd)) {
        const ex = excesso(o, G.ORDEM_CLASSE[x.cls], e.qtd || c.qtd);
        if (ex) {
          if (!(await autorizar(o, [ex]))) return;
          autAdd = true;
        }
      }
      const card = novoCard(
        o,
        { ...e, ordem: G.ORDEM_CLASSE[x.cls], qtd: Math.max(1, (e.qtd || c.qtd) - ja) },
        x,
        data,
        autAdd ? { autorizado: true } : {}
      );
      await gravar(
        (all, add) => {
          const col = all
            .filter((y) => y.ativo !== false && y.maquinaId === x.id && y.data === data)
            .sort((a, b) => (a.sequencia || 0) - (b.sequencia || 0))
            .map((y) => y.id);
          const nv = add(card),
            i = antesId ? col.indexOf(antesId) : -1;
          col.splice(i < 0 ? col.length : i, 0, nv.id);
          resequenciar(all, x.id, data, col);
        },
        `OF ${o.numeroOF || ''}: etapa ${NOME_CLS[x.cls]} adicionada na ${x.rot} em ${U.fmtDate(data)}`,
        'programação: etapa adicionada'
      );
      return render();
    }
    if (modo === 'troca') {
      const inf = ctx.info.get(c.pedidoId),
        outros = (ctx.porOF.get(c.pedidoId) || []).filter((y) => y.id !== id && y.ordemEtapa === c.ordemEtapa);
      const classes = inf.roteiro
        .map((e) => e.cls)
        .filter((k) => k !== velha.cls || outros.length)
        .concat(x.cls);
      await salvarRoteiro(
        o,
        classes,
        `OF ${o.numeroOF || o.numero}: ${NOME_CLS[velha.cls]} trocada por ${NOME_CLS[x.cls]}`
      );
    }
    await gravar(
      (all) => {
        const r = all.find((y) => y.id === id),
          de = [r.maquinaId, r.data];
        r.maquinaId = x.id;
        r.maquinaCodigo = x.codigo;
        r.data = data;
        if (modo === 'troca') {
          r.etapa = G.ETAPA_DA_CLASSE[x.cls][0];
          r.etapaNome = G.ETAPA_DA_CLASSE[x.cls][1];
          r.ordemEtapa = G.ORDEM_CLASSE[x.cls];
        }
        const col = all
          .filter((y) => y.ativo !== false && y.maquinaId === x.id && y.data === data && y.id !== id)
          .sort((a, b) => (a.sequencia || 0) - (b.sequencia || 0))
          .map((y) => y.id);
        const i = antesId ? col.indexOf(antesId) : -1;
        col.splice(i < 0 ? col.length : i, 0, id);
        resequenciar(all, x.id, data, col);
        resequenciar(all, de[0], de[1]);
      },
      `OF ${o ? o.numeroOF : ''} movida para ${x.rot} em ${U.fmtDate(data)}${modo === 'troca' ? ' (etapa trocada)' : ''}`,
      'programação: OF movida'
    );
    render();
  }
  async function soltarOF(pedidoId, maqId, antesId) {
    const o = ctx.ped.get(pedidoId),
      x = ctx.byId.get(maqId);
    if (!o || !x) return;
    const inf = ctx.info.get(o.id);
    let e = pendentes(o).find((y) => y.cls === x.cls),
      autOF = false;
    if (!e) {
      const noRot = inf.roteiro.find((y) => y.cls === x.cls);
      if (noRot) {
        const ex = excesso(o, noRot.ordem, noRot.qtd || 1);
        if (ex) {
          if (!(await autorizar(o, [ex]))) return;
          autOF = true;
        }
      }
      const v = noRot
        ? 'ok'
        : await escolha(
            `OF ${o.numeroOF || o.numero} na ${x.rot}`,
            noRot
              ? ''
              : `<p>O roteiro atual da OF é <b>${inf.roteiro.map((y) => esc(y.nome)).join(' › ') || '—'}</b>. Adicionar <b>${esc(NOME_CLS[x.cls])}</b> ao roteiro e programar na ${esc(x.rot)}?</p>`,
            [['ok', noRot ? 'Programar mais' : '➕ Adicionar etapa e programar', 'primary']]
          );
      if (v !== 'ok') return;
      if (!noRot) {
        await salvarRoteiro(
          o,
          [...inf.roteiro.map((y) => y.cls), x.cls],
          `Etapa ${NOME_CLS[x.cls]} adicionada à OF ${o.numeroOF || o.numero}`
        );
        await carregar();
      }
      e = ctx.info.get(o.id).roteiro.find((y) => y.cls === x.cls) || {
        ...G.etapaAvulsa(o, x.cls, ctx.maqs, []),
        ordem: G.ORDEM_CLASSE[x.cls],
      };
      e = { ...e, qtd: e.qtd + (noRot ? e.qtd : 0) }; // "programar mais" = mais uma quantidade cheia (ajuste em Editar)
    }
    const ja = (ctx.porOF.get(o.id) || [])
      .filter((c) => c.ordemEtapa === e.ordem)
      .reduce((s, c) => s + (c.qtd || 0), 0);
    const card = novoCard(o, { ...e, qtd: Math.max(1, e.qtd - ja) }, x, st.dia, autOF ? { autorizado: true } : {});
    await gravar(
      (all, add) => {
        const col = all
          .filter((y) => y.ativo !== false && y.maquinaId === x.id && y.data === st.dia)
          .sort((a, b) => (a.sequencia || 0) - (b.sequencia || 0))
          .map((y) => y.id);
        const nv = add(card),
          i = antesId ? col.indexOf(antesId) : -1;
        col.splice(i < 0 ? col.length : i, 0, nv.id);
        resequenciar(all, x.id, st.dia, col);
      },
      `OF ${o.numeroOF || o.numero} programada: ${e.nome} na ${x.rot} em ${U.fmtDate(st.dia)}`,
      'programação: OF incluída'
    );
    P.ui.toast(`OF ${o.numeroOF || o.numero}: ${e.nome} na ${x.rot}`);
    render();
  }
  async function mover(id, passo) {
    const c = ctx.cards.find((y) => y.id === id);
    if (!c) return;
    await gravar(
      (all) => {
        const col = all
          .filter((y) => y.ativo !== false && y.maquinaId === c.maquinaId && y.data === c.data)
          .sort((a, b) => (a.sequencia || 0) - (b.sequencia || 0))
          .map((y) => y.id);
        const i = col.indexOf(id),
          j = i + passo;
        if (j < 0 || j >= col.length) return;
        [col[i], col[j]] = [col[j], col[i]];
        resequenciar(all, c.maquinaId, c.data, col);
      },
      'Sequência alterada',
      'programação reordenada'
    );
    render();
  }
  async function trocarDia(id, passo) {
    const c = ctx.cards.find((y) => y.id === id);
    if (!c) return;
    await soltarCard(id, c.maquinaId, G.proximoDiaUtil(c.data, ctx.params, passo), null);
  }
  async function remover(id) {
    const c = ctx.cards.find((y) => y.id === id),
      o = c && ctx.ped.get(c.pedidoId);
    await gravar(
      (all) => {
        const r = all.find((y) => y.id === id);
        r.ativo = false;
        resequenciar(all, r.maquinaId, r.data);
      },
      `OF ${o ? o.numeroOF : ''} retirada da programação (${c ? c.etapaNome : ''})`,
      'programação: OF retirada'
    );
    render();
  }

  // ---------- diálogos ----------
  const optMaq = (sel, cls) =>
    ctx.maqs
      .filter((x) => !cls || x.cls === cls || x.id === sel)
      .map((x) => `<option value="${x.id}"${x.id === sel ? ' selected' : ''}>${esc(x.rot)}</option>`)
      .join('');
  function editar(id) {
    const c = ctx.cards.find((y) => y.id === id);
    if (!c) return;
    const o = ctx.ped.get(c.pedidoId) || {},
      x = ctx.byId.get(c.maquinaId),
      ch = G.chapa(o);
    const d = P.ui
      .open(`<form method="dialog" class="dlg pg-dlg"><h2>OF ${esc(o.numeroOF || '—')} · ${esc(o.cliente || '')}</h2>
      <p class="mut">${esc(o.produto || '')}${ch ? ` · chapa ${ch.L}×${ch.W}${ch.partes > 1 ? ' (2 partes)' : ''}` : ''} · pedido ${esc(o.numero || '')} · ${U.fmtNum(o.qtdSolicitada)} cx</p>
      <label>Máquina<select name="m">${optMaq(c.maquinaId, x && x.cls)}</select></label>
      <label>Dia<input type="date" name="d" value="${c.data}"></label>
      <label>Quantidade nesta etapa<input type="number" name="q" min="1" step="1" value="${c.qtd}"></label>
      ${c.concluido ? `<label>Quantidade feita (corrigir)<input type="number" name="qf" min="0" step="1" value="${c.qtdFeita ?? c.qtd}"><small class="mut">Se fez tudo, coloque ${U.fmtNum(c.qtd)}: o cartão do restante é apagado e os Indicadores são corrigidos.</small></label>` : ''}
      <label>Etapa<input name="e" value="${esc(c.etapaNome || '')}"></label>
      <label>Setup (min) — vazio = automático<input type="number" name="s" min="0" step="1" value="${c.setupMin ?? ''}" placeholder="${Math.round((x && x.setup) || 0)} (setup da máquina)"></label>
      <label class="chk" style="align-self:end"><input type="checkbox" name="f"${c.concluido ? ' checked' : ''}> Etapa feita</label>
      <label class="chk" style="align-self:end" title="O replanejamento automático não mexe neste cartão"><input type="checkbox" name="fx"${c.fixo ? ' checked' : ''}> 📌 Fixar (não replanejar)</label>
      <label class="wide">Observação para o operador<textarea name="o" rows="2">${esc(c.obs || '')}</textarea></label>
      <fieldset class="wide"><legend>Dividir esta etapa</legend><div class="pg-split"><label>Quantidade a separar<input type="number" name="sq" min="1" step="1" placeholder="ex.: 300"></label><label>Para a máquina<select name="sm">${optMaq(c.maquinaId, x && x.cls)}</select></label><label>No dia<input type="date" name="sd" value="${c.data}"></label></div><small>O restante fica neste cartão. Use para mandar parte para outra máquina ou para outro dia (ex.: 700 impressas + 300 lisas).</small></fieldset>
      <div class="actions"><button value="rm" class="danger" formnovalidate>Remover da programação</button><button value="etapas" class="ghost" formnovalidate title="Escolher por quais máquinas a OF passa e programar outras etapas">Etapas da OF…</button><span class="grow"></span><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Salvar</button></div></form>`);
    d.onclose = async () => {
      const v = d.returnValue,
        f = d.querySelector('form');
      if (v === 'rm') return remover(id);
      if (v === 'etapas') return programar(c.pedidoId);
      if (v !== 'ok') return;
      const m = f.m.value,
        dt = f.d.value || c.data,
        q = Math.max(1, Math.round(+f.q.value || c.qtd)),
        sq = Math.round(+f.sq.value || 0);
      let autEd = false;
      if (q > c.qtd && !c.concluido) {
        const ex = excesso(o, c.ordemEtapa, q, c.id);
        if (ex) {
          if (!(await autorizar(o, [ex]))) return;
          autEd = true;
        }
      }
      if (sq && sq >= q)
        return P.ui.toast('A quantidade a separar precisa ser menor que a quantidade da etapa.', 'err');
      const nx = ctx.byId.get(m),
        sx = ctx.byId.get(f.sm.value),
        marcou = f.f.checked && !c.concluido,
        desmarcou = !f.f.checked && c.concluido;
      await gravar(
        (all, add) => {
          const r = all.find((y) => y.id === id),
            mudou = r.maquinaId !== m || r.data !== dt,
            de = [r.maquinaId, r.data];
          Object.assign(r, {
            maquinaId: m,
            maquinaCodigo: nx.codigo,
            data: dt,
            qtd: sq ? q - sq : q,
            etapaNome: f.e.value.trim() || r.etapaNome,
            setupMin: f.s.value === '' ? null : +f.s.value,
            fixo: f.fx.checked,
            obs: f.o.value.trim(),
          });
          if (autEd) r.autorizado = true;
          if (mudou) {
            r.sequencia = 999;
            resequenciar(all, m, dt);
            resequenciar(all, de[0], de[1]);
          }
          if (sq) {
            const n = {
              ...r,
              qtd: sq,
              maquinaId: sx.id,
              maquinaCodigo: sx.codigo,
              data: f.sd.value || dt,
              sequencia: 999,
              concluido: false,
            };
            delete n.id;
            add(n);
            resequenciar(all, sx.id, n.data);
          }
        },
        `OF ${o.numeroOF || ''}: etapa ${c.etapaNome} editada${sq ? ` e dividida (${sq} separadas)` : ''}`,
        'programação: OF editada'
      );
      if (c.concluido && !desmarcou && f.qf && f.qf.value !== '' && +f.qf.value !== (c.qtdFeita ?? c.qtd))
        await corrigirFeito(c, Math.max(0, Math.round(+f.qf.value)));
      if (desmarcou) await desfazer(id);
      render();
      if (marcou) concluir(id);
    };
  }
  // Programar / escolher as etapas da OF: as 4 etapas aparecem sempre; o PCP marca por onde a OF passa e o que programar agora.
  function programar(pedidoId) {
    const o = ctx.ped.get(pedidoId),
      inf = ctx.info.get(pedidoId),
      ch = G.chapa(o),
      rest = Math.max(0, (o.qtdSolicitada || 0) - (o.qtdProduzida || 0));
    const pend = pendentes(o).map((e) => e.cls),
      noRot = new Set(inf.roteiro.map((e) => e.cls)),
      auto = G.roteiro({ ...o, roteiroManual: null }, ctx.maqs).map((e) => e.cls);
    const linhas = G.CLASSES.map((k) => {
      const e = inf.roteiro.find((y) => y.cls === k) || {
        ...G.etapaAvulsa(o, k, ctx.maqs, inf.roteiro),
        ordem: G.ORDEM_CLASSE[k],
      };
      const ja = (ctx.porOF.get(o.id) || [])
          .filter((c) => c.ordemEtapa === G.ORDEM_CLASSE[k])
          .reduce((s, c) => s + (c.qtd || 0), 0),
        falta = Math.max(0, e.qtd - ja);
      const sug = e.opcoes && e.opcoes[0] && ctx.byCod.get(e.opcoes[0]);
      return `<tr class="${noRot.has(k) ? '' : 'pg-fora'}"><td><input type="checkbox" name="r_${k}"${noRot.has(k) ? ' checked' : ''} title="A OF passa por esta etapa"></td><td><input type="checkbox" name="p_${k}"${pend.includes(k) ? ' checked' : ''} title="Programar agora"></td><td><b>${esc(NOME_CLS[k])}</b>${auto.includes(k) ? ' <span class="pg-t ok">sugerida</span>' : ''}${ja ? `<br><small class="mut">${U.fmtNum(ja)} já programadas${falta ? '' : ' (completa)'}</small>` : ''}</td><td><select name="m_${k}">${optMaq(sug ? sug.id : '', k)}</select>${e.opcoes && e.opcoes.length > 1 && k === 'flexo' ? `<br><small class="mut">cabe em: ${e.opcoes.map((c) => esc((ctx.byCod.get(c) || {}).rot || c)).join(', ')}</small>` : ''}</td><td><input type="date" name="d_${k}" value="${st.dia}"></td><td><input type="number" name="q_${k}" value="${falta || e.qtd || rest}" min="1" step="1" style="width:90px"></td></tr>`;
    }).join('');
    const d = P.ui
      .open(`<form method="dialog" class="dlg pg-dlg wide"><h2>Etapas da OF ${esc(o.numeroOF || '—')} · ${esc(o.cliente)}</h2>
      <p class="mut">${esc(o.produto)}${ch ? ` · chapa ${ch.L}×${ch.W}${ch.partes > 1 ? ' — caixa em 2 partes' : ''}` : ''} · ${U.fmtNum(rest)} cx a fazer · ${fmtKg(inf.peso.kg ? inf.peso.kg * rest : null)}${inf.peso.fonte === 'estimado' ? ' (estimado)' : ''}<br>${inf.caminhao ? `Saída: <b>${esc(G.diaLongo(inf.caminhao))}</b> (${esc(G.ROTAS[inf.rota] || '')}) — precisa estar pronta até <b>${esc(G.diaLongo(inf.prontoAte))}</b>.${inf.prazo.atrasada ? ' <b class="pg-t ruim">saída da planilha vencida</b>' : ''}${inf.prazo.aviso ? ` <span class="pg-t aviso">${esc(inf.prazo.aviso)}</span>` : ''}` : `Rota: ${esc(G.ROTAS[inf.rota] || '—')}`}${inf.bloqueio ? ` <b class="pg-t ruim">${inf.bloqueio}</b>` : ''}</p>
      ${inf.roteiro[0] && inf.roteiro[0].nota ? `<p class="warnbox">${esc(inf.roteiro[0].nota)}</p>` : ''}
      <div class="tw"><table><thead><tr><th title="A OF passa por esta etapa">Passa</th><th title="Criar o cartão agora">Programar</th><th>Etapa</th><th>Máquina</th><th>Dia</th><th>Qtd</th></tr></thead><tbody>${linhas}</tbody></table></div>
      <small class="mut"><b>Passa</b> = a OF passa por essa etapa (fica no roteiro e aparece como pendente até ser programada). <b>Programar</b> = cria o cartão agora na máquina e no dia escolhidos. Ordem do fluxo: riscador › impressão › corte e vinco › colagem. Roteiro atual: <b>${inf.roteiro.map((e) => esc(e.nome)).join(' › ') || '—'}</b>${inf.roteiro[0] && inf.roteiro[0].manual ? ' (escolhido pelo PCP)' : ' (sugerido pela medida)'}.</small>
      <div class="actions">${inf.roteiro[0] && inf.roteiro[0].manual ? '<button value="auto" class="ghost" formnovalidate>Voltar ao roteiro sugerido</button>' : ''}<span class="grow"></span><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Salvar</button></div></form>`);
    const f = d.querySelector('form');
    G.CLASSES.forEach((k) => {
      f['p_' + k].onchange = () => {
        if (f['p_' + k].checked) f['r_' + k].checked = true;
      };
      f['r_' + k].onchange = () => {
        f['r_' + k].closest('tr').classList.toggle('pg-fora', !f['r_' + k].checked);
        if (!f['r_' + k].checked) f['p_' + k].checked = false;
      };
    });
    d.onclose = async () => {
      if (d.returnValue === 'auto') {
        await P.repo('pedidos').update(
          o.id,
          { roteiroManual: null },
          { motivo: `OF ${o.numeroOF || o.numero}: voltou ao roteiro sugerido`, acao: 'roteiro alterado' }
        );
        return render();
      }
      if (d.returnValue !== 'ok') return;
      const classes = G.CLASSES.filter((k) => f['r_' + k].checked || f['p_' + k].checked);
      if (!classes.length) return P.ui.toast('Marque pelo menos uma etapa.', 'err');
      const exs = G.CLASSES.filter((k) => f['p_' + k].checked)
        .map((k) => excesso(o, G.ORDEM_CLASSE[k], Math.max(1, Math.round(+f['q_' + k].value || 0))))
        .filter(Boolean);
      if (exs.length && !(await autorizar(o, exs))) return;
      const autCls = new Set(exs.map((x) => G.CLASSES.find((k) => NOME_CLS[k] === x.etapa)));
      await salvarRoteiro(o, classes);
      const novos = [];
      for (const k of G.CLASSES) {
        if (!f['p_' + k].checked) continue;
        const x = ctx.byId.get(f['m_' + k].value);
        if (!x) continue;
        const e = inf.roteiro.find((y) => y.cls === k) || G.etapaAvulsa(o, k, ctx.maqs, inf.roteiro);
        novos.push(
          novoCard(
            o,
            { ...e, ordem: G.ORDEM_CLASSE[k], qtd: Math.max(1, Math.round(+f['q_' + k].value || e.qtd)) },
            x,
            f['d_' + k].value || st.dia,
            autCls.has(k) ? { autorizado: true } : {}
          )
        );
      }
      if (novos.length)
        await gravar(
          (all, add) => {
            novos.forEach(add);
            new Set(novos.map((c) => c.maquinaId + '|' + c.data)).forEach((kk) => {
              const [m, dd] = kk.split('|');
              resequenciar(all, m, dd);
            });
          },
          `OF ${o.numeroOF || o.numero} programada (${novos.map((c) => c.etapaNome).join(', ')})`,
          'programação: OF incluída'
        );
      render();
    };
  }
  // Etapas pendentes considerando uma lista de cartões (usado no replanejamento).
  function pendentesCom(o, cards) {
    const inf = ctx.info.get(o.id),
      cs = cards.filter((c) => c.pedidoId === o.id);
    return inf.roteiro
      .map((e) => ({ e, ja: cs.filter((c) => c.ordemEtapa === e.ordem).reduce((s, c) => s + (c.qtd || 0), 0) }))
      .filter((r) => r.ja < r.e.qtd)
      .map((r) => ({ ...r.e, qtd: Math.max(1, r.e.qtd - r.ja) }));
  }
  function sugerir() {
    const d = P.ui.open(`<form method="dialog" class="dlg pg-dlg wide"><h2>Sugerir programação</h2>
      <p class="mut">O sistema ordena as OFs pela data em que precisam estar <b>prontas</b> (o dia útil antes da saída do caminhão), junta o mesmo cliente na mesma máquina e respeita o turno, a ordem riscador › flexo › coladeira e os dias do corte e vinco. No fim mostra o que não fica pronto a tempo.</p>
      <label>Começar em<input type="date" name="d" value="${st.dia}"></label><label>Quantos dias úteis olhar<input type="number" name="n" value="8" min="1" max="30"></label>
      <fieldset class="wide"><legend>Como</legend>
        <label class="chk"><input type="radio" name="modo" value="preencher" checked> <b>Só preencher o espaço livre</b>: o que já está programado não muda.</label><br>
        <label class="chk"><input type="radio" name="modo" value="refazer"> <b>Replanejar por prazo a partir do dia escolhido</b>: reorganiza tudo o que ainda não foi feito, mantendo as etapas <b>feitas</b>, as <b>📌 fixadas</b> e as OFs sem chapa já programadas. Use quando entrar pedido urgente ou a planilha mudar.</label></fieldset>
      <div class="tw" style="max-height:300px;overflow:auto" id="pgCand"></div>
      <div class="actions"><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Sugerir</button></div></form>`);
    const f = d.querySelector('form');
    const base = () => {
      const refazer = f.modo.value === 'refazer',
        ini = f.d.value || st.dia;
      const soltos = refazer
        ? ctx.cards.filter(
            (c) => c.data >= ini && !c.concluido && !c.fixo && !(ctx.info.get(c.pedidoId) || {}).bloqueio
          )
        : [];
      const ids = new Set(soltos.map((c) => c.id)),
        ficam = ctx.cards.filter((c) => !ids.has(c.id));
      const cand = ctx.pedidos
        .filter(ativa)
        .map((o) => ({ o, inf: ctx.info.get(o.id), pend: pendentesCom(o, ficam) }))
        .filter((r) => r.pend.length && !r.inf.bloqueio)
        .sort(porPrazo);
      return { refazer, ini, soltos, ficam, cand };
    };
    const lista = () => {
      const { cand, soltos, refazer } = base();
      d.querySelector('#pgCand').innerHTML =
        `${refazer ? `<p class="warnbox">${soltos.length} etapas já programadas a partir de ${U.fmtDate(f.d.value)} serão reorganizadas.</p>` : ''}<table><thead><tr><th><input type="checkbox" id="pgAll" checked></th><th>OF</th><th>Cliente</th><th>Pronto até</th><th>Sai</th><th>Falta programar</th></tr></thead><tbody>${cand.map(({ o, inf, pend }) => `<tr><td><input type="checkbox" name="c" value="${o.id}" checked></td><td>${esc(o.numeroOF || '—')}</td><td>${esc(o.cliente)}</td><td><b>${inf.prontoAte ? G.diaCurto(inf.prontoAte) : '—'}</b>${inf.prazo.atrasada ? ' <span class="pg-t ruim">vencida</span>' : ''}</td><td>${inf.caminhao ? G.diaCurto(inf.caminhao) + ' · ' + esc((G.ROTAS[inf.rota] || '').split(' /')[0]) : esc(G.ROTAS[inf.rota] || '')}</td><td>${pend.map((e) => esc(e.nome)).join(', ')}</td></tr>`).join('') || '<tr><td colspan="6">Nada pendente (OFs sem chapa ou com pagamento pendente ficam de fora).</td></tr>'}</tbody></table>`;
      const a = d.querySelector('#pgAll');
      if (a) a.onchange = () => d.querySelectorAll('[name=c]').forEach((i) => (i.checked = a.checked));
    };
    lista();
    f.d.onchange = lista;
    f.querySelectorAll('[name=modo]').forEach((r) => (r.onchange = lista));
    d.onclose = async () => {
      if (d.returnValue !== 'ok') return;
      const { refazer, ini, soltos, ficam, cand } = base(),
        ids = new Set([...f.querySelectorAll('[name=c]:checked')].map((i) => i.value));
      const sel = cand
        .filter((r) => ids.has(r.o.id))
        .map((r) => ({ o: r.o, etapas: r.pend, prontoAte: r.inf.prontoAte, saida: r.inf.caminhao }));
      const { novos, avisos, atrasos } = G.sugerir(
        sel,
        ficam,
        ctx.maqs,
        ctx.params,
        ini,
        Math.max(1, +f.n.value || 8),
        { hoje: U.today(), agoraMin: G.minutoAgora(ctx.params) }
      );
      if (!novos.length && !soltos.length) return P.ui.toast(avisos[0] || 'Nada coube no período.', 'err');
      const soltosIds = new Set(soltos.map((c) => c.id));
      await gravar(
        (all, add) => {
          all.forEach((r) => {
            if (soltosIds.has(r.id)) r.ativo = false;
          });
          novos.forEach(add);
          new Set([...novos, ...soltos].map((c) => c.maquinaId + '|' + c.data)).forEach((k) => {
            const [m, dd] = k.split('|');
            resequenciar(all, m, dd);
          });
        },
        `${refazer ? 'Replanejamento por prazo' : 'Sugestão automática'} a partir de ${U.fmtDate(ini)}: ${novos.length} etapas de ${new Set(novos.map((c) => c.pedidoId)).size} OFs${refazer ? ` (${soltos.length} reorganizadas)` : ''}`,
        refazer ? 'programação: replanejamento por prazo' : 'programação: sugestão automática'
      );
      await render();
      const atr = atrasos.filter((a) => a.situacao === 'atraso'),
        man = atrasos.filter((a) => a.situacao === 'manha');
      if (atrasos.length || avisos.length) {
        const linha = (a) =>
          `<tr><td>${esc(a.o.numeroOF || '—')}</td><td>${esc(a.o.cliente)}</td><td>${G.diaCurto(a.saida)}</td><td>${G.diaCurto(a.prontoAte)}</td><td><b>${G.diaCurto(a.ultimoDia)} ${esc(a.hora)}</b></td></tr>`;
        P.ui.open(`<div class="dlg"><h2>${novos.length} etapas programadas</h2>
          ${atr.length || avisos.length ? `<h3>⚠ ${atr.length + avisos.length} OF(s) não ficam prontas a tempo</h3><p class="mut">Terminam depois da manhã do dia da saída (ou não couberam). Opções: hora extra, mover OF menos urgente (arraste), dividir em outra máquina ou combinar nova saída.</p><div class="tw"><table><thead><tr><th>OF</th><th>Cliente</th><th>Sai</th><th>Ideal pronta</th><th>Termina</th></tr></thead><tbody>${atr.map(linha).join('')}${avisos.map((t) => `<tr><td colspan="5">${esc(t)}</td></tr>`).join('')}</tbody></table></div>` : ''}
          ${man.length ? `<h3>${man.length} OF(s) terminam na manhã do dia da saída</h3><p class="mut">Não deu para fechar no dia anterior; ficam prontas até ${esc(ctx.params.limiteManha || '12:00')} do dia da saída. Só funciona se o caminhão sair à tarde: confirme com a expedição.</p><div class="tw"><table><thead><tr><th>OF</th><th>Cliente</th><th>Sai</th><th>Ideal pronta</th><th>Termina</th></tr></thead><tbody>${man.map(linha).join('')}</tbody></table></div>` : ''}
          <div class="actions"><button class="primary" onclick="PCP.ui.close()">Entendi</button></div></div>`);
      } else P.ui.toast(`${novos.length} etapas programadas. Todas ficam prontas antes da saída.`);
    };
  }
  // ---------- conclusão: lança a produção nos Indicadores ----------
  async function concluir(id) {
    await carregar();
    const c = ctx.cards.find((y) => y.id === id);
    if (!c) return;
    const o = ctx.ped.get(c.pedidoId) || {},
      x = ctx.byId.get(c.maquinaId),
      m = ctx.maquinas.find((y) => y.id === c.maquinaId),
      I = P.indicadores;
    const metas = await P.storage.load('metasMaquinas'),
      hoje = U.today(),
      dt0 = c.data > hoje ? hoje : c.data;
    const unid = (I && ((I.metaNaData(metas, c.maquinaId, dt0) || {}).unidade || I.unidadeMaquina(m))) || 'caixas';
    // Última etapa do roteiro: o item fica pronto e pode ir direto para a Programação de entregas.
    const infC = ctx.info.get(c.pedidoId) || { roteiro: [] },
      ultima = c.ordemEtapa >= Math.max(0, ...infC.roteiro.map((e) => e.ordem)),
      vaiEntrega = ultima && P.entregas && (!P.auth || P.auth.podeGravar('entregas'));
    // Primeira etapa do roteiro: oferece a baixa das chapas no Estoque de chapas (lote reservado para a OF primeiro, depois o que melhor encaixa).
    let opcChapa = [];
    const primeira = c.ordemEtapa <= Math.min(...infC.roteiro.map((e) => e.ordem), 99);
    if (primeira && P.chapas && (!P.auth || P.auth.podeGravar('chapas'))) {
      try {
        const cc = await P.chapas.carregar(),
          oo = ctx.ped.get(c.pedidoId),
          r = oo && P.chapas.riscoDaOF(oo);
        if (r)
          opcChapa = cc.lotes
            .filter((l) => (l.quantidade || 0) > 0 && (!r.tipo || l.tipo === r.tipo))
            .map((l) => ({
              l,
              e: P.chapas.encaixe(l, r),
              res: (l.reservas || []).filter((x) => x.pedidoId === oo.id).reduce((s2, x) => s2 + x.qtd, 0),
            }))
            .filter((x) => x.e)
            .sort((x, y) => (y.res > 0) - (x.res > 0) || y.e.exato - x.e.exato || x.e.perda - y.e.perda);
      } catch (e) {
        console.warn(e);
      }
    }
    const d = P.ui.open(`<form method="dialog" class="dlg pg-dlg"><h2>✓ Etapa feita · OF ${esc(o.numeroOF || '—')}</h2>
      <p class="mut">${esc(o.cliente || '')} · ${esc(c.etapaNome || '')} na ${esc(x ? x.rot : '')}. A quantidade feita entra nos <b>Indicadores</b> como produção da máquina no dia.</p>
      <label>Quantidade feita<input type="number" name="q" min="0" step="1" value="${c.qtd}" required></label>
      <label>Unidade<input name="u" value="${esc(unid)}" required></label>
      <label>Dia da produção<input type="date" name="d" value="${dt0}" max="${hoje}" required></label>
      <label class="wide">Observação<input name="o" placeholder="ex.: faltou chapa, refugo, troca de faca"></label>
      <label class="chk wide" id="pgResto"><input type="checkbox" name="r" checked> Faltou fazer <b id="pgFalta"></b>: criar cartão com o restante no próximo dia útil <small class="mut">(desmarque se a etapa terminou com menos — ex.: a OF fechou com menos caixas)</small></label>
      ${opcChapa.length ? `<fieldset class="wide"><legend>🧱 Chapas usadas (Estoque de chapas)</legend><label class="chk"><input type="checkbox" name="bx"${opcChapa[0].res > 0 ? ' checked' : ''}> Baixar do estoque</label><div class="pg-split"><label>Lote<select name="bxl">${opcChapa.map((x) => `<option value="${x.l.id}" data-rende="${x.e.rende}">${esc(x.l.tipo)} ${x.l.largura}×${x.l.comprimento} · ${U.fmtNum(x.l.quantidade)} un${x.res ? ' · reservada p/ esta OF' : ''}${x.e.exato ? ' · exata' : ''}${x.e.rende > 1 ? ' · rende ' + x.e.rende : ''}</option>`).join('')}</select></label><label>Chapas<input name="bxq" type="number" min="1" step="1" value="${Math.ceil(c.qtd / (opcChapa[0].e.rende || 1))}"></label></div></fieldset>` : ''}
      ${vaiEntrega ? `<fieldset class="wide"><legend>📦 Pronto para entregar</legend><label class="chk"><input type="checkbox" name="ent" checked> Enviar para a <b>Programação de entregas</b></label><div class="pg-split"><label>Dia da entrega (vazio = o comercial decide)<input type="date" name="de" value="${infC.caminhao && infC.caminhao >= hoje ? infC.caminhao : ''}"></label><label>Período<select name="pe"><option value="">dia todo</option><option value="manha">manhã</option><option value="tarde">tarde</option></select></label></div></fieldset>` : ''}
      <div id="pgErr" class="wide"></div>
      <div class="actions"><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Lançar</button></div></form>`);
    const f = d.querySelector('form'),
      resto = () => {
        const q = +f.q.value;
        d.querySelector('#pgResto').style.display = q >= 0 && q < c.qtd ? '' : 'none';
        const pf = d.querySelector('#pgFalta');
        if (pf) pf.textContent = U.fmtNum(Math.max(0, c.qtd - q));
      };
    f.q.oninput = resto;
    resto();
    f.onsubmit = async (e) => {
      if (e.submitter && e.submitter.value !== 'ok') return;
      e.preventDefault();
      const q = Math.round(+f.q.value),
        ppc = c.ppc || 1;
      const v = {
        data: f.d.value,
        maquinaId: c.maquinaId,
        quantidade: ppc > 1 ? Math.round(q / ppc) : q,
        unidade: I ? I.unidade(f.u.value) : f.u.value.trim(),
        pedidoId: c.pedidoId,
        operacao: c.etapaNome || '',
        observacao: [
          `Programação diária: OF ${o.numeroOF || ''}${ppc > 1 ? ` (${q} peças = ${Math.round(q / ppc)} jogos)` : ''}`,
          f.o.value.trim(),
        ]
          .filter(Boolean)
          .join(' · '),
        informadoPor: P.session.usuario(),
        origem: 'programacao',
        programacaoId: c.id,
      };
      const erros = I ? I.validarRegistro(v, ctx.maquinas, metas) : [];
      if (erros.length) {
        d.querySelector('#pgErr').innerHTML = `<div class="errbox">${erros.map(esc).join('<br>')}</div>`;
        return;
      }
      const reg = await P.repo('producao').create(v, {
        motivo: `Etapa concluída na Programação diária (OF ${o.numeroOF || ''})`,
      });
      if (f.bx && f.bx.checked && +f.bxq.value > 0) {
        try {
          const cc = await P.chapas.carregar(),
            lt = cc.lotes.find((l) => l.id === f.bxl.value);
          if (lt)
            await P.chapas.baixar(
              lt,
              Math.min(lt.quantidade, Math.round(+f.bxq.value)),
              ctx.ped.get(c.pedidoId),
              `${c.etapaNome} feita na ${x ? x.rot : ''}`,
              'programacao'
            );
        } catch (e2) {
          P.ui.toast('Não foi possível baixar as chapas: ' + e2.message, 'err');
        }
      }
      if (vaiEntrega && f.ent && f.ent.checked && q > 0) {
        try {
          await P.entregas.criarDeOF(
            ctx.ped.get(c.pedidoId) || o,
            {
              quantidade: ppc > 1 ? Math.round(q / ppc) : q,
              dataPronto: v.data,
              dataEntrega: f.de.value,
              periodo: f.pe.value,
              origem: 'programacao',
              programacaoId: c.id,
            },
            `OF ${o.numeroOF || ''} pronta (última etapa ${c.etapaNome}) e enviada para a programação de entregas`
          );
        } catch (e2) {
          P.ui.toast('Não foi possível enviar para entregas: ' + e2.message, 'err');
        }
      }
      const faltou = Math.max(0, c.qtd - q),
        criar = faltou > 0 && f.r.checked,
        prox = G.proximoDiaUtil(c.data < hoje ? hoje : c.data, ctx.params);
      await gravar(
        (all, add) => {
          const r = all.find((y) => y.id === id);
          Object.assign(r, { concluido: true, qtdFeita: q, producaoId: reg.id, dataFeita: v.data });
          if (criar) {
            const n = {
              ...r,
              qtd: faltou,
              data: prox,
              sequencia: 999,
              concluido: false,
              qtdFeita: null,
              producaoId: null,
              dataFeita: null,
              fixo: false,
              restanteDe: id,
              obs: [`Restante da OF (feito ${q} de ${c.qtd})`, r.obs].filter(Boolean).join(' · '),
            };
            delete n.id;
            add(n);
            resequenciar(all, n.maquinaId, prox);
          }
        },
        `OF ${o.numeroOF || ''}: ${c.etapaNome} feita (${q} ${v.unidade}) e lançada nos Indicadores${criar ? `; restante ${faltou} para ${U.fmtDate(prox)}` : ''}`,
        'programação: etapa concluída'
      );
      P.ui.close();
      P.ui.toast(`Lançado nos Indicadores: ${U.fmtNum(v.quantidade)} ${v.unidade} na ${x ? x.rot : ''}.`);
      render();
    };
  }
  // Corrige a quantidade feita: ajusta o lançamento nos Indicadores e, se completou a etapa, apaga o cartão do restante.
  async function corrigirFeito(c, qf) {
    const ppc = c.ppc || 1;
    if (c.producaoId) {
      try {
        await P.repo('producao').update(
          c.producaoId,
          { quantidade: ppc > 1 ? Math.round(qf / ppc) : qf },
          { motivo: `Quantidade feita corrigida na Programação diária (OF ${c.numeroOF || ''})` }
        );
      } catch (e) {
        console.warn(e);
      }
    }
    await gravar(
      (all) => {
        const r = all.find((y) => y.id === c.id);
        r.qtdFeita = qf;
        if (qf >= r.qtd)
          all
            .filter((y) => y.restanteDe === c.id && y.ativo !== false && !y.concluido)
            .forEach((y) => {
              y.ativo = false;
              resequenciar(all, y.maquinaId, y.data);
            });
      },
      `OF ${c.numeroOF || ''}: ${c.etapaNome} — quantidade feita corrigida para ${qf}${qf >= c.qtd ? ' (etapa completa; cartão do restante removido)' : ''}`,
      'programação: quantidade feita corrigida'
    );
  }
  async function desfazer(id) {
    const c = (await P.storage.load(COL)).find((y) => y.id === id);
    if (!c) return;
    try {
      for (const e of (await P.storage.load('entregas')).filter(
        (y) => y.programacaoId === id && y.ativo !== false && y.status !== 'ENTREGUE'
      ))
        await P.repo('entregas').update(
          e.id,
          { ativo: false },
          { acao: 'desconsiderado', motivo: 'Conclusão desfeita na Programação diária' }
        );
    } catch (e) {
      console.warn(e);
    }
    if (c.producaoId) {
      try {
        await P.repo('producao').update(
          c.producaoId,
          { ativo: false },
          { acao: 'desconsiderado', motivo: 'Conclusão desfeita na Programação diária' }
        );
      } catch (e) {
        console.warn(e);
      }
    }
    await gravar(
      (all) => {
        const r = all.find((y) => y.id === id);
        Object.assign(r, { concluido: false, qtdFeita: null, producaoId: null, dataFeita: null });
        all
          .filter((y) => y.restanteDe === id && y.ativo !== false && !y.concluido)
          .forEach((y) => {
            y.ativo = false;
            resequenciar(all, y.maquinaId, y.data);
          });
      },
      `OF ${c.numeroOF || ''}: conclusão de ${c.etapaNome} desfeita (retirada dos Indicadores; cartão do restante removido)`,
      'programação: conclusão desfeita'
    );
  }
  function setupMaquina(x) {
    if (!x) return;
    const p = ctx.params;
    const d = P.ui.open(`<form method="dialog" class="dlg pg-dlg"><h2>Setup · ${esc(x.rot)}</h2>
      <p class="mut">Tempo de acerto de cada OF nesta máquina. Fica gravado no sistema (não precisa instalar nova versão) e entra no backup. Quando o cliente se repete em seguida, o sistema usa ${Math.round((p.mesmoCliente || 1) * 100)}% desse tempo.</p>
      <label>Setup desta máquina (min) — vazio = usar o padrão<input type="number" name="s" min="0" step="1" value="${x.setupProprio ? x.setup : ''}" placeholder="padrão: ${p.setupPadrao}"></label>
      <label>Setup padrão de todas as máquinas (min)<input type="number" name="g" min="0" step="1" value="${p.setupPadrao}"></label>
      <label class="chk wide"><input type="checkbox" name="all"> Aplicar o padrão a todas as máquinas (apaga os valores próprios)</label>
      <div class="actions"><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Salvar</button></div></form>`);
    d.onclose = async () => {
      if (d.returnValue !== 'ok') return;
      const f = d.querySelector('form'),
        n = JSON.parse(JSON.stringify(p));
      n.setupPadrao = f.g.value === '' ? 25 : Math.max(0, +f.g.value);
      n.maquinas = n.maquinas || {};
      if (f.all.checked) Object.values(n.maquinas).forEach((m) => delete m.setup);
      else {
        n.maquinas[x.codigo] = n.maquinas[x.codigo] || {};
        if (f.s.value === '' || +f.s.value === n.setupPadrao) delete n.maquinas[x.codigo].setup;
        else n.maquinas[x.codigo].setup = Math.max(0, +f.s.value);
      }
      await G.salvarParametros(
        n,
        f.all.checked
          ? `Setup padrão ${n.setupPadrao} min aplicado a todas as máquinas`
          : `Setup da ${x.rot}: ${f.s.value === '' ? 'padrão (' + n.setupPadrao + ' min)' : f.s.value + ' min'}; padrão ${n.setupPadrao} min`
      );
      P.ui.toast('Setup salvo. Os horários foram recalculados.');
      render();
    };
  }
  function parametros() {
    const p = ctx.params,
      t = p.turno;
    const linhas = ctx.maquinas
      .filter((m) => m.ativo !== false && m.codigo !== 'ACAB-01')
      .map((m) => {
        const x = G.paramMaquina(m, p);
        return `<tr><td><input type="checkbox" name="mo_${esc(m.codigo)}"${x.mostrar ? ' checked' : ''}></td><td><b>${esc(m.codigo)}</b><br><small>${esc(m.nome)}</small></td><td><input name="ro_${esc(m.codigo)}" value="${esc(x.rot)}"></td><td><input name="op_${esc(m.codigo)}" value="${esc(x.op)}"></td><td><input type="number" name="se_${esc(m.codigo)}" value="${x.setupProprio ? x.setup : ''}" placeholder="${p.setupPadrao}" style="width:70px"></td><td><input type="number" name="ve_${esc(m.codigo)}" value="${x.vel ?? ''}" style="width:80px">${x.velMin && x.velMax ? `<br><small>${x.velMin}–${x.velMax} conforme o tamanho da peça</small>` : ''}</td><td><small>${esc(x.velMin ? 'informado pela fábrica (sem fator)' : x.fonte)}</small></td></tr>`;
      })
      .join('');
    const exc = Object.entries(p.excecoes || {})
      .sort()
      .map(([d, r]) => `${d.split('-').reverse().join('/')}=${r.length ? r.join('+') : 'nenhum'}`)
      .join('\n');
    const cam = [1, 2, 3, 4, 5, 6]
      .map(
        (w) =>
          `<label>${['', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][w]}<select name="cw${w}" multiple size="3">${['CENTRO', 'CAPITAL', 'INTERIOR'].map((k) => `<option value="${k}"${((p.caminhoes || {})[w] || []).includes(k) ? ' selected' : ''}>${esc(G.ROTAS[k])}</option>`).join('')}</select></label>`
      )
      .join('');
    const d = P.ui.open(`<form method="dialog" class="dlg pg-dlg wide"><h2>Parâmetros da programação</h2>
      <fieldset class="wide"><legend>Turno</legend><div class="pg-split"><label>Entrada<input type="time" name="ti" value="${t.inicio}"></label><label>Saída<input type="time" name="tf" value="${t.fim}"></label><label>Almoço início<input type="time" name="ai" value="${t.almocoInicio}"></label><label>Almoço fim<input type="time" name="af" value="${t.almocoFim}"></label><label>Pausas (pagas)<input name="pa" value="${(t.pausas || []).map((x) => x.join('-')).join(', ')}"></label><label title="Exceção: OF que sai no mesmo dia (caminhão à tarde) precisa terminar até este horário">Limite da manhã no dia da saída<input type="time" name="lm" value="${esc(p.limiteManha || '12:00')}"></label></div><small>Minutos úteis por dia: <b>${G.minutosUteis(t)}</b>.</small></fieldset>
      <fieldset class="wide"><legend>Ritmo</legend><div class="pg-split"><label>Setup padrão de todas as máquinas (min)<input type="number" name="sp" min="0" step="1" value="${p.setupPadrao}"></label><label>Fator de melhoria da velocidade (1,2 = 20% mais rápido que o histórico; não afeta o setup)<input type="number" name="fa" step="0.05" min="0.5" max="3" value="${p.fator}"></label><label>Setup com mesmo cliente em seguida (× do setup)<input type="number" name="mc" step="0.05" min="0" max="1" value="${p.mesmoCliente}"></label></div></fieldset>
      <fieldset class="wide"><legend>Máquinas no quadro</legend><div class="tw"><table><thead><tr><th>No quadro</th><th>Código</th><th>Nome curto</th><th>Operador(es)</th><th>Setup (min)<br><small>vazio = padrão</small></th><th>Caixas/h</th><th>Origem do valor</th></tr></thead><tbody>${linhas}</tbody></table></div><small>Velocidades medidas no MDMBox (jun–nov/2026), antes do fator. Setup: deixe vazio para usar o padrão; preencha só a máquina que for diferente.</small></fieldset>
      <fieldset class="wide"><legend>Caminhões da semana normal</legend><div class="pg-split">${cam}</div><small>Ctrl+clique para marcar mais de uma rota no mesmo dia.</small></fieldset>
      <label class="wide">Exceções de caminhão (uma por linha: dd/mm/aaaa=CAPITAL, INTERIOR, CENTRO, combinações com + ou "nenhum")<textarea name="ex" rows="4">${esc(exc)}</textarea></label>
      <label class="wide">Feriados (dd/mm/aaaa separados por vírgula)<input name="fe" value="${(p.feriados || []).map((x) => x.split('-').reverse().join('/')).join(', ')}"></label>
      <div class="actions"><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Salvar</button></div></form>`);
    d.onclose = async () => {
      if (d.returnValue !== 'ok') return;
      const f = d.querySelector('form'),
        n = JSON.parse(JSON.stringify(p));
      const dt = (s) => {
        const v = U.parseDate(s.trim());
        return v || null;
      };
      n.turno = {
        inicio: f.ti.value,
        fim: f.tf.value,
        almocoInicio: f.ai.value,
        almocoFim: f.af.value,
        pausas: f.pa.value
          .split(',')
          .map((s) =>
            s
              .trim()
              .split('-')
              .map((y) => y.trim())
          )
          .filter((x) => x.length === 2 && G.hm(x[0]) != null && G.hm(x[1]) != null),
      };
      n.limiteManha = f.lm.value || '12:00';
      n.setupPadrao = f.sp.value === '' ? 25 : Math.max(0, +f.sp.value);
      n.fator = +f.fa.value || 1;
      n.mesmoCliente = +f.mc.value || 1;
      n.caminhoes = {};
      [1, 2, 3, 4, 5, 6].forEach((w) => {
        const v = [...f['cw' + w].selectedOptions].map((o) => o.value);
        if (v.length) n.caminhoes[w] = v;
      });
      n.excecoes = {};
      f.ex.value.split('\n').forEach((l) => {
        const [a, b] = l.split('=');
        const k = a && dt(a);
        if (!k || b == null) return;
        n.excecoes[k] = /nenhum/i.test(b)
          ? []
          : b
              .toUpperCase()
              .split(/[+,\s]+/)
              .filter((y) => ['CENTRO', 'CAPITAL', 'INTERIOR'].includes(y));
      });
      n.feriados = f.fe.value.split(',').map(dt).filter(Boolean);
      n.maquinas = {};
      ctx.maquinas
        .filter((m) => m.ativo !== false && m.codigo !== 'ACAB-01')
        .forEach((m) => {
          const c = m.codigo,
            g = (k) => f[k + '_' + c];
          if (!g('ro')) return;
          const b = G.paramMaquina(m, { ...n, maquinas: {} }),
            v = {
              mostrar: g('mo').checked,
              rot: g('ro').value.trim(),
              op: g('op').value.trim(),
              setup: g('se').value === '' ? null : +g('se').value,
              vel: g('ve').value === '' ? null : +g('ve').value,
            },
            o = {};
          // Grava só o que for diferente do padrão (assim correções futuras dos valores medidos continuam valendo).
          for (const k of Object.keys(v)) if (v[k] !== b[k] && !(v[k] == null && b[k] == null)) o[k] = v[k];
          if (Object.keys(o).length) n.maquinas[c] = o;
        });
      await G.salvarParametros(n);
      P.ui.toast('Parâmetros salvos.');
      render();
    };
  }

  // ---------- Excel por máquina ----------
  function fichaMaquina(x, iso) {
    const S = X.S,
      p = ctx.params,
      tl = dia(iso).get(x.id) || [],
      cap = G.capacidadeDia(iso, p, x),
      pendL = tl.filter((c) => !c.concluido),
      usado = pendL.length ? pendL[pendL.length - 1].fim : 0,
      t = p.turno;
    const L = [],
      blank = (n) => Array.from({ length: n }, () => ({ v: '', s: S.base }));
    const N = 17;
    L.push({
      h: 30,
      cells: [
        { v: 'EMBALAGENS MODELO — PROGRAMAÇÃO DE PRODUÇÃO', s: S.titulo },
        ...Array.from({ length: N - 1 }, () => ({ s: S.titulo })),
      ],
    });
    L.push({
      h: 22,
      cells: [
        { v: `Máquina: ${x.rot}${x.nome && x.nome !== x.rot ? ' (' + x.nome + ')' : ''}`, s: S.subtitulo },
        ...blank(4),
        { v: G.diaLongo(iso), s: S.subtitulo },
        ...blank(3),
        { v: `Operador: ${x.op || '________________'}`, s: S.subtitulo },
        ...blank(7),
      ],
    });
    L.push({
      h: 18,
      cells: [
        {
          v: `Turno ${t.inicio}–${t.fim} · almoço ${t.almocoInicio}–${t.almocoFim} · pausas ${(t.pausas || []).map((z) => z.join('–')).join(' e ')} · ${G.minutosUteis(t)} min úteis`,
          s: S.info,
        },
        ...blank(12),
        {
          v: `${pendL.length ? 'Fim previsto: ' + G.relogio(usado, t, true) : 'Sem etapas pendentes'}${usado > cap + 0.5 ? ' — PASSA DO TURNO' : ''}`,
          s: S.rotulo,
        },
        ...blank(3),
      ],
    });
    L.push({ h: 6, cells: [] });
    const H = [
      'Seq',
      'Horário previsto',
      'Setup (min)',
      'OF',
      'Pedido',
      'Cliente',
      'Produto / medida',
      'Etapa',
      'Quantidade',
      'Peso (kg)',
      'Próxima etapa',
      'Saída / pronto até',
      'Observações',
      'Qtd feita',
      'Início real',
      'Fim real',
      'Refugo',
    ];
    L.push({ h: 30, cells: H.map((v) => ({ v, s: S.cab })) });
    const r0 = L.length + 1,
      extraMerges = [];
    let almoco = false;
    for (const c of tl) {
      if (!c.concluido && c.periodo === 'tarde' && !almoco) {
        almoco = true;
        L.push({
          h: 20,
          cells: [
            { v: `ALMOÇO ${p.turno.almocoInicio}–${p.turno.almocoFim}  ·  TARDE`, s: S.faixa },
            ...Array.from({ length: N - 1 }, () => ({ s: S.faixa })),
          ],
        });
        extraMerges.push(`A${L.length}:Q${L.length}`);
      }
      const o = ctx.ped.get(c.pedidoId) || {},
        inf = ctx.info.get(c.pedidoId) || { roteiro: [] },
        A = alertas(c),
        ult = Math.max(...inf.roteiro.map((e) => e.ordem), 0);
      const prox = (ctx.porOF.get(c.pedidoId) || [])
        .filter((y) => y.ordemEtapa > c.ordemEtapa)
        .sort((a, b) => a.ordemEtapa - b.ordemEtapa || a.data.localeCompare(b.data))[0];
      const proxTxt = prox
        ? `${(ctx.byId.get(prox.maquinaId) || {}).rot || ''} · ${G.diaCurto(prox.data)}`
        : c.ordemEtapa < ult
          ? (inf.roteiro.find((e) => e.ordem > c.ordemEtapa) || {}).nome + ' (não programada)'
          : 'Expedição';
      const ch = G.chapa(o),
        kg = kgCard(c);
      const obs = [
        c.obs,
        c.ordemEtapa === ult && inf.caminhao === iso
          ? `SAI HOJE À TARDE: terminar até ${ctx.params.limiteManha || '12:00'}`
          : '',
        c.mesmoCliente ? 'Mesmo cliente da OF anterior: aproveitar tinta/acerto' : '',
        ch && ch.partes > 1 ? 'Caixa em 2 partes' : '',
        ...A.map((a) => a.t.toUpperCase()),
        c.estouro ? 'PASSA DO TURNO' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      L.push({
        h: 46,
        cells: [
          { v: c.sequencia, s: S.centro },
          {
            v: c.concluido
              ? 'FEITO'
              : `${c.hIni} – ${c.hFim}\n${c.periodo === 'tarde' ? 'tarde' : c.periodo === 'manha' ? 'manhã' : 'manhã → tarde'}`,
            s: S.centro,
          },
          { v: c.concluido ? '' : Math.round(c.setupCalc), s: S.centro },
          { v: o.numeroOF ? (isFinite(+o.numeroOF) ? +o.numeroOF : o.numeroOF) : '—', s: S.of },
          { v: o.numero ? (isFinite(+o.numero) ? +o.numero : o.numero) : '', s: S.centro },
          { v: o.cliente || c.cliente || '', s: S.txt },
          { v: (o.produto || '') + (ch ? `  [chapa ${ch.L}×${ch.W}]` : ''), s: S.txt },
          { v: `${c.etapaNome || ''} (${posEtapa(inf, c.ordemEtapa)})`, s: S.centro },
          { v: c.qtd || 0, s: S.num },
          { v: kg != null ? Math.round(kg) : '', s: S.dec },
          { v: proxTxt, s: S.txt },
          {
            v: inf.caminhao
              ? `Sai ${G.diaCurto(inf.caminhao)} · ${(G.ROTAS[inf.rota] || o.localidadeEntrega || '').split(' /')[0]} · pronto até ${G.diaCurto(inf.prontoAte)}`
              : inf.rota === 'RETIRA'
                ? 'Cliente retira'
                : o.localidadeEntrega || '',
            s: S.txt,
          },
          { v: obs, s: A.some((a) => a.n === 2) || c.estouro ? S.alerta : S.txt },
          { v: '', s: S.preencher },
          { v: '', s: S.preencher },
          { v: '', s: S.preencher },
          { v: '', s: S.preencher },
        ],
      });
    }
    if (!tl.length)
      L.push({
        h: 24,
        cells: [
          { v: 'Sem OFs programadas para esta máquina neste dia.', s: S.txt },
          ...Array.from({ length: N - 1 }, () => ({ s: S.txt })),
        ],
      });
    const r1 = L.length;
    L.push({
      h: 22,
      cells: [
        ...Array.from({ length: 7 }, () => ({ s: S.totRot })),
        { v: 'Total', s: S.totRot },
        tl.length ? { f: `SUM(I${r0}:I${r1})`, s: S.totNum } : { v: 0, s: S.totNum },
        tl.length ? { f: `SUM(J${r0}:J${r1})`, s: S.totNum } : { v: 0, s: S.totNum },
        ...Array.from({ length: 3 }, () => ({ s: S.totRot })),
        tl.length ? { f: `SUM(N${r0}:N${r1})`, s: S.totNum } : { s: S.totRot },
        ...Array.from({ length: 3 }, () => ({ s: S.totRot })),
      ],
    });
    L.push({ h: 8, cells: [] });
    L.push({
      h: 30,
      cells: [
        {
          v: 'Anote em "Qtd feita / Início real / Fim real / Refugo" e devolva ao PCP no fim do turno. Linha laranja = atenção (caminhão, ordem das etapas, chapa ou limite da máquina). Horário previsto já inclui o setup (coluna Setup) e desconta almoço e pausas; setup reduzido quando o cliente se repete.',
          s: S.nota,
        },
        ...blank(N - 1),
      ],
    });
    L.push({
      h: 26,
      cells: [
        { v: 'Operador: _____________________________', s: S.rotulo },
        ...blank(5),
        { v: 'PCP: _____________________________', s: S.rotulo },
        ...blank(6),
        { v: 'Conferido em ___/___ às ___:___', s: S.rotulo },
        ...blank(3),
      ],
    });
    const notaRow = L.length - 1,
      assRow = L.length;
    return {
      nome: x.rot,
      linhas: L,
      cols: [4.5, 12, 6.5, 7, 7, 17, 30, 10, 9.5, 8, 14, 18, 22, 9, 8, 8, 7],
      merges: [
        'A1:Q1',
        'A2:E2',
        'F2:I2',
        'J2:Q2',
        'A3:M3',
        'N3:Q3',
        `A${notaRow}:Q${notaRow}`,
        `A${assRow}:F${assRow}`,
        `G${assRow}:M${assRow}`,
        `N${assRow}:Q${assRow}`,
        ...extraMerges,
        ...(tl.length ? [] : [`A${r0}:Q${r0}`]),
      ],
      titulosImpressao: '$5:$5',
      congelar: 5,
      rodape: `PCP Embalagens · ${x.rot} · ${U.fmtDate(iso)} · gerado em ${U.fmtDateTime(U.nowISO())}`,
    };
  }
  const nomeArq = (x, iso) =>
    `Programacao_${iso}_${x.rot
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')}.xlsx`;
  async function baixar(x) {
    if (!x) return;
    await carregar();
    U.download(X.workbook([fichaMaquina(x, st.dia)]), nomeArq(x, st.dia));
  }
  async function baixarTodas(unico) {
    await carregar();
    const lista = ctx.maqs.filter((x) => ctx.cards.some((c) => c.data === st.dia && c.maquinaId === x.id));
    if (!lista.length) return P.ui.toast('Nenhuma OF programada neste dia.', 'err');
    if (unico) {
      U.download(X.workbook(lista.map((x) => fichaMaquina(x, st.dia))), `Programacao_${st.dia}_todas-as-maquinas.xlsx`);
      return;
    }
    for (let i = 0; i < lista.length; i++) {
      U.download(X.workbook([fichaMaquina(lista[i], st.dia)]), nomeArq(lista[i], st.dia));
      await new Promise((r) => setTimeout(r, 450));
    }
    P.ui.toast(
      `${lista.length} arquivos gerados (um por máquina). Se o navegador perguntar, permita vários downloads.`
    );
  }

  (P.modules = P.modules || {}).programacao = render;
  P.programacaoTela = {
    fichaMaquina: (cod, iso) => fichaMaquina(ctx.byCod.get(cod), iso),
    carregar,
    get ctx() {
      return ctx;
    },
    st,
  };
})();
