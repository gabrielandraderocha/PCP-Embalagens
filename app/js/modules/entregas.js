/* Programação de entregas (comercial): itens prontos (concluídos na última etapa ou lançados à mão) recebem dia e período de entrega,
   ficam agrupados por dia com peso total e caminhão da rota, viram romaneio em Excel e são marcados como entregues. */
(function () {
  const P = window.PCP,
    U = P.util,
    esc = U.esc,
    COL = 'entregas';
  const st = { busca: '', rota: '', entregues: false, dias: 14 };
  const STATUS = { PRONTO: 'Pronto, sem data', PROGRAMADA: 'Programada', ENTREGUE: 'Entregue' };
  const PER = { '': 'dia todo', manha: 'manhã', tarde: 'tarde' };
  const G = () => P.programacao;
  const pode = () => !P.auth || P.auth.pode('entregas');
  const fmtKg = (v) => (v == null || !isFinite(v) ? '—' : U.fmtNum(Math.round(v)) + ' kg');
  const fmtT = (kg) =>
    (kg / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' t';
  let ctx = null;

  // Cria o item de entrega a partir de uma OF (usado também pela Programação diária ao concluir a última etapa).
  async function criarDeOF(o, dados, motivo) {
    const pw = P.pesoAuto ? P.pesoAuto.resolver(o) : { kg: null },
      q = Math.max(0, Math.round(dados.quantidade ?? o.qtdSolicitada ?? 0));
    const r = {
      pedidoId: o.id,
      numeroOF: o.numeroOF || '',
      numeroPedido: o.numero || '',
      cliente: o.cliente || '',
      produto: o.produto || '',
      localidade: o.localidadeEntrega || '',
      rota: G() ? G().rota(o) : '',
      quantidade: q,
      kg: pw.kg ? Math.round(pw.kg * q * 10) / 10 : null,
      dataPronto: dados.dataPronto || U.today(),
      dataEntrega: dados.dataEntrega || '',
      periodo: dados.periodo || '',
      status: dados.dataEntrega ? 'PROGRAMADA' : 'PRONTO',
      obs: dados.obs || '',
      origem: dados.origem || 'manual',
      programacaoId: dados.programacaoId || null,
    };
    return P.repo(COL).create(r, { motivo: motivo || `OF ${r.numeroOF} pronta para entrega` });
  }
  P.entregas = { criarDeOF, COL };

  async function carregar() {
    const [itens, pedidos, params] = await Promise.all([
      P.repo(COL).list(),
      P.repo('pedidos').list(),
      G() ? G().lerParametros() : null,
    ]);
    ctx = {
      itens: itens.filter((i) => i.ativo !== false),
      pedidos,
      ped: new Map(pedidos.map((o) => [o.id, o])),
      params,
    };
  }
  const caminhoes = (iso) => (ctx.params && G() ? G().caminhoesDoDia(iso, ctx.params) : []);
  const nomeRota = (k) => (G() ? G().ROTAS[k] || '' : '');
  function avisoDia(i) {
    if (!i.dataEntrega || i.status === 'ENTREGUE' || !G()) return '';
    if (i.rota === 'RETIRA') return '';
    if (!G().diaUtil(i.dataEntrega, ctx.params)) return 'dia sem expediente';
    const cam = caminhoes(i.dataEntrega);
    if (['CENTRO', 'CAPITAL', 'INTERIOR'].includes(i.rota) && !cam.includes(i.rota)) {
      const prox = G().proximoCaminhao(i.rota, G().addDays(i.dataEntrega, -1), ctx.params);
      return `sem caminhão de ${nomeRota(i.rota).split(' /')[0]} neste dia${prox ? ' (próximo: ' + G().diaCurto(prox) + ')' : ''}`;
    }
    return '';
  }
  const sugestao = (i) => {
    if (!G() || !ctx.params) return '';
    const hoje = U.today();
    const r = G().proximoCaminhao(i.rota, G().addDays(hoje, -1), ctx.params);
    return r || '';
  };
  const filtra = (i) =>
    (!st.rota || i.rota === st.rota) &&
    (!st.busca ||
      U.norm([i.numeroOF, i.numeroPedido, i.cliente, i.produto, i.localidade].join(' ')).includes(U.norm(st.busca)));

  async function render(root) {
    await carregar();
    const hoje = U.today(),
      ate = G() ? G().addDays(hoje, st.dias) : hoje,
      ed = pode();
    const itens = ctx.itens.filter(filtra);
    const prontos = itens.filter((i) => i.status === 'PRONTO');
    const prog = itens.filter((i) => i.status === 'PROGRAMADA');
    const atrasadas = prog.filter((i) => i.dataEntrega < hoje);
    const futuras = prog.filter((i) => i.dataEntrega >= hoje && i.dataEntrega <= ate);
    const depois = prog.filter((i) => i.dataEntrega > ate);
    const entregues = itens.filter(
      (i) => i.status === 'ENTREGUE' && (i.entregueEm || '') >= (G() ? G().addDays(hoje, -7) : hoje)
    );
    const soma = (l) => l.reduce((s, i) => s + (i.kg || 0), 0);
    const dias = [...new Set(futuras.map((i) => i.dataEntrega))].sort();
    const linha = (i, modo) => {
      const av = avisoDia(i),
        o = ctx.ped.get(i.pedidoId);
      return `<tr${av ? ' class="et-aviso"' : ''}><td><b>${esc(i.numeroOF || '—')}</b><br><small class="mut">ped. ${esc(i.numeroPedido || '')}</small></td><td><b>${esc(i.cliente)}</b><br><small>${esc(i.produto)}</small></td>
        <td>${esc(i.localidade || '—')}<br><small class="mut">${i.rota === 'RETIRA' ? 'cliente retira' : esc(nomeRota(i.rota))}</small></td><td class="num">${U.fmtNum(i.quantidade)}</td><td class="num">${fmtKg(i.kg)}</td>
        <td>${modo === 'pronto' ? `pronto ${U.fmtDate(i.dataPronto).slice(0, 5)}${o && o.prazoEntrega ? `<br><small class="mut">saída planilha ${U.fmtDate(o.prazoEntrega).slice(0, 5)}</small>` : ''}` : modo === 'entregue' ? `entregue ${U.fmtDate(i.entregueEm).slice(0, 5)}` : `${G() ? G().diaCurto(i.dataEntrega) : i.dataEntrega} · ${PER[i.periodo || '']}`}${av ? `<br><span class="pg-t aviso">${esc(av)}</span>` : ''}${i.obs ? `<br><span class="pg-t obs">${esc(i.obs)}</span>` : ''}</td>
        <td class="et-acoes">${
          !ed
            ? ''
            : modo === 'pronto'
              ? `<input type="date" data-dt="${i.id}" value="${sugestao(i)}" title="Dia da entrega"><select data-per="${i.id}"><option value="">dia todo</option><option value="manha">manhã</option><option value="tarde">tarde</option></select><button class="primary" data-prog="${i.id}">Programar</button><button data-edit="${i.id}">Editar</button>`
              : modo === 'entregue'
                ? `<button data-volta="${i.id}">Desfazer entrega</button>`
                : `<button class="primary" data-ok="${i.id}">✓ Entregue</button><button data-edit="${i.id}">Editar</button><button data-sem="${i.id}" title="Voltar para prontos sem data">Tirar a data</button>`
        }</td></tr>`;
    };
    const tabela = (l, modo) =>
      `<div class="tw"><table class="card-tbl"><thead><tr><th>OF</th><th>Cliente / produto</th><th>Cidade / rota</th><th class="num">Qtd</th><th class="num">Peso</th><th>${modo === 'pronto' ? 'Pronto' : modo === 'entregue' ? 'Entrega' : 'Entrega'}</th><th></th></tr></thead><tbody>${l.map((i) => linha(i, modo)).join('') || '<tr><td colspan="7" class="mut">Nada aqui.</td></tr>'}</tbody></table></div>`;
    const rotasOpt = G()
      ? Object.entries(G().ROTAS)
          .filter(([k]) => k)
          .map(([k, l]) => `<option value="${k}"${st.rota === k ? ' selected' : ''}>${esc(l)}</option>`)
          .join('')
      : '';
    root.innerHTML = `<h1>Programação de entregas</h1>
      <p class="sub">Itens prontos para entregar: entram aqui quando a última etapa é marcada como feita na Programação diária, ou à mão. Escolha o dia e o período da entrega, confira o peso por dia e baixe o romaneio. ${ed ? '' : '<b>Você só visualiza esta tela.</b>'}</p>
      <div class="bar">${ed ? '<button class="primary" id="etNovo">＋ Adicionar item pronto</button>' : ''}<input id="etBusca" type="search" placeholder="Buscar OF, cliente, produto, cidade" value="${esc(st.busca)}"><select id="etRota"><option value="">Todas as rotas</option>${rotasOpt}</select>
        <select id="etDias"><option value="7"${st.dias === 7 ? ' selected' : ''}>próximos 7 dias</option><option value="14"${st.dias === 14 ? ' selected' : ''}>próximos 14 dias</option><option value="30"${st.dias === 30 ? ' selected' : ''}>próximos 30 dias</option></select>
        <label class="chk"><input type="checkbox" id="etEnt"${st.entregues ? ' checked' : ''}> mostrar entregues (7 dias)</label></div>
      <div class="kpis"><div class="kpi"><small>Prontos sem data</small><b>${prontos.length}</b><small>${fmtT(soma(prontos))}</small></div><div class="kpi${atrasadas.length ? ' pg-kbad' : ''}"><small>Entregas atrasadas</small><b>${atrasadas.length}</b><small>${fmtT(soma(atrasadas))}</small></div><div class="kpi"><small>Programadas (${st.dias} dias)</small><b>${futuras.length}</b><small>${fmtT(soma(futuras))}</small></div><div class="kpi"><small>Entregues hoje</small><b>${itens.filter((i) => i.status === 'ENTREGUE' && i.entregueEm === hoje).length}</b></div></div>
      <section class="card"><h2>📦 Prontos aguardando data de entrega <span class="mut">(${prontos.length} · ${fmtT(soma(prontos))})</span></h2>${prontos.length ? '<p class="mut">A data sugerida é o próximo caminhão da rota do cliente.</p>' : ''}${tabela(
        prontos.sort(
          (a, b) => String(a.rota).localeCompare(String(b.rota)) || String(a.cliente).localeCompare(String(b.cliente))
        ),
        'pronto'
      )}</section>
      ${
        atrasadas.length
          ? `<section class="card et-atraso"><h2>⚠ Atrasadas (data já passou e não foram marcadas como entregues)</h2>${tabela(
              atrasadas.sort((a, b) => a.dataEntrega.localeCompare(b.dataEntrega)),
              'prog'
            )}</section>`
          : ''
      }
      ${
        dias
          .map((d) => {
            const l = futuras.filter((i) => i.dataEntrega === d),
              cam = caminhoes(d);
            return `<section class="card"><div class="et-dia"><h2>${esc(G() ? G().diaLongo(d) : d)} <span class="mut">· ${l.length} entrega${l.length > 1 ? 's' : ''} · ${fmtT(soma(l))}</span></h2><span>${cam.length ? '🚚 caminhão: ' + cam.map((k) => esc(nomeRota(k))).join(', ') : '<span class="mut">sem caminhão de rota neste dia</span>'}</span><button class="ghost" data-rom="${d}">⬇ Romaneio (Excel)</button></div>${tabela(
              l.sort(
                (a, b) =>
                  (a.periodo || 'm').localeCompare(b.periodo || 'm') ||
                  String(a.rota).localeCompare(String(b.rota)) ||
                  String(a.cliente).localeCompare(String(b.cliente))
              ),
              'prog'
            )}</section>`;
          })
          .join('') || '<section class="card"><p class="mut">Nenhuma entrega programada no período.</p></section>'
      }
      ${
        depois.length
          ? `<section class="card"><h2>Mais adiante <span class="mut">(${depois.length} · ${fmtT(soma(depois))})</span></h2>${tabela(
              depois.sort((a, b) => a.dataEntrega.localeCompare(b.dataEntrega)),
              'prog'
            )}</section>`
          : ''
      }
      ${
        st.entregues
          ? `<section class="card"><h2>✓ Entregues nos últimos 7 dias</h2>${tabela(
              entregues.sort((a, b) => String(b.entregueEm).localeCompare(String(a.entregueEm))),
              'entregue'
            )}</section>`
          : ''
      }`;
    ligar(root);
  }

  function ligar(root) {
    const $ = (s) => root.querySelector(s),
      all = (s) => root.querySelectorAll(s),
      re = () => render(root);
    let t;
    $('#etBusca').oninput = (e) => {
      clearTimeout(t);
      t = setTimeout(() => {
        st.busca = e.target.value;
        re().then(() => {
          const i = root.querySelector('#etBusca');
          i.focus();
          i.setSelectionRange(i.value.length, i.value.length);
        });
      }, 250);
    };
    $('#etRota').onchange = (e) => {
      st.rota = e.target.value;
      re();
    };
    $('#etDias').onchange = (e) => {
      st.dias = +e.target.value;
      re();
    };
    $('#etEnt').onchange = (e) => {
      st.entregues = e.target.checked;
      re();
    };
    if ($('#etNovo')) $('#etNovo').onclick = () => novo(root);
    const item = (id) => ctx.itens.find((i) => i.id === id);
    all('[data-prog]').forEach(
      (b) =>
        (b.onclick = async () => {
          const id = b.dataset.prog,
            dt = root.querySelector(`[data-dt="${id}"]`).value,
            per = root.querySelector(`[data-per="${id}"]`).value,
            i = item(id);
          if (!dt) return P.ui.toast('Escolha o dia da entrega.', 'err');
          await P.repo(COL).update(
            id,
            { dataEntrega: dt, periodo: per, status: 'PROGRAMADA' },
            { motivo: `OF ${i.numeroOF}: entrega programada para ${U.fmtDate(dt)} (${PER[per]})` }
          );
          P.ui.toast(`Entrega da OF ${i.numeroOF} programada.`);
          re();
        })
    );
    all('[data-sem]').forEach(
      (b) =>
        (b.onclick = async () => {
          const i = item(b.dataset.sem);
          await P.repo(COL).update(
            i.id,
            { dataEntrega: '', periodo: '', status: 'PRONTO' },
            { motivo: `OF ${i.numeroOF}: data de entrega retirada` }
          );
          re();
        })
    );
    all('[data-edit]').forEach((b) => (b.onclick = () => editar(root, item(b.dataset.edit))));
    all('[data-ok]').forEach((b) => (b.onclick = () => entregar(root, item(b.dataset.ok))));
    all('[data-volta]').forEach(
      (b) =>
        (b.onclick = async () => {
          const i = item(b.dataset.volta);
          await P.repo(COL).update(
            i.id,
            { status: i.dataEntrega ? 'PROGRAMADA' : 'PRONTO', entregueEm: null },
            { motivo: `OF ${i.numeroOF}: entrega desfeita` }
          );
          re();
        })
    );
    all('[data-rom]').forEach((b) => (b.onclick = () => romaneio(b.dataset.rom)));
  }

  function editar(root, i) {
    if (!i) return;
    const d = P.ui
      .open(`<form method="dialog" class="dlg"><h2>Entrega · OF ${esc(i.numeroOF)} · ${esc(i.cliente)}</h2><p class="mut">${esc(i.produto)}</p>
      <label>Quantidade<input type="number" name="q" min="1" step="1" value="${i.quantidade}"></label>
      <label>Dia da entrega (vazio = pronto sem data)<input type="date" name="d" value="${i.dataEntrega || ''}"></label>
      <label>Período<select name="p">${Object.entries(PER)
        .map(([k, l]) => `<option value="${k}"${(i.periodo || '') === k ? ' selected' : ''}>${l}</option>`)
        .join('')}</select></label>
      <label>Observação (ex.: cliente pediu antes das 10h, entregar na loja 2)<input name="o" value="${esc(i.obs || '')}"></label>
      <div class="actions"><button value="rm" class="danger" formnovalidate>Remover da lista</button><span class="grow"></span><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Salvar</button></div></form>`);
    d.onclose = async () => {
      const f = d.querySelector('form');
      if (d.returnValue === 'rm') {
        if (
          !(await P.ui.confirm(
            'Remover item',
            `Tirar a OF ${esc(i.numeroOF)} da programação de entregas? (fica no histórico)`
          ))
        )
          return;
        await P.repo(COL).update(
          i.id,
          { ativo: false },
          { motivo: `OF ${i.numeroOF} retirada da programação de entregas`, acao: 'desconsiderado' }
        );
        return render(root);
      }
      if (d.returnValue !== 'ok') return;
      const q = Math.max(1, Math.round(+f.q.value || i.quantidade)),
        o = ctx.ped.get(i.pedidoId),
        pw = o && P.pesoAuto ? P.pesoAuto.resolver(o).kg : i.kg && i.quantidade ? i.kg / i.quantidade : null;
      await P.repo(COL).update(
        i.id,
        {
          quantidade: q,
          kg: pw ? Math.round(pw * q * 10) / 10 : i.kg,
          dataEntrega: f.d.value,
          periodo: f.p.value,
          obs: f.o.value.trim(),
          status: i.status === 'ENTREGUE' ? 'ENTREGUE' : f.d.value ? 'PROGRAMADA' : 'PRONTO',
        },
        { motivo: `OF ${i.numeroOF}: entrega editada` }
      );
      render(root);
    };
  }
  function entregar(root, i) {
    const o = ctx.ped.get(i.pedidoId),
      podePed = !P.auth || P.auth.podeGravar('pedidos'),
      hoje = U.today();
    const d = P.ui
      .open(`<form method="dialog" class="dlg"><h2>✓ Entregue · OF ${esc(i.numeroOF)}</h2><p class="mut">${esc(i.cliente)} · ${U.fmtNum(i.quantidade)} cx · ${fmtKg(i.kg)}</p>
      <label>Data da entrega<input type="date" name="d" value="${i.dataEntrega && i.dataEntrega <= hoje ? i.dataEntrega : hoje}" max="${hoje}"></label>
      ${o && podePed && o.status !== 'Concluído' ? '<label class="chk"><input type="checkbox" name="c" checked> Concluir a OF no sistema (sai de Pedidos em aberto)</label>' : ''}
      <div class="actions"><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Confirmar</button></div></form>`);
    d.onclose = async () => {
      if (d.returnValue !== 'ok') return;
      const f = d.querySelector('form'),
        dt = f.d.value || hoje;
      await P.repo(COL).update(
        i.id,
        { status: 'ENTREGUE', entregueEm: dt },
        { motivo: `OF ${i.numeroOF} entregue em ${U.fmtDate(dt)}` }
      );
      if (f.c && f.c.checked)
        await P.repo('pedidos').update(
          o.id,
          { status: 'Concluído', qtdProduzida: Math.max(o.qtdProduzida || 0, o.qtdSolicitada || 0), dataConclusao: dt },
          { motivo: 'Entregue (Programação de entregas)', acao: 'concluído' }
        );
      P.ui.toast('Entrega confirmada.');
      render(root);
    };
  }
  function novo(root) {
    const lista = ctx.pedidos.filter((o) => o.ativo !== false && o.status !== 'Cancelado');
    const d = P.ui
      .open(`<form method="dialog" class="dlg"><h2>＋ Adicionar item pronto</h2><p class="mut">Para itens que já estão prontos (inclusive os feitos antes do sistema). Busque pela OF, pelo pedido ou pelo cliente.</p>
      <label>Buscar<input name="b" placeholder="ex.: 3231 ou SIGMA" autocomplete="off"></label><div id="etRes" class="et-res"></div>
      <input type="hidden" name="id"><label>Quantidade pronta<input type="number" name="q" min="1" step="1"></label>
      <label>Dia da entrega (pode deixar vazio e decidir depois)<input type="date" name="d"></label>
      <label>Período<select name="p">${Object.entries(PER)
        .map(([k, l]) => `<option value="${k}">${l}</option>`)
        .join('')}</select></label><label>Observação<input name="o"></label>
      <div id="etErr"></div><div class="actions"><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Adicionar</button></div></form>`);
    const f = d.querySelector('form'),
      res = d.querySelector('#etRes');
    const mostrar = () => {
      const q = U.norm(f.b.value);
      if (q.length < 2) {
        res.innerHTML = '';
        return;
      }
      const r = lista
        .filter((o) => U.norm([o.numeroOF, o.numero, o.cliente, o.produto].join(' ')).includes(q))
        .slice(0, 12);
      res.innerHTML =
        r
          .map(
            (o) =>
              `<button type="button" data-pick="${o.id}" class="${f.id.value === o.id ? 'on' : ''}"><b>OF ${esc(o.numeroOF || '—')}</b> · ${esc(o.cliente)} · ${U.fmtNum(o.qtdSolicitada)} cx${ctx.itens.some((i) => i.pedidoId === o.id && i.status !== 'ENTREGUE') ? ' <span class="pg-t aviso">já está na lista de entregas</span>' : ''}<br><small>${esc(o.produto)}</small></button>`
          )
          .join('') || '<small class="mut">Nenhuma OF encontrada.</small>';
      res.querySelectorAll('[data-pick]').forEach(
        (b) =>
          (b.onclick = () => {
            const o = ctx.ped.get(b.dataset.pick);
            f.id.value = o.id;
            f.q.value = Math.max(0, o.qtdSolicitada || 0);
            if (!f.d.value) {
              const s = sugestao({ rota: G() ? G().rota(o) : '' });
              if (s) f.d.value = s;
            }
            mostrar();
          })
      );
    };
    f.b.oninput = mostrar;
    f.onsubmit = async (e) => {
      if (e.submitter && e.submitter.value !== 'ok') return;
      e.preventDefault();
      const o = ctx.ped.get(f.id.value);
      if (!o) {
        d.querySelector('#etErr').innerHTML = '<div class="errbox">Escolha uma OF na lista.</div>';
        return;
      }
      await criarDeOF(
        o,
        {
          quantidade: +f.q.value || o.qtdSolicitada,
          dataEntrega: f.d.value,
          periodo: f.p.value,
          obs: f.o.value.trim(),
          origem: 'manual',
        },
        `OF ${o.numeroOF || o.numero} adicionada à programação de entregas (manual)`
      );
      P.ui.close();
      P.ui.toast('Item adicionado.');
      render(root);
    };
  }
  function romaneio(dia) {
    const X = P.fichaXlsx,
      S = X.S,
      l = ctx.itens
        .filter((i) => i.status === 'PROGRAMADA' && i.dataEntrega === dia)
        .sort(
          (a, b) =>
            (a.periodo || 'm').localeCompare(b.periodo || 'm') ||
            String(a.rota).localeCompare(String(b.rota)) ||
            String(a.cliente).localeCompare(String(b.cliente))
        );
    const H = [
        'OF',
        'Pedido',
        'Cliente',
        'Produto',
        'Cidade',
        'Período',
        'Quantidade',
        'Peso (kg)',
        'Observação',
        'Conferido',
      ],
      N = H.length,
      b = (n) => Array.from({ length: n }, () => ({ s: S.base }));
    const L = [
      {
        h: 28,
        cells: [
          { v: 'EMBALAGENS MODELO — ROMANEIO DE ENTREGA', s: S.titulo },
          ...Array.from({ length: N - 1 }, () => ({ s: S.titulo })),
        ],
      },
      {
        h: 22,
        cells: [
          { v: G() ? G().diaLongo(dia) : dia, s: S.subtitulo },
          ...b(4),
          { v: `Caminhão: ${caminhoes(dia).map(nomeRota).join(', ') || '—'}`, s: S.subtitulo },
          ...b(4),
        ],
      },
      { h: 6, cells: [] },
      { h: 26, cells: H.map((v) => ({ v, s: S.cab })) },
    ];
    const r0 = L.length + 1;
    for (const i of l)
      L.push({
        h: 34,
        cells: [
          { v: isFinite(+i.numeroOF) && i.numeroOF ? +i.numeroOF : i.numeroOF, s: S.of },
          { v: i.numeroPedido, s: S.centro },
          { v: i.cliente, s: S.txt },
          { v: i.produto, s: S.txt },
          { v: i.localidade, s: S.txt },
          { v: PER[i.periodo || ''], s: S.centro },
          { v: i.quantidade, s: S.num },
          { v: i.kg != null ? Math.round(i.kg) : '', s: S.dec },
          { v: i.obs || '', s: S.txt },
          { v: '', s: S.preencher },
        ],
      });
    const r1 = L.length;
    L.push({
      h: 22,
      cells: [
        ...Array.from({ length: 5 }, () => ({ s: S.totRot })),
        { v: 'Total', s: S.totRot },
        l.length ? { f: `SUM(G${r0}:G${r1})`, s: S.totNum } : { v: 0, s: S.totNum },
        l.length ? { f: `SUM(H${r0}:H${r1})`, s: S.totNum } : { v: 0, s: S.totNum },
        { s: S.totRot },
        { s: S.totRot },
      ],
    });
    L.push(
      { h: 8, cells: [] },
      {
        h: 26,
        cells: [
          { v: 'Motorista: ______________________', s: S.rotulo },
          ...b(3),
          { v: 'Conferido por: ______________________', s: S.rotulo },
          ...b(5),
        ],
      }
    );
    const ass = L.length;
    U.download(
      X.workbook([
        {
          nome: 'Romaneio',
          linhas: L,
          cols: [8, 8, 24, 38, 18, 10, 11, 10, 26, 10],
          merges: ['A1:J1', 'A2:E2', 'F2:J2', `A${ass}:D${ass}`, `E${ass}:J${ass}`],
          titulosImpressao: '$4:$4',
          rodape: `PCP Embalagens · romaneio ${U.fmtDate(dia)}`,
        },
      ]),
      `Romaneio_${dia}.xlsx`
    );
  }
  (P.modules = P.modules || {}).entregas = render;
})();
