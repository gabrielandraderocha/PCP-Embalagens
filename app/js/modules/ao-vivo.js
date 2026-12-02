/* Painel operacional do PCP. Mostra registros informados manualmente, nunca telemetria. */
(function () {
  const P = window.PCP,
    U = P.util,
    { esc, fmtDate, fmtNum, fmtDateTime } = U;
  const svc = P.painel;
  const readOnly = () => !!(P.app && P.app.somenteLeitura);
  const cStatus = {
    PRODUZINDO: 'working',
    PREPARACAO: 'setup',
    PAUSADO: 'paused',
    MANUTENCAO: 'maintenance',
    AGUARDANDO: 'waiting',
    LIVRE: 'idle',
    SEM_REGISTRO: 'unknown',
  };
  const name = (m) => (m ? `${m.codigo} — ${m.nome}` : 'Máquina não identificada');
  const ordem = (o) => (o ? svc.ordLabel(o) : 'Nenhuma OF informada');
  const status = (s) => svc.LABEL[s] || 'Sem apontamento';
  const validIsoDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  const hora = (s) => svc.horaLocal(s) || '—';
  const actualDate = () => U.today();
  const clock = () => new Date().toLocaleString('pt-BR');
  const orderSelect = (orders, selected = '') =>
    `<option value="">— Nenhuma OF —</option>${orders
      .filter(svc.ativa)
      .sort((a, b) =>
        String(a.numeroOF || a.numero).localeCompare(String(b.numeroOF || b.numero), 'pt', { numeric: true })
      )
      .map(
        (o) =>
          `<option value="${esc(o.id)}"${o.id === selected ? ' selected' : ''}>${esc(ordem(o))} · ${esc(o.cliente || '')} · ${esc(o.produto || '')}</option>`
      )
      .join('')}`;
  const machineSelect = (machines, selected = '') =>
    `<option value="">Selecione a máquina</option>${machines
      .filter((m) => m.ativo !== false)
      .map(
        (m) =>
          `<option value="${esc(m.id)}"${m.id === selected ? ' selected' : ''}>${esc(name(m))}${m.status === 'RESERVA_PARADA' ? ' (reserva)' : ''}</option>`
      )
      .join('')}`;
  const msg = (t) => `<span class="av-empty">${esc(t)}</span>`;
  let filtros = { dia: actualDate(), busca: '', maquina: '' };
  let ativo = 0;

  async function snapshots() {
    const [machines, orders, states, schedule, stops] = await Promise.all([
      P.repo('maquinas').list(),
      P.repo('pedidos').list(),
      P.repo('painelMaquinas').list(),
      P.repo('programacao').list(),
      P.repo('paradas').list(),
    ]);
    return { machines, orders, states, schedule, stops };
  }

  async function apontar(machineId, machineList, orders) {
    if (readOnly()) return;
    const machine = machineList.find((x) => x.id === machineId);
    if (!machine) return;
    const atual = (await P.repo('painelMaquinas').list()).find((x) => x.maquinaId === machineId);
    const d = P.ui.open(`<form class="dlg av-form" novalidate>
      <h2>Atualizar situação · ${esc(machine.codigo)}</h2>
      <p class="sub">Apontamento manual do PCP. O sistema registrará a data, hora e o responsável.</p>
      <label>Situação atual *<select name="status" required>${svc.STATUS.map(([k, v]) => `<option value="${k}"${atual && atual.status === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label>OF relacionada<select name="pedidoId">${orderSelect(orders, atual && atual.pedidoId)}</select></label>
      <label>Operação em execução<input name="etapaNome" maxlength="100" placeholder="Ex.: impressão, corte, vinco, setup" value="${esc((atual && atual.etapaNome) || '')}"></label>
      <label class="wide">Motivo da pausa / manutenção ou observação<textarea name="motivo" rows="3" maxlength="500" placeholder="Ex.: manutenção preventiva, aguardando peça">${esc((atual && atual.motivo) || '')}</textarea></label>
      <p class="mut" style="grid-column:1/-1">Este registro representa a situação informada; não altera automaticamente a quantidade produzida nem conclui a OF.</p>
      <div id="av-errors" style="grid-column:1/-1"></div>
      <div class="actions"><button type="button" data-close class="ghost">Cancelar</button><button type="submit" class="primary">Registrar situação</button></div>
    </form>`);
    const f = d.querySelector('form');
    const sync = () => {
      const pause = ['PAUSADO', 'MANUTENCAO'].includes(f.elements.status.value);
      f.elements.motivo.required = pause;
      f.elements.pedidoId.required = ['PRODUZINDO', 'PREPARACAO'].includes(f.elements.status.value);
      if (['LIVRE'].includes(f.elements.status.value)) f.elements.pedidoId.value = '';
    };
    f.elements.status.addEventListener('change', sync);
    sync();
    f.querySelector('[data-close]').onclick = P.ui.close;
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const v = {
        maquinaId: machineId,
        status: f.elements.status.value,
        pedidoId: f.elements.pedidoId.value,
        etapaNome: f.elements.etapaNome.value.trim(),
        motivo: f.elements.motivo.value.trim(),
      };
      if (v.status === 'LIVRE') {
        v.pedidoId = '';
        v.etapaNome = '';
        v.motivo = '';
      }
      if (['PRODUZINDO', 'PREPARACAO'].includes(v.status)) v.motivo = '';
      const errors = svc.validarApontamento(v, machineList, orders);
      if (errors.length) {
        f.querySelector('#av-errors').innerHTML = P.ui.errBox(errors);
        return;
      }
      const btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const novo = { ...v, inicioEm: U.nowISO(), informadoPor: P.session.usuario() };
        if (atual) await P.repo('painelMaquinas').update(atual.id, novo, { motivo: 'Apontamento operacional' });
        else await P.repo('painelMaquinas').create(novo, { motivo: 'Apontamento operacional' });
        const open = (await P.repo('paradas').list()).filter((p) => p.maquinaId === machineId && !p.fim);
        // A troca de situação encerra períodos de parada anteriores, sem alterar as OFs.
        for (const ant of open)
          await P.repo('paradas').update(ant.id, { fim: U.nowISO() }, { motivo: 'Novo apontamento da máquina' });
        if (['PAUSADO', 'MANUTENCAO'].includes(v.status)) {
          await P.repo('paradas').create(
            {
              maquinaId: machineId,
              pedidoId: v.pedidoId,
              tipo: v.status,
              inicio: U.nowISO(),
              fim: '',
              motivo: v.motivo,
              operador: P.session.usuario(),
            },
            { motivo: 'Pausa registrada no painel' }
          );
        }
        P.ui.close();
        P.ui.toast('Situação registrada e histórico atualizado.');
        P.app.refresh();
      } catch (err) {
        btn.disabled = false;
        f.querySelector('#av-errors').innerHTML = P.ui.errBox([err.message]);
      }
    };
  }

  async function programar(s) {
    if (readOnly()) return;
    const { machines, orders } = s;
    const d = P.ui.open(`<form class="dlg av-form" novalidate>
      <h2>Incluir na programação do dia</h2><p class="sub">Programação manual, sem cálculo automático de capacidade ou previsão de término.</p>
      <label>Data *<input type="date" name="data" required value="${esc(filtros.dia)}"></label>
      <label>Máquina *<select name="maquinaId" required>${machineSelect(machines)}</select></label>
      <label class="wide">Ordem de fabricação *<select name="pedidoId" required>${orderSelect(orders)}</select></label>
      <label>Operação *<input name="etapaNome" maxlength="100" required placeholder="Ex.: impressão"></label>
      <label>Horário previsto (opcional)<input type="time" name="hora"></label>
      <label>Sequência (opcional)<input type="number" name="sequencia" min="1" step="1" placeholder="Ex.: 1"></label>
      <div id="av-errors" style="grid-column:1/-1"></div>
      <div class="actions"><button type="button" data-close class="ghost">Cancelar</button><button class="primary">Adicionar à programação</button></div>
    </form>`);
    const f = d.querySelector('form');
    f.querySelector('[data-close]').onclick = P.ui.close;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const data = f.elements.data.value,
        maquinaId = f.elements.maquinaId.value,
        pedidoId = f.elements.pedidoId.value,
        etapaNome = f.elements.etapaNome.value.trim(),
        horaTxt = f.elements.hora.value,
        sequencia = f.elements.sequencia.value === '' ? 99999 : Number(f.elements.sequencia.value);
      const o = orders.find((x) => x.id === pedidoId),
        m = machines.find((x) => x.id === maquinaId),
        errors = [];
      if (!validIsoDay(data)) errors.push('Informe uma data válida.');
      if (!m || m.ativo === false || !['ATIVA', 'RESERVA_ATIVADA'].includes(m.status))
        errors.push('Selecione uma máquina disponível e ativa (a reserva deve ser ativada previamente).');
      if (!svc.ativa(o)) errors.push('Selecione uma OF que não esteja cancelada ou concluída.');
      if (!etapaNome) errors.push('Informe a operação programada.');
      if (o && o.situacaoPagamento === 'AGUARDANDO_PAGAMENTO')
        errors.push('OF aguardando pagamento: não pode ser liberada para programação.');
      if (o && o.situacaoMaterial === 'AGUARDANDO_CHAPA')
        errors.push('OF aguardando chapa: não pode ser liberada para programação.');
      if (!Number.isSafeInteger(sequencia) || sequencia < 1)
        errors.push('A sequência deve ser um número inteiro positivo.');
      const agenda = await P.repo('programacao').list();
      if (
        agenda.some(
          (a) =>
            a.pedidoId === pedidoId &&
            a.maquinaId === maquinaId &&
            a.etapaNome === etapaNome &&
            svc.dataLocal(a.inicioPlanejado || a.data) === data
        )
      )
        errors.push('Esta OF e operação já constam na programação dessa máquina para a data.');
      if (errors.length) {
        f.querySelector('#av-errors').innerHTML = P.ui.errBox(errors);
        return;
      }
      f.querySelector('button.primary').disabled = true;
      try {
        await P.repo('programacao').create(
          {
            pedidoId,
            maquinaId,
            etapaNome,
            data,
            sequencia,
            inicioPlanejado: horaTxt ? data + 'T' + horaTxt + ':00' : '',
            tipo: 'PRODUCAO',
            origem: 'MANUAL',
            status: 'PLANEJADO',
          },
          { motivo: 'Programação manual do PCP' }
        );
        P.ui.close();
        P.ui.toast('OF adicionada à programação.');
        filtros.dia = data;
        P.app.refresh();
      } catch (err) {
        f.querySelector('button.primary').disabled = false;
        f.querySelector('#av-errors').innerHTML = P.ui.errBox([err.message]);
      }
    };
  }

  async function retirarPlano(id, s) {
    if (readOnly()) return;
    const row = s.schedule.find((x) => x.id === id);
    if (!row || row.origem !== 'MANUAL') {
      P.ui.toast('Apenas inclusões manuais podem ser removidas aqui.', 'err');
      return;
    }
    if (
      !(await P.ui.confirm(
        'Retirar da programação?',
        'Esta operação sairá da programação, mas a OF continuará cadastrada, sem ser cancelada. O histórico será preservado.',
        'Retirar da agenda'
      ))
    )
      return;
    try {
      await P.repo('programacao').update(
        id,
        { ativo: false },
        { acao: 'retirado da programação', motivo: 'Retirada manual do PCP' }
      );
      P.ui.toast('Operação retirada da agenda.');
      P.app.refresh();
    } catch (err) {
      P.ui.toast(err.message, 'err');
    }
  }

  function cardsHTML(s, summary, machineFilter, search) {
    const filtered = summary.cards.filter(
      (c) =>
        (!machineFilter || c.maquina.id === machineFilter) &&
        (!search ||
          U.norm(
            [
              name(c.maquina),
              c.order && ordem(c.order),
              c.order && c.order.cliente,
              c.order && c.order.produto,
              c.ap && c.ap.motivo,
              status(c.status),
            ].join(' ')
          ).includes(U.norm(search)))
    );
    if (!filtered.length) return `<p class="av-empty">Nenhuma máquina corresponde ao filtro.</p>`;
    return filtered
      .map((c) => {
        const a = c.ap,
          o = c.order;
        const old = a && c.antiga;
        const updated = a ? fmtDateTime(a.atualizadoEm || a.inicioEm) || 'Data não registrada' : 'Nunca informado';
        return `<article class="av-machine ${cStatus[c.status] || 'unknown'}">
        <div class="av-machine-head"><div><div class="av-code">${esc(c.maquina.codigo)}</div><h3>${esc(c.maquina.nome)}</h3></div><span class="av-status ${cStatus[c.status] || 'unknown'}">${esc(status(c.status))}</span></div>
        <p class="av-current"><strong>${o ? esc(o.produto) : a && a.status === 'MANUTENCAO' ? 'Manutenção da máquina' : a && a.status === 'LIVRE' ? 'Sem OF em execução' : 'Nenhuma OF informada'}</strong>
        ${o ? `<span>${esc(ordem(o))} · ${esc(o.cliente || '')} · ${fmtNum(o.qtdSolicitada || 0)} unid.</span>` : ''}</p>
        <div class="av-line"><span>Operação</span><b>${esc((a && a.etapaNome) || 'Não informada')}</b></div>
        ${a && a.motivo ? `<div class="av-reason"><b>Motivo:</b> ${esc(a.motivo)}</div>` : ''}
        <div class="av-line"><span>Agenda selecionada</span><b>${c.agenda.length} operação(ões)</b></div>
        <div class="av-time">Último apontamento: ${esc(updated)}${old ? ' · <strong>Conferir atualização</strong>' : ''}<br>${a ? 'Informado por ' + esc(a.informadoPor || 'PCP') : 'Nenhum apontamento registrado'}</div>
        ${readOnly() ? '' : `<button data-action="apontar" data-maquina="${esc(c.maquina.id)}" class="av-card-button">Atualizar situação</button>`}
      </article>`;
      })
      .join('');
  }

  function agendaHTML(s, entries) {
    const mById = new Map(s.machines.map((m) => [m.id, m]));
    if (!entries.length)
      return `<p class="av-empty">Não existe programação registrada para ${fmtDate(filtros.dia)}. Você pode cadastrar manualmente uma operação na agenda.</p>`;
    return `<div class="tw"><table class="av-table"><thead><tr><th>Horário</th><th>Máquina</th><th>OF / Pedido</th><th>Cliente / Produto</th><th>Operação</th><th>Prazo</th>${readOnly() ? '' : '<th>Ação</th>'}</tr></thead><tbody>${entries
      .map((a) => {
        const o = a.pedido,
          m = mById.get(a.maquinaId),
          r = s.schedule.find((x) => x.id === a.id);
        return `<tr><td data-l="Horário">${esc(a.hora || 'A definir')}</td><td data-l="Máquina">${m ? esc(m.codigo) : '<span class="av-flag">Não definida</span>'}</td>
        <td data-l="OF / Pedido">${esc(ordem(o))}</td><td data-l="Cliente / Produto"><strong>${esc(o.cliente || '')}</strong><br>${esc(o.produto || '')}</td>
        <td data-l="Operação">${esc(a.etapa)}</td><td data-l="Prazo">${fmtDate(o.prazoEntrega) || 'Não informado'}</td>
        ${readOnly() ? '' : `<td data-l="Ação">${r && r.origem === 'MANUAL' ? `<button data-action="retirar" data-id="${esc(a.id)}" class="ghost danger">Retirar</button>` : '<span class="mut">—</span>'}</td>`}</tr>`;
      })
      .join('')}</tbody></table></div>`;
  }

  function pausesHTML(s) {
    const machines = new Map(s.machines.map((m) => [m.id, m])),
      orders = new Map(s.orders.map((o) => [o.id, o]));
    const active = s.stops.filter((p) => p.ativo !== false && !p.fim),
      statusMachines = s.states.filter((x) => ['PAUSADO', 'MANUTENCAO'].includes(x.status));
    const currentStatus = new Map(statusMachines.map((x) => [x.maquinaId, x]));
    const rows = active
      .filter((p) => currentStatus.has(p.maquinaId))
      .sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)));
    // Apontamentos de versões antigas podem não ter log próprio.
    const logged = new Set(rows.map((x) => x.maquinaId));
    for (const a of statusMachines)
      if (!logged.has(a.maquinaId))
        rows.push({
          maquinaId: a.maquinaId,
          pedidoId: a.pedidoId,
          tipo: a.status,
          motivo: a.motivo,
          inicio: a.inicioEm || a.atualizadoEm,
        });
    if (!rows.length)
      return `<p class="av-empty">Nenhuma pausa ou manutenção aberta foi registrada. Isso não significa que não existam paradas não apontadas.</p>`;
    return `<div class="av-pauses">${rows
      .map(
        (
          p
        ) => `<div class="av-pause"><div><span class="av-status ${p.tipo === 'MANUTENCAO' ? 'maintenance' : 'paused'}">${p.tipo === 'MANUTENCAO' ? 'Manutenção' : 'Pausado'}</span><strong>${esc(machines.get(p.maquinaId) ? name(machines.get(p.maquinaId)) : 'Máquina desconhecida')}</strong></div>
      <p>${p.pedidoId && orders.get(p.pedidoId) ? esc(ordem(orders.get(p.pedidoId))) + ' · ' : ''}${esc(p.motivo || 'Motivo não informado')}</p><small>Desde ${esc(fmtDateTime(p.inicio) || 'horário não informado')}</small></div>`
      )
      .join('')}</div>`;
  }

  async function render(root) {
    const me = ++ativo,
      s = await snapshots();
    if (me !== ativo) return;
    const agenda = svc.agendaDoDia(filtros.dia, s.orders, s.schedule);
    const r = svc.resumo(s.machines, s.states, s.orders, agenda);
    const machineFilter = filtros.maquina,
      search = filtros.busca;
    const rows = agenda.filter(
      (a) =>
        (!machineFilter || a.maquinaId === machineFilter) &&
        (!search ||
          U.norm(
            [
              ordem(a.pedido),
              a.pedido.produto,
              a.pedido.cliente,
              a.etapa,
              s.machines.find((m) => m.id === a.maquinaId)?.codigo,
            ].join(' ')
          ).includes(U.norm(search)))
    );
    const readonly = readOnly();
    const paused = s.states.filter((x) => x.ativo !== false && ['PAUSADO', 'MANUTENCAO'].includes(x.status));
    const waitingMaterial = s.orders.filter((o) => svc.ativa(o) && o.situacaoMaterial === 'AGUARDANDO_CHAPA');
    const waitingPayment = s.orders.filter((o) => svc.ativa(o) && o.situacaoPagamento === 'AGUARDANDO_PAGAMENTO');
    const atrasadas = s.orders
      .filter((o) => svc.ativa(o) && validIsoDay(o.prazoEntrega) && o.prazoEntrega < actualDate())
      .sort((a, b) => a.prazoEntrega.localeCompare(b.prazoEntrega));
    root.innerHTML = `<div class="av-heading"><div><p class="av-eyebrow">CENTRAL DE CONTROLE DA FÁBRICA</p><h1>Produção ao Vivo</h1><p class="sub">Situação informada pelo PCP · atualização manual${readonly ? ' · modo consulta' : ''}</p></div>
      <div class="av-tools"><a class="av-viewlink" href="#/indicadores">Ver indicadores</a><span class="av-clock">Consulta: ${esc(clock())}</span><button data-action="refresh" class="ghost">↻ Atualizar tela</button>${readonly ? '' : `<a href="painel.html" target="_blank" rel="noopener" class="av-viewlink">Abrir modo consulta</a><a class="av-viewlink" href="#/indicadores">Indicadores e relatórios</a><button data-action="programar" class="primary">+ Programar OF</button>`}</div></div>
      <div class="av-notice"><b>Atenção:</b> os estados mostram o último apontamento registrado. Não há sensores nem sincronização entre computadores nesta versão; um registro antigo <b>não confirma</b> o que a máquina está fazendo agora.</div>
      <section class="av-kpis" aria-label="Indicadores gerais">
        <div class="av-kpi"><span>Máquinas cadastradas</span><b>${r.total}</b><small>Inclui auxiliar em reserva</small></div>
        <div class="av-kpi good"><span>Produzindo (informado)</span><b>${r.produzindo}</b><small>Últimos apontamentos</small></div>
        <div class="av-kpi warn"><span>Pausas / Manutenção</span><b>${paused.length}</b><small>Situações registradas</small></div>
        <div class="av-kpi"><span>Operações na agenda</span><b>${r.programadas}</b><small>${fmtDate(filtros.dia)}</small></div>
        <div class="av-kpi pale"><span>Sem apontamento</span><b>${r.semRegistro}</b><small>Situação desconhecida</small></div>
        <div class="av-kpi warn"><span>OFs com prazo vencido</span><b>${atrasadas.length}</b><small>Ativas com entrega atrasada</small></div>
      </section>
      <div class="av-filters card"><label>Dia consultado<input id="av-dia" type="date" value="${esc(filtros.dia)}"></label>
        <label>Filtrar máquina<select id="av-machine-filter"><option value="">Todas as máquinas</option>${s.machines.map((m) => `<option value="${esc(m.id)}"${m.id === machineFilter ? ' selected' : ''}>${esc(m.codigo)} — ${esc(m.nome)}</option>`).join('')}</select></label>
        <label>Pesquisar<input id="av-search" placeholder="Máquina, OF, cliente, produto" value="${esc(search)}"></label>
      </div>
      <section aria-label="Status das máquinas"><div class="av-sectiontitle"><h2>O que cada máquina está fazendo</h2><span class="mut">${r.total} máquinas · apontamento manual</span></div>
        <div class="av-grid">${cardsHTML(s, r, machineFilter, search)}</div></section>
      <section class="av-layout"><div class="card"><div class="av-sectiontitle"><h2>Programação de ${fmtDate(filtros.dia)}</h2><small>${rows.length} operação(ões)</small></div>
        ${agendaHTML(s, rows)}${r.semMaquina.length ? `<p class="av-flag">${r.semMaquina.length} operação(ões) sem máquina definida nesta data.</p>` : ''}</div>
      <div class="card"><h2>Pausas e manutenção em aberto</h2>${pausesHTML(s)}<hr class="av-rule"><h2>Pendências de liberação</h2>
        <p class="av-pendency"><b>${waitingMaterial.length}</b> OF(s) aguardando chapa</p><p class="av-pendency"><b>${waitingPayment.length}</b> OF(s) aguardando pagamento</p>
        <small class="mut">Essas pendências são lidas dos pedidos cadastrados; não liberam fabricação automaticamente.</small>
        <hr class="av-rule"><h2>Entregas em atenção</h2>${
          atrasadas.length
            ? `<div class="av-critical">${atrasadas
                .slice(0, 5)
                .map(
                  (o) =>
                    `<div><b>${esc(ordem(o))}</b><small>${esc(o.cliente || '')} · ${esc(o.produto || '')}</small><small>Entrega: ${fmtDate(o.prazoEntrega)}</small></div>`
                )
                .join(
                  ''
                )}${atrasadas.length > 5 ? `<p class="mut">E mais ${atrasadas.length - 5} OF(s) atrasadas.</p>` : ''}</div>`
            : msg('Nenhuma OF ativa com prazo vencido.')
        }</div></section>
      ${readonly ? `<p class="sub av-footer">Painel de consulta preparado para uso futuro. Esta tela não oferece ações de edição, mas não substitui autenticação e permissões em servidor.</p>` : `<p class="sub av-footer">Registre a situação das máquinas pelo botão “Atualizar situação”. A programação é cadastrada manualmente; a quantidade fabricada continua sendo atualizada no cadastro de pedidos.</p>`}`;
    root.querySelector('#av-dia').onchange = (e) => {
      filtros.dia = e.target.value || actualDate();
      P.app.refresh();
    };
    root.querySelector('#av-machine-filter').onchange = (e) => {
      filtros.maquina = e.target.value;
      P.app.refresh();
    };
    root.querySelector('#av-search').onchange = (e) => {
      filtros.busca = e.target.value;
      P.app.refresh();
    };
    root.querySelector('[data-action=refresh]').onclick = () => P.app.refresh();
    root.onclick = async (e) => {
      const b = e.target.closest('[data-action]');
      if (!b || b.dataset.action === 'refresh' || readonly) return;
      if (b.dataset.action === 'apontar') await apontar(b.dataset.maquina, s.machines, s.orders);
      if (b.dataset.action === 'programar') await programar(s);
      if (b.dataset.action === 'retirar') await retirarPlano(b.dataset.id, s);
    };
    // Pesquisa e diálogos não são interrompidos por atualização automática.
    P.painelTimer = setInterval(() => {
      if (
        !document.querySelector('dialog[open]') &&
        (!document.activeElement || document.activeElement.tagName !== 'INPUT')
      )
        P.app.refresh();
    }, 30000);
  }
  (P.modules = P.modules || {})['ao-vivo'] = render;
})();
