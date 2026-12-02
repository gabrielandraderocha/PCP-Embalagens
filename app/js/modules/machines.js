(function () {
  const P = window.PCP,
    { esc } = P.util,
    U = P.ui,
    repo = P.repo('maquinas');
  const nc = '<span class="nc">não configurado</span>',
    val = (v, suf = '') => (v == null || v === '' ? nc : esc(P.util.fmtNum(v)) + suf);
  const badge = (m) =>
    `<span class="st ${P.rules.slug(m.status)}">${esc(P.schema.STATUS_MAQUINA[m.status] || m.status)}</span>`;
  const OPL = new Map(P.schema.OPERACOES),
    PRINTER_KEYS = ['larguraTotalMm', 'larguraUtilMm', 'puxadaMinMm', 'puxadaMaxMm'];
  const ops = (m) => (m.operacoes || []).map((k) => `<span class="pill">${esc(OPL.get(k) || k)}</span>`).join('') || nc;
  const params = (m) => {
    if (P.rules.classeMaquina(m) !== 'flexo') return '';
    const f = (k) => (m[k] == null || m[k] === '' ? null : P.util.fmtNum(m[k]));
    const t = [
      f('larguraTotalMm') && `largura total ${f('larguraTotalMm')} mm`,
      f('larguraUtilMm') && `útil ${f('larguraUtilMm')} mm`,
      (f('puxadaMinMm') || f('puxadaMaxMm')) && `puxada ${f('puxadaMinMm') || '?'}–${f('puxadaMaxMm') || '?'} mm`,
    ].filter(Boolean);
    return `<br><span class="sub2">${t.length ? esc(t.join(' · ')) : 'parâmetros da impressora não configurados'}</span>`;
  };

  // Atualização opt-in: preserva IDs, códigos, parâmetros técnicos e histórico.
  const OFFICIAL_NAMES = [
    ['IMP-01', 'FLEXO 1830X6', '1'],
    ['IMP-02', 'FLEXO XY 2000', '2'],
    ['IMP-03', 'FLEXO 2300X1200', '3'],
    ['CV-01', 'CORTADORA 2500 CORTE E VINCO', '4'],
    ['RISC-01', 'RISCADOR PRINCIPAL', '5'],
    ['COL-01', 'COLADEIRA COLATEC', '6'],
    ['COL-MANUAL-01', 'COL.MANUAL', '7'],
    ['RISC-02', 'RISCADOR 1', '9'],
    ['RISC-03', 'RISCADOR 2', '10'],
  ];
  async function sincronizarNomes() {
    const machines = await repo.list({ inativos: true });
    const entries = OFFICIAL_NAMES.map(([code, name, external]) => ({
      code,
      name,
      external,
      m: machines.find((m) => m.codigo === code && m.ativo !== false),
    }));
    const rows = entries
      .map(
        (e, i) =>
          `<tr><td>${esc(e.external)}</td><td>${esc(e.code)}</td><td>${esc(e.m?.nome || 'NÃO CADASTRADA')}</td><td>${esc(e.name)}</td><td><input type="checkbox" data-official="${i}" ${e.m && e.code !== 'CV-01' ? 'checked' : ''} ${!e.m ? 'disabled' : ''}></td></tr>`
      )
      .join('');
    const existsAcab = machines.some((m) => m.codigo === 'ACAB-01' && m.ativo !== false);
    const d = U.open(
      `<div class="dlg"><h2>Atualizar nomes conforme programa de produção</h2><p class="mut">Os códigos à esquerda são os IDs internos <b>atuais do PCP</b>, não são os números de máquina do programa. Verifique as correspondências antes de confirmar. Não serão modificados IDs, registros históricos, capacidades nem OFs.</p><div class="tw"><table><thead><tr><th>Código origem</th><th>Código PCP</th><th>Nome atual PCP</th><th>Novo nome</th><th>Aplicar?</th></tr></thead><tbody>${rows}</tbody></table></div><p class="warnbox"><b>Verificação necessária:</b> a equivalência CV-01 ↔ CORTADORA 2500 está desmarcada, pois o PCP registra "Corte e Vinco Plana" e pode se tratar de outro equipamento. A correspondência entre IMP-01/02/03 e os três modelos Flexomaq também precisa ser conferida fisicamente.</p><label><input id="official-acab" type="checkbox" ${existsAcab ? 'disabled' : ''} ${existsAcab ? '' : 'checked'}> ${existsAcab ? 'ACAB-01 já cadastrada' : 'Cadastrar ACAB-01 — ACABAMENTO/EXP (lançamento administrativo PCP; não é máquina física)'}</label><div class="actions"><button type="button" class="ghost" data-cancel>Cancelar</button><button type="button" class="primary" data-apply>Aplicar selecionados</button></div></div>`
    );
    d.querySelector('[data-cancel]').onclick = U.close;
    d.querySelector('[data-apply]').onclick = async () => {
      const selected = entries.filter(
        (e, i) => e.m && d.querySelector(`[data-official="${i}"]`).checked && e.m.nome !== e.name
      );
      const addAcab = !existsAcab && d.querySelector('#official-acab').checked;
      if (!selected.length && !addAcab) {
        U.toast('Nenhuma alteração selecionada.');
        return;
      }
      const ok = await U.confirm(
        'Confirmar atualização de máquinas',
        `Atualizar <b>${selected.length}</b> nomes e ${addAcab ? 'cadastrar <b>ACAB-01</b>' : 'não criar máquina'}? Faça backup JSON antes de alterar um cadastro em uso.`,
        'Confirmar'
      );
      if (!ok) return;
      try {
        for (const e of selected)
          await repo.update(
            e.m.id,
            { nome: e.name },
            { motivo: `Ajuste de nome conforme cadastro externo (máquina ${e.external}). Código interno preservado.` }
          );
        if (addAcab)
          await repo.create(
            {
              codigo: 'ACAB-01',
              nome: 'ACABAMENTO/EXP',
              tipo: 'Outro',
              status: 'ATIVA',
              operacoes: [],
              capacidadeHora: null,
              unidadeCapacidade: '',
              obs: 'Código 8 no programa de produção: confirmação administrativa de produção finalizada pelo PCP. NÃO é máquina física e NÃO possui meta/capacidade de produtividade.',
            },
            { motivo: 'Inclusão de setor da planilha oficial: código 8' }
          );
        U.close();
        U.toast('Nomes oficiais atualizados.');
        P.app.refresh();
      } catch (err) {
        U.toast('Erro ao atualizar: ' + err.message, 'err');
      }
    };
  }

  async function render(root) {
    const list = (await repo.list()).sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt', { numeric: true }));
    const normal = list.filter(P.rules.capacidadeNormal).length,
      reserva = list.filter(P.rules.isReserva).length,
      ativ = list.filter((m) => m.status === 'RESERVA_ATIVADA').length,
      principais = list.length - reserva;
    const rows = list
      .map(
        (
          m
        ) => `<tr><td data-l="Código"><b>${esc(m.codigo)}</b></td><td data-l="Nome">${esc(m.nome)}${P.rules.isReserva(m) ? '<br><span class="sub2">auxiliar de reserva — fora das 9 principais</span>' : ''}</td><td data-l="Tipo">${esc(m.tipo)}${params(m)}</td><td data-l="Operações">${ops(m)}</td><td data-l="Status">${badge(m)}</td>
      <td class="num" data-l="Capacidade/h">${val(m.capacidadeHora, m.unidadeCapacidade ? ' ' + esc(m.unidadeCapacidade) : '')}</td><td class="num" data-l="Setup médio">${val(m.setupMedioMin, ' min')}</td><td class="num" data-l="Eficiência">${val(m.eficienciaPct, '%')}</td>
      <td data-l="Ações"><button data-act="edit" data-id="${m.id}">Editar</button>
      ${m.status === 'RESERVA_PARADA' ? `<button data-act="on" data-id="${m.id}">Ativar p/ emergência</button>` : ''}${m.status === 'RESERVA_ATIVADA' ? `<button data-act="off" data-id="${m.id}">Voltar para reserva</button>` : ''}</td></tr>`
      )
      .join('');
    root.innerHTML = `<h1>Máquinas</h1><p class="sub">Dados técnicos são configuráveis — nenhum valor vem preenchido. Reserva fica fora da capacidade normal.</p>
      <div class="kpis"><div class="kpi"><b>${principais}</b>principais (relação oficial: ${P.relacao.TOTAL})</div><div class="kpi"><b>${normal}</b>capacidade normal (ativas)</div><div class="kpi"><b>${reserva}</b>auxiliar de reserva${ativ ? ` (${ativ} ativada)` : ''}</div></div>
      <div class="bar"><button class="primary" data-act="new">Nova máquina</button><button data-act="official">Atualizar nomes do programa de produção</button><button data-act="conf">Conferir com a relação oficial (${P.relacao.TOTAL} equipamentos)</button></div>
      <div class="tw"><table class="card-tbl"><thead><tr><th>Código</th><th>Nome</th><th>Tipo</th><th>Operações</th><th>Status</th><th class="num">Capacidade/h</th><th class="num">Setup médio</th><th class="num">Eficiência</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
    root.onclick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const m = list.find((x) => x.id === b.dataset.id);
      if (b.dataset.act === 'new') return form(null);
      if (b.dataset.act === 'official') return sincronizarNomes();
      if (b.dataset.act === 'edit') return form(m);
      if (b.dataset.act === 'conf') return conferir();
      const on = b.dataset.act === 'on';
      const motivo = await U.prompt(
        on ? `Ativar ${m.codigo} para emergência` : `Voltar ${m.codigo} para reserva`,
        on
          ? 'Motivo da ativação (obrigatório). Fica registrado no histórico.'
          : 'Motivo (obrigatório). Fica registrado no histórico.'
      );
      if (!motivo) return;
      try {
        await (on ? P.machineActions.ativarReserva(m.id, motivo) : P.machineActions.voltarReserva(m.id, motivo));
        U.toast(on ? `${m.codigo} ativada para emergência.` : `${m.codigo} voltou para reserva.`);
        P.app.refresh();
      } catch (err) {
        U.toast(err.message, 'err');
      }
    };
  }

  // Compara o cadastro com a relação oficial. Só mostra; a única gravação possível é "Cadastrar" uma máquina faltante, após confirmação.
  async function conferir() {
    const list = await repo.list(),
      r = P.relacao.comparar(list);
    const sit = {
      ok: ['✔ conforme', 'sit-ok'],
      falta: ['⚠ falta cadastrar', 'sit-falta'],
      sobra: ['⚠ há a mais', 'sit-sobra'],
    };
    const rows = r.itens
      .map(
        (i) =>
          `<tr><td>${esc(i.rotulo)}</td><td class="num">${i.esperado}</td><td class="num">${i.encontrado}</td><td>${esc(i.codigos.join(', ')) || '—'}</td><td class="${sit[i.situacao][1]}">${sit[i.situacao][0]}${i.situacao === 'falta' ? ` <button type="button" data-new="${i.classe}">Cadastrar…</button>` : ''}</td></tr>`
      )
      .join('');
    const d = U.open(`<div class="dlg"><h2>Conferência com a relação oficial</h2>
      <p class="mut">A fábrica informou ${r.total} equipamentos principais. No cadastro há ${r.principais} principais ativos. Nada é excluído, substituído ou mesclado sem a sua decisão.</p>
      <div class="tw"><table><thead><tr><th>Equipamento</th><th class="num">Esperado</th><th class="num">Cadastrado</th><th>Códigos</th><th>Situação</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${r.auxiliares.length ? `<div class="warnbox" style="background:#eef3f7;border-color:#c5d3de"><b>Auxiliar de reserva (não conta nas ${r.total}):</b> ${esc(r.auxiliares.map((m) => `${m.codigo} — ${m.nome}`).join('; '))}.<br>Continua cadastrada, com as regras de reserva do Bloco 1 (só entra na programação se ativada por você, com motivo).</div>` : ''}
      ${r.fora.length ? `<div class="warnbox"><b>Principais cadastradas fora da relação oficial:</b> ${esc(r.fora.map((m) => `${m.codigo} — ${m.nome}`).join('; '))}.<br>Nada foi alterado. Se for o caso de substituir, mesclar ou inativar, decida e edite o cadastro.</div>` : ''}
      <div><b>Identificação das máquinas conhecidas</b><ul>${r.ident.map((i) => `<li>${esc(i.rotulo)}: ${i.ok ? `reconhecida (${esc(i.codigo)})` : '<span class="nc">não identificada no cadastro — informe marca/modelo na máquina correspondente</span>'}</li>`).join('')}</ul></div>
      ${r.conforme ? `<p class="sit-ok">As ${r.total} máquinas principais conferem com a relação oficial.</p>` : ''}
      <div class="actions"><button type="button" class="primary" data-x>Fechar</button></div></div>`);
    d.querySelector('[data-x]').onclick = U.close;
    d.onclick = async (e) => {
      const b = e.target.closest('[data-new]');
      if (!b) return;
      const dados = P.relacao.novaMaquina(b.dataset.new, list);
      const ok = await U.confirm(
        'Cadastrar máquina da relação oficial',
        `Será cadastrada <b>1</b> máquina nova: <b>${esc(dados.codigo)} — ${esc(dados.nome)}</b>. Nenhuma máquina existente será alterada, excluída ou mesclada.`,
        'Cadastrar'
      );
      if (ok) {
        try {
          await repo.create(dados, { motivo: 'Cadastro pela conferência com a relação oficial' });
          U.toast('Máquina cadastrada.');
          P.app.refresh();
        } catch (err) {
          U.toast(err.message, 'err');
        }
      }
      conferir();
    };
  }

  function form(m) {
    const reserva = !!m && P.rules.isReserva(m);
    const fields = P.schema.MACHINE_FIELDS.map((f) =>
      f.k !== 'status'
        ? f
        : {
            ...f,
            disabled: reserva,
            options: f.options.filter(([k]) => k !== 'RESERVA_ATIVADA' || (reserva && m.status === 'RESERVA_ATIVADA')),
            help: reserva
              ? 'Equipamento de reserva: o status só muda pelas ações "Ativar para emergência" / "Voltar para reserva" (exigem motivo).'
              : '',
          }
    );
    const d =
      U.open(`<form class="dlg" novalidate><h2>${m ? 'Editar máquina ' + esc(m.codigo) : 'Nova máquina'}</h2><div id="errs"></div>${U.form(fields, m || { status: 'ATIVA' })}
      ${m ? '<label>Motivo da alteração (opcional)<input name="_motivo"></label>' : ''}<div class="actions"><button type="button" class="ghost" data-x>Cancelar</button><button class="primary">Salvar</button></div></form>`);
    d.querySelector('[data-x]').onclick = U.close;
    const frm = d.querySelector('form'),
      tipoSel = frm.elements.tipo,
      pr = frm.querySelector('fieldset[data-only="flexo"]');
    const sync = () => {
      pr.hidden = P.rules.classeDoTipo(tipoSel.value) !== 'flexo';
    };
    sync();
    tipoSel.onchange = () => {
      // seção da impressora só para Flexoslotter; sugere as operações habituais do tipo se nenhuma estiver marcada
      sync();
      const boxes = [...frm.querySelectorAll('input[name=operacoes]')];
      if (!boxes.some((b) => b.checked)) {
        const def = P.rules.operacoesPadrao(P.rules.classeDoTipo(tipoSel.value));
        boxes.forEach((b) => {
          b.checked = def.includes(b.value);
        });
      }
    };
    frm.onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target,
        v = U.readForm(f, fields),
        show = (msgs) => {
          f.querySelector('#errs').innerHTML = U.errBox(msgs);
          d.scrollTop = 0;
        };
      if (reserva) v.status = m.status;
      else if (v.status === 'RESERVA_PARADA') v.reserva = true; // status de reserva não é editável nesta tela
      if (P.rules.classeDoTipo(v.tipo) !== 'flexo')
        PRINTER_KEYS.forEach((k) => {
          delete v[k];
        }); // seção oculta: não lê nem sobrescreve
      const errs = P.schema.validateMachine(
        { ...v, id: m && m.id },
        { machines: await repo.list(), previous: m || null }
      );
      if (errs.length) return show(errs.map((e) => e.msg));
      try {
        if (m) await repo.update(m.id, v, { motivo: f.elements._motivo.value.trim() });
        else await repo.create(v);
      } catch (err) {
        return show([err.message]);
      }
      U.close();
      U.toast('Máquina salva.');
      P.app.refresh();
    };
  }
  (P.modules = P.modules || {}).maquinas = render;
})();
