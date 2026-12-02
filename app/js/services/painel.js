/* Produção ao Vivo - apontamentos manuais locais. Nada é inferido de sensores.
   Contrato separado dos cadastros e das contagens reais de produção. */
(function () {
  const P = window.PCP;
  const STATUS = [
    ['PRODUZINDO', 'Produzindo'],
    ['PREPARACAO', 'Preparação / setup'],
    ['PAUSADO', 'Pedido pausado'],
    ['MANUTENCAO', 'Manutenção'],
    ['AGUARDANDO', 'Aguardando liberação'],
    ['LIVRE', 'Livre / sem produção'],
  ];
  const LABEL = Object.fromEntries(STATUS);
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  function dataLocal(s) {
    if (!s) return '';
    if (isDate(s)) return s;
    // Datas ISO com fuso são convertidas para a data do calendário local.
    if (/([zZ]|[+-]\d\d:?\d\d)$/.test(s)) {
      const d = new Date(s);
      return isNaN(d) ? '' : P.util.isoDate(d);
    }
    return /^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0, 10) : '';
  }
  function horaLocal(s) {
    if (!s) return '';
    if (isDate(s)) return '';
    if (/([zZ]|[+-]\d\d:?\d\d)$/.test(s)) {
      const d = new Date(s);
      return isNaN(d) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    }
    return /^\d{4}-\d{2}-\d{2}T\d\d:\d\d/.test(s) ? s.slice(11, 16) : '';
  }
  function ordLabel(o) {
    return (o.numeroOF ? 'OF ' + o.numeroOF : 'OF pendente') + ' · Pedido ' + o.numero;
  }
  function ativa(o) {
    return o && o.ativo !== false && !['Cancelado', 'Concluído'].includes(o.status);
  }
  function validarApontamento(v, maquinas, pedidos) {
    const errors = [],
      m = maquinas.find((x) => x.id === v.maquinaId && x.ativo !== false),
      o = pedidos.find((x) => x.id === v.pedidoId);
    if (!m) errors.push('Selecione uma máquina cadastrada.');
    if (!LABEL[v.status]) errors.push('Situação operacional inválida.');
    if (['PRODUZINDO', 'PREPARACAO'].includes(v.status) && !v.pedidoId)
      errors.push('Informe a OF que está sendo fabricada/preparada.');
    if (v.pedidoId && !ativa(o)) errors.push('A OF selecionada está concluída, cancelada ou não existe.');
    if (['PAUSADO', 'MANUTENCAO'].includes(v.status) && !(v.motivo || '').trim())
      errors.push('Informe o motivo da pausa ou manutenção.');
    if (v.status === 'PRODUZINDO' && !(v.etapaNome || '').trim())
      errors.push('Informe a operação que a máquina está realizando.');
    if (v.status === 'PRODUZINDO' && o && o.situacaoPagamento === 'AGUARDANDO_PAGAMENTO')
      errors.push('OF bloqueada: aguardando pagamento.');
    if (v.status === 'PRODUZINDO' && o && o.situacaoMaterial === 'AGUARDANDO_CHAPA')
      errors.push('OF bloqueada: aguardando chapa.');
    if (v.status === 'PRODUZINDO' && m && !['ATIVA', 'RESERVA_ATIVADA'].includes(m.status))
      errors.push('A máquina está inativa, parada, em manutenção ou em reserva não ativada no cadastro.');
    return errors;
  }
  function agendaDoDia(dia, pedidos, programacao) {
    const byId = new Map(pedidos.filter(ativa).map((o) => [o.id, o]));
    const rows = [],
      unique = new Set(),
      comProgramacao = new Set();
    for (const p of programacao || []) {
      if (
        p.ativo === false ||
        (p.inicioPlanejado && dataLocal(p.inicioPlanejado) !== dia) ||
        (!p.inicioPlanejado && p.data !== dia)
      )
        continue;
      const o = byId.get(p.pedidoId);
      if (!o) continue;
      const key = [o.id, p.maquinaId || '', p.etapaId || '', p.inicioPlanejado || '', p.id || ''].join('|');
      if (unique.has(key)) continue;
      unique.add(key);
      comProgramacao.add(o.id);
      const etapa = (o.etapas || []).find((e) => e.id === p.etapaId);
      rows.push({
        id: p.id,
        pedidoId: o.id,
        maquinaId: p.maquinaId || '',
        etapa: p.etapaNome || (etapa && etapa.nome) || 'Etapa não informada',
        hora: horaLocal(p.inicioPlanejado),
        ordem: Number(p.sequencia) || 99999,
        pedido: o,
        origem: 'programacao',
      });
    }
    for (const o of byId.values()) {
      // A data isolada do pedido só é exibida se já não houver programação estruturada.
      if (o.dataProgramada !== dia || comProgramacao.has(o.id)) continue;
      if (!(o.etapas || []).length)
        rows.push({
          pedidoId: o.id,
          maquinaId: '',
          etapa: 'Etapa / máquina a definir',
          hora: '',
          ordem: 99999,
          pedido: o,
          origem: 'pedido',
        });
      else
        for (const e of o.etapas)
          rows.push({
            pedidoId: o.id,
            maquinaId: e.maquinaId || '',
            etapa: e.nome || 'Etapa a definir',
            hora: '',
            ordem: Number(e.ordem) || 99999,
            pedido: o,
            origem: 'pedido',
          });
    }
    return rows.sort(
      (a, b) =>
        (a.hora || '99:99').localeCompare(b.hora || '99:99') ||
        a.ordem - b.ordem ||
        String(a.pedido.numeroOF || a.pedido.numero).localeCompare(String(b.pedido.numeroOF || b.pedido.numero), 'pt', {
          numeric: true,
        })
    );
  }
  function resumo(maquinas, apontamentos, pedidos, agenda, now = Date.now()) {
    const estados = new Map(apontamentos.filter((r) => r.ativo !== false).map((r) => [r.maquinaId, r]));
    const ofById = new Map(pedidos.map((o) => [o.id, o]));
    const cards = maquinas
      .filter((m) => m.ativo !== false)
      .map((m) => {
        const ap = estados.get(m.id) || null;
        const order = ap ? ofById.get(ap.pedidoId) : null;
        const ts = ap && Date.parse(ap.atualizadoEm || ap.inicioEm);
        const minutos = ts && Number.isFinite(ts) ? Math.max(0, Math.floor((now - ts) / 60000)) : null;
        const status = ap ? ap.status : 'SEM_REGISTRO';
        return {
          maquina: m,
          ap,
          order,
          status,
          minutos,
          antiga: minutos != null && minutos >= 30,
          agenda: agenda.filter((p) => p.maquinaId === m.id),
        };
      });
    return {
      cards,
      total: cards.length,
      produzindo: cards.filter((c) => c.status === 'PRODUZINDO').length,
      pausadas: cards.filter((c) => ['PAUSADO', 'MANUTENCAO'].includes(c.status)).length,
      semRegistro: cards.filter((c) => c.status === 'SEM_REGISTRO').length,
      programadas: agenda.length,
      semMaquina: agenda.filter((a) => !a.maquinaId),
    };
  }
  P.painel = { STATUS, LABEL, dataLocal, horaLocal, ordLabel, ativa, validarApontamento, agendaDoDia, resumo };
})();
