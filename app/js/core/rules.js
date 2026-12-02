/* Regras de negócio puras (sem acesso a armazenamento nem a tela). */
(function () {
  const P = window.PCP;
  // Equipamento de reserva: marcado com reserva=true OU com status de reserva.
  const RES = (m) => !!m && (m.reserva === true || m.status === 'RESERVA_PARADA' || m.status === 'RESERVA_ATIVADA');
  // Classe da máquina a partir do tipo principal. 'Impressora'/'Riscador' (Bloco 1) equivalem a Flexoslotter/Riscadeira.
  const CLASSES = {
    flexoslotter: 'flexo',
    impressora: 'flexo',
    riscadeira: 'riscadeira',
    riscador: 'riscadeira',
    'corte e vinco plana': 'cvplana',
    'coladeira/dobradeira': 'coladeira',
    arqueadora: 'arqueadora',
    'coladeira manual': 'coladeira-manual',
  };
  // Operações habituais de cada classe, conforme informado pela fábrica. É só um PONTO DE PARTIDA: o usuário edita por máquina (ex.: Flexoslotter com outras operações, conforme a capacidade real).
  // Corte e Vinco Plana NÃO recebe redimensionamento por padrão (as riscadeiras também fazem esse serviço; a plana tem programação própria).
  const OPS_PADRAO = {
    flexo: ['IMPRESSAO'],
    riscadeira: ['CORTE', 'VINCO', 'REDIMENSIONAMENTO'],
    cvplana: ['CORTE_VINCO'],
    coladeira: ['COLAGEM_DOBRAGEM'],
    'coladeira-manual': ['COLAGEM_DOBRAGEM'],
    arqueadora: ['ARQUEAMENTO'],
  };
  P.rules = {
    isReserva: RES,
    // Capacidade normal = status ATIVA e NÃO ser reserva. Reserva nunca entra aqui, mesmo que o campo status seja editado para ATIVA.
    capacidadeNormal: (m) => m.status === 'ATIVA' && !RES(m),
    // Disponível para programar: máquina normal ativa, ou reserva ativada explicitamente (emergência).
    disponivelParaProgramar: (m) => (m.status === 'ATIVA' && !RES(m)) || m.status === 'RESERVA_ATIVADA',
    restante: (o) => Math.max(0, (o.qtdSolicitada || 0) - (o.qtdProduzida || 0)),
    // Alerta CALCULADO (separado do status manual): prazo vencido com saldo a produzir.
    alertaPrazo(o, hoje = P.util.today()) {
      if (['Concluído', 'Cancelado'].includes(o.status) || !o.prazoEntrega) return null;
      return o.prazoEntrega < hoje && P.rules.restante(o) > 0 ? 'Prazo vencido' : null;
    },
    // Regra de transição de status das máquinas. Retorna mensagem de erro ou null.
    // A reserva só ativa/desativa pelas ações específicas (acao + motivo obrigatório); edição comum de cadastro não pode.
    erroTransicaoMaquina(antes, depois, { acao, motivo } = {}) {
      const motivoOk = String(motivo || '').trim().length >= 3,
        d = depois.status;
      if (!antes)
        return d === 'RESERVA_ATIVADA'
          ? 'Uma máquina nova não pode ser criada como "Reserva ativada". Cadastre como Reserva / Parada e use a ação "Ativar para emergência".'
          : null;
      const a = antes.status;
      if (antes.reserva === true && depois.reserva !== true)
        return 'Equipamento de reserva não pode deixar de ser reserva por edição de campo.';
      if (a !== 'RESERVA_ATIVADA' && d === 'RESERVA_ATIVADA') {
        if (a !== 'RESERVA_PARADA') return 'Só uma reserva parada pode ser ativada para emergência.';
        if (acao !== 'reserva ativada')
          return 'A reserva só pode ser ativada pela ação "Ativar para emergência", não pela edição do cadastro.';
        if (!motivoOk) return 'Informe o motivo da ativação para emergência (obrigatório).';
      }
      if (a === 'RESERVA_ATIVADA' && d !== 'RESERVA_ATIVADA') {
        if (d !== 'RESERVA_PARADA' || acao !== 'voltou para reserva')
          return 'A reserva ativada só volta pela ação "Voltar para reserva".';
        if (!motivoOk) return 'Informe o motivo (obrigatório).';
      }
      if (RES(antes) && d === 'ATIVA')
        return 'Equipamento de reserva não entra na capacidade normal por edição de campo.';
      return null;
    },
    // ---- Bloco 2 · Etapa A ----
    classeDoTipo: (t) => CLASSES[P.util.norm(t)] || 'outro',
    classeMaquina: (m) => P.rules.classeDoTipo(m && m.tipo),
    operacoesPadrao: (classe) => (OPS_PADRAO[classe] || []).slice(),
    // Chapas por caixa: valor manual se informado; senão o padrão do tipo (padrão 1, duas bandas 2). Tipo especial/não informado: null (não presume).
    chapasPorCaixa(o) {
      if (typeof o.chapasPorCaixa === 'number' && o.chapasPorCaixa > 0) return o.chapasPorCaixa;
      return { PADRAO: 1, DUAS_BANDAS: 2 }[o.tipoFabricacao] ?? null;
    },
    // Total de chapas = caixas × chapas por caixa (arredondado para cima) + adicionais. null = não dá para calcular sem inventar.
    totalChapas(o) {
      const c = P.rules.chapasPorCaixa(o);
      if (c == null || !(o.qtdSolicitada > 0)) return null;
      return (
        Math.ceil(o.qtdSolicitada * c) +
        (typeof o.chapasAdicionais === 'number' && o.chapasAdicionais > 0 ? o.chapasAdicionais : 0)
      );
    },
    // Compara chapa original x final SEM presumir que a chapa pode girar. Não considera margens de corte (não cadastradas).
    viabilidadeCorte(orig, fin) {
      const ok = (v) => typeof v === 'number' && isFinite(v) && v > 0;
      if (!orig || !fin || !ok(orig.largura) || !ok(orig.comprimento) || !ok(fin.largura) || !ok(fin.comprimento))
        return { status: 'incompleto', msg: 'Informe largura e comprimento, originais e finais.' };
      const L = orig.largura,
        C = orig.comprimento,
        l = fin.largura,
        c = fin.comprimento;
      if (l === L && c === C) return { status: 'padrao', redLargura: 0, redComprimento: 0, msg: 'CHAPA PADRÃO — OK' };
      if (l <= L && c <= C)
        return { status: 'reducao', redLargura: L - l, redComprimento: C - c, msg: 'REDIMENSIONAMENTO NECESSÁRIO' };
      if (l <= C && c <= L)
        return {
          status: 'pendente',
          msg: 'A dimensão final só cabe girando a chapa em 90°. Girar depende do processo: validação manual necessária.',
        };
      return {
        status: 'impossivel',
        msg: 'A dimensão final é maior que a chapa original (mesmo girando 90°): não pode ser obtida por corte. Escolha outra chapa ou outra solução.',
      };
    },
    slug: (s) =>
      P.util
        .norm(s)
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, ''),
  };
})();
