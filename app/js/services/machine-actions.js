/* Ações específicas da coladeira reserva. São o ÚNICO caminho para ativar/desativar a reserva (motivo obrigatório, registrado no histórico). */
(function () {
  const P = window.PCP,
    repo = P.repo('maquinas');
  async function mudar(id, status, acao, motivo) {
    const m = await repo.get(id);
    if (!m) throw new Error('Máquina não encontrada.');
    return repo.update(id, { status }, { acao, motivo: String(motivo || '').trim() }); // a regra é validada em repo (guard)
  }
  P.machineActions = {
    ativarReserva: (id, motivo) => mudar(id, 'RESERVA_ATIVADA', 'reserva ativada', motivo),
    voltarReserva: (id, motivo) => mudar(id, 'RESERVA_PARADA', 'voltou para reserva', motivo),
  };
})();
