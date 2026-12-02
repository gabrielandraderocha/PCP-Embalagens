/* Migrações de dados: sempre ADITIVAS (acrescentam campos que faltam) e idempotentes. Nunca apagam, renomeiam nem mesclam registros. */
(function () {
  const P = window.PCP,
    PRINTER_KEYS = ['larguraTotalMm', 'larguraUtilMm', 'puxadaMinMm', 'puxadaMaxMm'];

  // Bloco 1: dados salvos antes da correção da reserva não têm o marcador "reserva": deriva do status (sem inventar nada).
  async function reservaMarker() {
    const a = await P.storage.load('maquinas');
    let ch = false;
    a.forEach((m) => {
      if (m.reserva === undefined) {
        m.reserva = m.status === 'RESERVA_PARADA' || m.status === 'RESERVA_ATIVADA';
        ch = true;
      }
    });
    if (ch) await P.storage.save('maquinas', a);
  }

  // Bloco 2 · Etapa A.
  //  - Máquinas: "operações disponíveis" = operações habituais do tipo (sugestão a confirmar) e parâmetros de impressora vazios (null = não informado).
  //  - Pedidos: prazo original = prazo vigente no momento da migração (a data original anterior não existia no Bloco 1).
  // Campos novos do pedido (tipo de fabricação, chapas, bandas, preparação) ficam ausentes/vazios = "não informado". Nada é presumido.
  async function bloco2A() {
    const maq = await P.storage.load('maquinas'),
      ped = await P.storage.load('pedidos');
    let nm = 0,
      np = 0;
    maq.forEach((m) => {
      let ch = false;
      if (m.operacoes === undefined) {
        m.operacoes = P.rules.operacoesPadrao(P.rules.classeMaquina(m));
        ch = true;
      }
      if (P.rules.classeMaquina(m) === 'flexo')
        PRINTER_KEYS.forEach((k) => {
          if (m[k] === undefined) {
            m[k] = null;
            ch = true;
          }
        });
      if (ch) nm++;
    });
    ped.forEach((o) => {
      let ch = false;
      if (!o.prazoOriginal && o.prazoEntrega) {
        o.prazoOriginal = o.prazoEntrega;
        ch = true;
      }
      if (o.qtdChapasTotal === undefined) {
        o.qtdChapasTotal = P.rules.totalChapas(o);
        ch = true;
      }
      if (ch) np++;
    });
    if (nm) await P.storage.save('maquinas', maq);
    if (np) await P.storage.save('pedidos', ped);
    if (nm || np)
      await P.history.log({
        entidade: 'config',
        registroId: 'cfg_migracao_b2a',
        rotulo: 'Migração Bloco 2 — Etapa A',
        acao: 'migração de dados',
        motivo: `Campos novos acrescentados sem apagar nada: ${nm} máquina(s) (operações habituais do tipo — confirmar — e parâmetros de impressora vazios) e ${np} pedido(s) (prazo original = prazo vigente na migração).`,
      });
    return { maquinas: nm, pedidos: np };
  }

  // Ajustes finais da Etapa A (aprovados pelo usuário). Aditivo e idempotente:
  //  1) Arqueadora CINTAPACK entra no cadastro se ainda não existir nenhuma arqueadora (inclusive inativa: não recria o que o usuário inativou).
  //     Sem modelo, sem capacidade, sem parâmetros: só o que foi informado (tipo, marca e a operação Arqueamento).
  //  2) Riscadeiras que ainda têm EXATAMENTE a sugestão automática anterior (corte, vinco, corte e vinco, redimensionamento) passam à lista
  //     definida pela fábrica (corte, vinco, redimensionamento). Quem já editou as operações não é tocado.
  const OLD_RISC = ['CORTE', 'VINCO', 'CORTE_VINCO', 'REDIMENSIONAMENTO'];
  async function bloco2AFinal() {
    const repo = P.repo('maquinas'),
      todas = await P.storage.load('maquinas'),
      out = { arqueadora: 0, riscadeiras: 0 };
    if (!todas.some((m) => P.rules.classeMaquina(m) === 'arqueadora')) {
      const d = P.relacao.novaMaquina('arqueadora', todas);
      await repo.create(
        {
          ...d,
          id: 'maq_' + d.codigo.toLowerCase().replace(/[^a-z0-9]/g, ''),
          obs: 'Arqueadora semiautomática da relação oficial da fábrica. Modelo, capacidade e parâmetros ainda não informados.',
        },
        { motivo: 'Inclusão no cadastro oficial (Etapa A — ajustes finais)' }
      );
      out.arqueadora = 1;
    }
    for (const m of await repo.list()) {
      if (P.rules.classeMaquina(m) === 'riscadeira' && JSON.stringify(m.operacoes) === JSON.stringify(OLD_RISC)) {
        await repo.update(
          m.id,
          { operacoes: P.rules.operacoesPadrao('riscadeira') },
          {
            motivo:
              'Operações das riscadeiras conforme a fábrica: corte, vinco e redimensionamento (Etapa A — ajustes finais)',
          }
        );
        out.riscadeiras++;
      }
    }
    return out;
  }

  P.migrations = {
    async run() {
      await reservaMarker();
      const a = await bloco2A();
      const b = await bloco2AFinal();
      return { ...a, ...b };
    },
  };
})();
