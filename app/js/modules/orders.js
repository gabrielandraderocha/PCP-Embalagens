(function () {
  const P = window.PCP,
    { esc, fmtDate, fmtNum } = P.util,
    U = P.ui,
    repo = P.repo('pedidos'),
    mrepo = P.repo('maquinas');
  const F = { q: '', status: 'ABERTOS', prio: '', ord: '' },
    SEL = new Set();
  // Cancelados permanecem visíveis, sempre depois dos demais.
  // Dentro de cada grupo: prazo crescente, prioridade e identificador estável.
  function compararPedidos(a, b) {
    const ca = a.status === 'Cancelado' ? 1 : 0;
    const cb = b.status === 'Cancelado' ? 1 : 0;
    if (ca !== cb) return ca - cb;
    return (
      (a.prazoEntrega || '9999-12-31').localeCompare(b.prazoEntrega || '9999-12-31') ||
      (a.prioridade || 'P9').localeCompare(b.prioridade || 'P9') ||
      String(a.numeroOF || a.numero || '').localeCompare(String(b.numeroOF || b.numero || ''), 'pt-BR', {
        numeric: true,
      }) ||
      String(a.id).localeCompare(String(b.id))
    );
  }
  P.compararPedidos = compararPedidos;

  async function render(root) {
    const [orders, machines, fin] = await Promise.all([
        repo.list(),
        mrepo.list(),
        P.pesoAuto ? P.pesoAuto.finalizadoPorOF() : new Map(),
      ]),
      mById = new Map(machines.map((m) => [m.id, m]));
    const open = orders.filter((o) => !['Concluído', 'Cancelado'].includes(o.status));
    root.innerHTML = `<h1>Pedidos</h1><p class="sub">Status é manual. “Prazo vencido” é um alerta calculado, exibido à parte.</p>
      <div class="kpis"><div class="kpi"><b>${open.length}</b>em aberto</div><div class="kpi"><b>${orders.filter((o) => P.rules.alertaPrazo(o)).length}</b>prazo vencido</div><div class="kpi"><b>${open.filter((o) => o.prioridade === 'P1' || o.urgente).length}</b>emergência / urgentes</div></div>
      <div class="bar"><button class="primary" data-act="new">Novo pedido</button><input id="q" type="search" placeholder="Buscar OF, pedido, cliente, produto, localidade" value="${esc(F.q)}">
      <select id="fs"><option value="ABERTOS"${F.status === 'ABERTOS' ? ' selected' : ''}>Em aberto (sem concluídos e cancelados)</option><option value=""${F.status === '' ? ' selected' : ''}>Todos os status</option>${P.schema.STATUS_PEDIDO.map((s) => `<option${F.status === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>
      <select id="ford" title="Ordem da lista"><option value=""${F.ord === '' ? ' selected' : ''}>Ordem: prazo e status</option><option value="of-asc"${F.ord === 'of-asc' ? ' selected' : ''}>OF menor → maior</option><option value="of-desc"${F.ord === 'of-desc' ? ' selected' : ''}>OF maior → menor</option></select>
      <select id="fp"><option value="">Todas as prioridades</option>${Object.entries(P.schema.PRIORIDADES)
        .map(([k, l]) => `<option value="${k}"${F.prio === k ? ' selected' : ''}>${esc(l)}</option>`)
        .join(
          ''
        )}</select><button id="bulk" class="primary" disabled title="Marque as OFs na primeira coluna">✓ Concluir selecionados</button><span class="grow"></span><span id="cnt" class="mut"></span></div>
      <div class="tw"><table class="card-tbl"><thead><tr><th><input type="checkbox" id="selAll" title="Marcar todos da lista"></th><th>OF / Pedido</th><th>Cliente / produto</th><th class="num">Peso (kg)</th><th class="num">Produzido / solicitado</th><th>Prazo</th><th>Prior.</th><th>Status</th><th>Impressão</th><th>Etapas</th><th></th></tr></thead><tbody id="ob"></tbody></table></div>`;
    const draw = () => {
      const q = P.util.norm(F.q);
      const list = orders
        .filter(
          (o) =>
            (!F.status ||
              (F.status === 'ABERTOS' ? !['Concluído', 'Cancelado'].includes(o.status) : o.status === F.status)) &&
            (!F.prio || o.prioridade === F.prio) &&
            (!q ||
              P.util
                .norm([o.numeroOF, o.numero, o.cliente, o.produto, o.localidadeEntrega, o.grupoImpressao].join(' '))
                .includes(q))
        )
        .sort(
          F.ord
            ? (a, b) => {
                const na = parseInt(String(a.numeroOF || '').replace(/\D/g, ''), 10),
                  nb = parseInt(String(b.numeroOF || '').replace(/\D/g, ''), 10),
                  va = isFinite(na),
                  vb = isFinite(nb);
                if (va !== vb) return va ? -1 : 1;
                if (!va) return String(a.numero).localeCompare(String(b.numero), undefined, { numeric: true });
                return F.ord === 'of-asc' ? na - nb : nb - na;
              }
            : compararPedidos
        );
      root.querySelector('#cnt').textContent = `${list.length} de ${orders.length} · cancelados no final`;
      let separadorInserido = false;
      root.querySelector('#ob').innerHTML =
        list
          .map((o) => {
            const primeiroCancelado = o.status === 'Cancelado' && !separadorInserido;
            if (primeiroCancelado) separadorInserido = true;
            const separador = primeiroCancelado
              ? `<tr class="sep-cancelados"><td colspan="11">Pedidos cancelados (${list.filter((p) => p.status === 'Cancelado').length}) — organizados por prazo de entrega</td></tr>`
              : '';
            const al = P.rules.alertaPrazo(o);
            return `${separador}<tr class="${o.status === 'Cancelado' ? 'linha-cancelada' : ''}${o.status === 'Concluído' ? ' linha-concluida' : ''}"><td data-l="Selecionar">${['Concluído', 'Cancelado'].includes(o.status) ? '' : `<input type="checkbox" data-sel="${o.id}"${SEL.has(o.id) ? ' checked' : ''}>`}</td><td data-l="OF / Pedido"><b>${o.numeroOF ? 'OF ' + esc(o.numeroOF) : 'OF pendente'}</b><br><span class="mut">Pedido ${esc(o.numero)}</span>${o.urgente ? ' <span class="alerta">urgente</span>' : ''}</td><td data-l="Cliente">${esc(o.cliente)}<br><span class="mut">${esc(o.produto)}</span>${o.localidadeEntrega ? `<br><span class="mut">${esc(o.localidadeEntrega)}</span>` : ''}</td>
        <td class="num" data-l="Peso">${(() => {
          const w = P.pesoAuto ? P.pesoAuto.feitoFalta(o, fin) : { kg: P.metasPeso?.unitWeight(o) };
          if (!(w.kg > 0)) return '<span class="alerta">Sem peso</span>';
          const k = (v) => fmtNum(Math.round(v)) + ' kg';
          return `<b>${Number(w.kg).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} kg</b> <span class="mut">/cx</span>${w.automatico ? `<br><span class="mut" title="${esc(w.fonte || '')}">automático</span>` : ''}${w.total != null ? `<br>pedido ${k(w.total)}<br><span class="mut">feito ${k(w.feito)} · falta ${k(w.falta)}</span>` : ''}`;
        })()}</td><td class="num" data-l="Quantidade">${(() => {
          const fz = fin.get(String(o.numeroOF || '').replace(/\D/g, '')) || 0,
            pr = Math.max(o.qtdProduzida || 0, fz);
          return `${fmtNum(pr)} / ${fmtNum(o.qtdSolicitada)}<br><span class="mut">falta ${fmtNum(Math.max(0, (o.qtdSolicitada || 0) - pr))}${fz > (o.qtdProduzida || 0) ? ' · finalizado no MDMBox' : ''}`;
        })()}${o.qtdChapasTotal != null ? ` · ${fmtNum(o.qtdChapasTotal)} chapas` : ''}</span></td><td data-l="Prazo">${fmtDate(o.prazoEntrega)}${o.prazoOriginal && o.prazoOriginal !== o.prazoEntrega ? `<br><span class="mut">original ${fmtDate(o.prazoOriginal)}</span>` : ''}${al ? `<span class="alerta">${al}</span>` : ''}</td>
        <td data-l="Prioridade">${U.prioBadge(o.prioridade)}</td><td data-l="Status">${U.statusBadge(o.status)}${o.situacaoMaterial === 'AGUARDANDO_CHAPA' ? `<br><span class="alerta">Aguardando chapa</span>` : ''}${o.situacaoPagamento === 'AGUARDANDO_PAGAMENTO' ? `<br><span class="alerta">Aguardando pagamento</span>` : ''}${o.situacaoEntrega === 'AGUARDANDO_RETIRADA' ? `<br><span class="mut">Aguardando retirada</span>` : ''}</td><td data-l="Impressão">${U.grupoChip(o.grupoImpressao)}${o.corImpressao ? `<br><span class="mut">${esc(o.corImpressao)}${o.qtdCores ? ' · ' + o.qtdCores + ' cor(es)' : ''}</span>` : ''}</td>
        <td data-l="Etapas">${(o.etapas || []).map((e) => esc(e.nome) + (mById.get(e.maquinaId) ? ` <span class="mut">(${esc(mById.get(e.maquinaId).codigo)})</span>` : '')).join('<br>') || '<span class="mut">—</span>'}</td>
        <td data-l="Ações"><button data-act="weight" data-id="${o.id}" title="Informar o peso desta OF">Peso</button> <button data-act="edit" data-id="${o.id}">Editar</button>${['Concluído', 'Cancelado'].includes(o.status) ? '' : ` <button class="primary" data-act="concluir" data-id="${o.id}" title="Marcar como concluído (sai da lista e da programação, sem cancelar)">✓ Concluir</button>`}${o.status === 'Concluído' ? ` <button data-act="reabrir" data-id="${o.id}">Reabrir</button>` : ''}${o.status !== 'Cancelado' && o.status !== 'Concluído' ? ` <button class="danger" data-act="cancel" data-id="${o.id}">Cancelar</button>` : ''}</td></tr>`;
          })
          .join('') ||
        '<tr><td colspan="11" class="mut">Nenhum pedido encontrado. Use “Novo pedido” ou importe uma planilha.</td></tr>';
    };
    draw();
    const syncBulk = () => {
      const b = root.querySelector('#bulk');
      b.disabled = !SEL.size;
      b.textContent = `✓ Concluir selecionados${SEL.size ? ' (' + SEL.size + ')' : ''}`;
    };
    syncBulk();
    root.querySelector('#ob').onchange = (e) => {
      const c = e.target.closest('[data-sel]');
      if (!c) return;
      if (c.checked) SEL.add(c.dataset.sel);
      else SEL.delete(c.dataset.sel);
      syncBulk();
    };
    root.querySelector('#selAll').onchange = (e) => {
      root.querySelectorAll('[data-sel]').forEach((c) => {
        c.checked = e.target.checked;
        if (c.checked) SEL.add(c.dataset.sel);
        else SEL.delete(c.dataset.sel);
      });
      syncBulk();
    };
    root.querySelector('#bulk').onclick = () => concluirVarios(orders.filter((o) => SEL.has(o.id)));
    root.querySelector('#q').oninput = (e) => {
      F.q = e.target.value;
      draw();
    };
    root.querySelector('#fs').onchange = (e) => {
      F.status = e.target.value;
      draw();
    };
    root.querySelector('#fp').onchange = (e) => {
      F.prio = e.target.value;
      draw();
    };
    root.querySelector('#ford').onchange = (e) => {
      F.ord = e.target.value;
      draw();
    };
    root.onclick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const o = orders.find((x) => x.id === b.dataset.id);
      if (b.dataset.act === 'new') return form(null, orders, machines);
      if (b.dataset.act === 'weight') return quickWeight(o);
      if (b.dataset.act === 'edit') return form(o, orders, machines);
      if (b.dataset.act === 'concluir') return concluirVarios([o]);
      if (b.dataset.act === 'reabrir') {
        const motivo = await U.prompt(
          `Reabrir OF ${o.numeroOF || o.numero}`,
          'Motivo para reabrir (obrigatório). A OF volta para a fila da programação.'
        );
        if (!motivo) return;
        await repo.update(
          o.id,
          { status: 'Aguardando programação', dataConclusao: null },
          { motivo, acao: 'reaberto' }
        );
        U.toast('OF reaberta.');
        P.app.refresh();
        return;
      }
      if (b.dataset.act === 'cancel') {
        const motivo = await U.prompt(
          `Cancelar pedido ${o.numero}`,
          'Motivo do cancelamento (obrigatório). O pedido não é apagado; fica no histórico.'
        );
        if (!motivo) return;
        await repo.update(o.id, { status: 'Cancelado' }, { motivo, acao: 'cancelado' });
        U.toast('Pedido cancelado.');
        P.app.refresh();
      }
    };
  }
  // Conclui uma ou várias OFs sem cancelar: status Concluído, quantidade feita e data de conclusão. Fica no histórico.
  function concluirVarios(lista) {
    lista = lista.filter((o) => o && !['Concluído', 'Cancelado'].includes(o.status));
    if (!lista.length) return;
    const um = lista.length === 1 ? lista[0] : null,
      hoje = P.util.today();
    const d = P.ui
      .open(`<form method="dialog" class="dlg"><h2>✓ Concluir ${um ? 'OF ' + esc(um.numeroOF || um.numero) : lista.length + ' OFs'}</h2>
      <p class="mut">${
        um
          ? `${esc(um.cliente)} · ${esc(um.produto)}`
          : lista
              .slice(0, 12)
              .map((o) => `OF ${esc(o.numeroOF || o.numero)} · ${esc(o.cliente)}`)
              .join('<br>') + (lista.length > 12 ? `<br>…e mais ${lista.length - 12}` : '')
      }</p>
      <p class="mut">A OF sai da lista de pedidos em aberto, da fila e do painel de prazos da Programação. <b>Não é cancelada</b>: dá para ver em “Todos os status” e reabrir.</p>
      ${um ? `<label>Quantidade feita<input type="number" name="q" min="0" step="1" value="${Math.max(um.qtdProduzida || 0, um.qtdSolicitada || 0)}"></label>` : `<label class="chk"><input type="checkbox" name="tot" checked> Considerar a quantidade total do pedido como feita</label>`}
      <label>Data de conclusão<input type="date" name="d" value="${hoje}" max="${hoje}"></label>
      <label>Observação (opcional)<input name="m" placeholder="ex.: concluído antes da implantação do sistema"></label>
      <div class="actions"><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Concluir</button></div></form>`);
    d.onclose = async () => {
      if (d.returnValue !== 'ok') return;
      const f = d.querySelector('form'),
        motivo = f.m.value.trim() || 'Concluído pelo PCP na tela Pedidos';
      const repo = P.repo('pedidos');
      for (const o of lista) {
        const q = um
          ? Math.max(0, Math.round(+f.q.value || 0))
          : f.tot.checked
            ? Math.max(o.qtdProduzida || 0, o.qtdSolicitada || 0)
            : o.qtdProduzida || 0;
        await repo.update(
          o.id,
          { status: 'Concluído', qtdProduzida: q, dataConclusao: f.d.value || hoje },
          { motivo, acao: 'concluído' }
        );
        SEL.delete(o.id);
      }
      U.toast(`${lista.length} OF(s) concluída(s).`);
      P.app.refresh();
    };
  }
  function quickWeight(o) {
    if (!o) return;
    const qty = Number(o.qtdSolicitada) || 0;
    const currentTotal = Number(o.pesoPedidoKg) > 0 ? Number(o.pesoPedidoKg) : '';
    const currentUnit = Number(o.pesoUnitarioKg) > 0 ? Number(o.pesoUnitarioKg) : '';
    const d =
      U.open(`<form class="dlg" id="of-quick-weight" novalidate><h2>Peso da OF ${esc(o.numeroOF || 'não informada')}</h2>
      <p class="sub"><b>${esc(o.cliente || '')}</b> — ${esc(o.produto || '')}<br>Quantidade do pedido: <b>${fmtNum(qty)} caixas</b></p>
      <p class="sub">Preencha o peso total do pedido <b>ou</b> o peso por caixa. O sistema calculará o outro valor automaticamente. Os dados são salvos na própria OF.</p>
      <div class="bar"><label>Peso total do pedido (kg)<input type="text" name="total" inputmode="decimal" placeholder="Ex.: 1250,00" value="${esc(currentTotal)}"></label>
      <label>Peso por caixa (kg)<input type="text" name="unit" inputmode="decimal" placeholder="Ex.: 0,250" value="${esc(currentUnit)}"></label></div>
      <div class="av-notice" id="of-peso-previa">Informe um peso válido.</div><div id="of-peso-erro"></div>
      <div class="actions"><button type="button" class="ghost" data-x>Cancelar</button><button type="submit" class="primary">Salvar peso na OF</button></div></form>`);
    const f = d.querySelector('form'),
      a = f.elements.total,
      b = f.elements.unit,
      preview = f.querySelector('#of-peso-previa');
    const number = (v) => {
      const raw = String(v ?? '')
        .trim()
        .replace(/\s/g, '');
      if (!raw) return null;
      const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
      const n = Number(normalized);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    let edit = 'unit';
    const sync = () => {
      let total = number(a.value),
        unit = number(b.value);
      if (edit === 'total' && total && qty > 0) {
        unit = total / qty;
        b.value = unit.toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 8 });
      }
      if (edit === 'unit' && unit && qty > 0) {
        total = unit * qty;
        a.value = total.toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 5 });
      }
      preview.textContent =
        total && unit && qty > 0
          ? `Pedido: ${fmtNum(qty)} caixas × ${unit.toLocaleString('pt-BR', { maximumFractionDigits: 6 })} kg = ${total.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} kg (${(total / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} t)`
          : 'Informe o peso total ou unitário; a quantidade do pedido deve ser maior que zero.';
    };
    a.addEventListener('input', () => {
      edit = 'total';
      sync();
    });
    b.addEventListener('input', () => {
      edit = 'unit';
      sync();
    });
    sync();
    d.querySelector('[data-x]').onclick = U.close;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const unit = number(b.value),
        total = number(a.value),
        err = f.querySelector('#of-peso-erro');
      if (!(qty > 0 && unit > 0 && total > 0)) {
        err.innerHTML = U.errBox(['Informe um peso válido e confira a quantidade solicitada da OF.']);
        return;
      }
      try {
        await repo.update(
          o.id,
          { pesoUnitarioKg: unit, pesoPedidoKg: total, pesoAutomatico: false, pesoFonte: 'Informado na OF' },
          { motivo: 'Peso informado diretamente no cadastro da OF', acao: 'peso da OF atualizado' }
        );
        U.close();
        U.toast('Peso salvo na OF. Dashboard de toneladas atualizado.');
        P.app.refresh();
      } catch (ex) {
        err.innerHTML = U.errBox([ex.message]);
      }
    };
  }
  const OPS = P.schema.OPERACOES,
    LOTE_OPS = [
      ['CORTE', 'Corte'],
      ['VINCO', 'Vinco'],
      ['CORTE_VINCO', 'Corte e vinco'],
    ];
  const mOpt = (machines, sel) =>
    machines
      .map(
        (m) =>
          `<option value="${esc(m.id)}"${sel === m.id ? ' selected' : ''}>${esc(m.codigo)} — ${esc(m.nome)}${P.rules.isReserva(m) ? ' (reserva)' : ''}</option>`
      )
      .join('');
  const etapaRow = (e, machines, id) =>
    `<div class="etp" data-id="${esc(id || '')}"><input data-e="nome" placeholder="Nome da etapa" value="${esc(e && e.nome)}"><select data-e="op" title="Operação (opcional)"><option value="">Operação (opcional)</option>${OPS.map(([k, l]) => `<option value="${k}"${e && e.operacao === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><select data-e="maq"><option value="">Máquina (opcional)</option>${mOpt(machines, e && e.maquinaId)}</select><button type="button" class="ghost danger" data-rm aria-label="Remover etapa">✕</button></div>`;
  const bandaRow = (n, b, flexos) =>
    `<div class="rowx" data-banda="${n}"><b>Banda ${n}</b><label>Qtd. de chapas<input type="number" min="0" step="1" data-b="qtdChapas" value="${esc(b && b.qtdChapas)}"></label><label>Largura (mm)<input type="number" min="0" step="any" data-b="larguraMm" value="${esc(b && b.larguraMm)}"></label><label>Comprimento (mm)<input type="number" min="0" step="any" data-b="comprimentoMm" value="${esc(b && b.comprimentoMm)}"></label><label>Impressora<select data-b="maquinaId"><option value="">—</option>${mOpt(flexos, b && b.maquinaId)}</select></label><label>Status<select data-b="status">${P.schema.STATUS_BANDA.map((s) => `<option${b && b.status === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label></div>`;
  const loteRow = (l, machines) =>
    `<div class="etp" data-id="${esc((l && l.id) || '')}"><select data-l="op"><option value="">Operação…</option>${LOTE_OPS.map(([k, t]) => `<option value="${k}"${l && l.operacao === k ? ' selected' : ''}>${t}</option>`).join('')}</select><select data-l="maq"><option value="">Máquina (a definir)</option>${mOpt(machines, l && l.maquinaId)}</select><input data-l="qtd" type="number" min="0" step="1" placeholder="Qtd. de chapas" value="${esc(l && l.qtdChapas)}"><button type="button" class="ghost danger" data-rml aria-label="Remover lote">✕</button></div>`;
  function form(o, orders, machines) {
    const init = o || {
      prioridade: 'P3',
      status: 'Aguardando programação',
      dataPedido: P.util.today(),
      qtdProduzida: 0,
      tipoFabricacao: 'PADRAO',
    };
    const fields = P.schema.ORDER_FIELDS.map((f) =>
      f.k !== 'prazoOriginal'
        ? f
        : {
            ...f,
            disabled: !!(o && o.prazoOriginal),
            help:
              o && o.prazoOriginal
                ? 'Gravado na criação; não pode ser alterado.'
                : 'Em branco = igual ao prazo atual ao salvar.',
          }
    );
    const flexos = machines.filter((m) => P.rules.classeMaquina(m) === 'flexo'),
      bandas = (o && o.bandas) || [],
      lotes = (o && o.preparacaoLotes) || [];
    const d =
      U.open(`<form class="dlg" novalidate><h2>${o ? 'Editar pedido ' + esc(o.numero) : 'Novo pedido'}</h2><div id="errs"></div>${U.form(fields, init)}
      <fieldset data-sec="bandas"><legend>Bandas (tipo Duas bandas)</legend>${[1, 2].map((n) => bandaRow(n, bandas.find((b) => b.numero === n) || bandas[n - 1], flexos)).join('')}<small class="sub2" style="grid-column:1/-1">Padrão: as duas bandas na mesma impressora, em sequência. Para impressoras diferentes, marque “Distribuir bandas entre impressoras diferentes?”.</small></fieldset>
      <fieldset data-sec="lotes"><legend>Lotes de preparação das chapas</legend><div id="lotes" style="grid-column:1/-1">${lotes.map((l) => loteRow(l, machines)).join('')}</div><div style="grid-column:1/-1"><button type="button" data-addlote>+ Adicionar lote</button> <small class="sub2">Padrão: corte e vinco na mesma riscadeira. Mais de uma máquina exige “Dividir preparação entre máquinas?”.</small></div></fieldset>
      <fieldset><legend>Etapas (lista livre — sem fluxo fixo)</legend><div id="etps" style="grid-column:1/-1">${((o && o.etapas) || []).map((e) => etapaRow(e, machines, e.id)).join('')}</div><div><button type="button" data-add>+ Adicionar etapa</button></div></fieldset>
      ${o ? '<label>Motivo da alteração (opcional)<input name="_motivo"></label>' : ''}<div class="actions"><button type="button" class="ghost" data-x>Cancelar</button><button class="primary">Salvar</button></div></form>`);
    const f = d.querySelector('form'),
      tf = f.elements.tipoFabricacao,
      pf = f.elements.preparacaoOperacao,
      secB = f.querySelector('[data-sec=bandas]'),
      secL = f.querySelector('[data-sec=lotes]');
    const sync = () => {
      secB.hidden = tf.value !== 'DUAS_BANDAS';
      secL.hidden = !pf.value || pf.value === 'SEM';
    };
    tf.onchange = pf.onchange = sync;
    sync();
    d.querySelector('[data-x]').onclick = U.close;
    f.addEventListener('click', (e) => {
      if (e.target.matches('[data-add]'))
        f.querySelector('#etps').insertAdjacentHTML('beforeend', etapaRow(null, machines));
      if (e.target.matches('[data-addlote]'))
        f.querySelector('#lotes').insertAdjacentHTML('beforeend', loteRow(null, machines));
      if (e.target.matches('[data-rm],[data-rml]')) e.target.closest('.etp').remove();
    });
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const v = U.readForm(f, fields),
        q = (r, s) => r.querySelector(s);
      v.qtdProduzida = v.qtdProduzida ?? 0;
      v.etapas = [...f.querySelectorAll('#etps .etp')]
        .map((r, i) => ({
          id: r.dataset.id || P.util.uid('etp'),
          ordem: i + 1,
          nome: q(r, '[data-e=nome]').value.trim(),
          operacao: q(r, '[data-e=op]').value,
          maquinaId: q(r, '[data-e=maq]').value,
        }))
        .filter((e) => e.nome || e.maquinaId || e.operacao);
      const num = (el) => (el.value === '' ? null : Number(el.value));
      v.bandas =
        v.tipoFabricacao === 'DUAS_BANDAS'
          ? [1, 2]
              .map((n) => {
                const r = f.querySelector(`[data-banda="${n}"]`),
                  old = bandas.find((b) => b.numero === n) || bandas[n - 1] || {};
                return {
                  ...old,
                  numero: n,
                  qtdChapas: num(q(r, '[data-b=qtdChapas]')),
                  larguraMm: num(q(r, '[data-b=larguraMm]')),
                  comprimentoMm: num(q(r, '[data-b=comprimentoMm]')),
                  maquinaId: q(r, '[data-b=maquinaId]').value,
                  status: q(r, '[data-b=status]').value || 'Aguardando',
                };
              })
              .filter((b) => b.qtdChapas != null || b.larguraMm != null || b.comprimentoMm != null || b.maquinaId)
          : [];
      v.preparacaoLotes =
        v.preparacaoOperacao && v.preparacaoOperacao !== 'SEM'
          ? [...f.querySelectorAll('#lotes .etp')]
              .map((r) => {
                const old = lotes.find((l) => l.id === r.dataset.id) || {};
                return {
                  status: 'Aguardando',
                  ...old,
                  id: r.dataset.id || P.util.uid('lot'),
                  operacao: q(r, '[data-l=op]').value,
                  maquinaId: q(r, '[data-l=maq]').value,
                  qtdChapas: num(q(r, '[data-l=qtd]')),
                };
              })
              .filter((l) => l.operacao || l.maquinaId || l.qtdChapas != null)
          : [];
      const errs = P.schema.validateOrder({ ...v, id: o && o.id }, { orders, machines });
      if (errs.length) {
        f.querySelector('#errs').innerHTML = U.errBox(errs.map((e) => e.msg));
        d.scrollTop = 0;
        return;
      }
      try {
        if (o) await repo.update(o.id, v, { motivo: f.elements._motivo.value.trim() });
        else await repo.create(v);
      } catch (err) {
        f.querySelector('#errs').innerHTML = U.errBox([err.message]);
        d.scrollTop = 0;
        return;
      }
      U.close();
      U.toast('Pedido salvo.');
      P.app.refresh();
    };
  }
  (P.modules = P.modules || {}).pedidos = render;
})();
