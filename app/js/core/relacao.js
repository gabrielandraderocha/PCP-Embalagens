/* Relação oficial dos 9 equipamentos PRINCIPAIS da Embalagens Modelo e conferência com o cadastro. Funções puras: NÃO gravam nada.
   A coladeira manual (reserva) é equipamento AUXILIAR: fica cadastrada, mantém as regras de reserva do Bloco 1 e NÃO entra na contagem das 9. */
(function () {
  const P = window.PCP,
    { norm } = P.util;
  const RELACAO = [
    { classe: 'cvplana', qtd: 1, rotulo: 'Corte e Vinco Plana' },
    { classe: 'flexo', qtd: 3, rotulo: 'Flexoslotter (2 + a FLEXO XY, que é uma das 3)' },
    { classe: 'coladeira', qtd: 1, rotulo: 'Coladeira e Dobradeira Automática (MaxCola 2400)' },
    {
      classe: 'riscadeira',
      qtd: 3,
      rotulo: 'Riscadeiras (2 + a riscadeira/vincadora de lâmina fina chinesa, que é uma das 3)',
    },
    { classe: 'arqueadora', qtd: 1, rotulo: 'Arqueadora semiautomática CINTAPACK' },
  ];
  const TOTAL = RELACAO.reduce((s, r) => s + r.qtd, 0); // 9 principais
  // Reconhecimento por texto (marca/modelo/nome/código/obs). Só informa; nunca altera o cadastro.
  const IDENT = [
    { classe: 'flexo', rotulo: 'Flexoslotter nova FLEXOMAQ XY', re: /flexomaq|flexo xy/ },
    { classe: 'coladeira', rotulo: 'MaxCola 2400', re: /maxcola|max cola/ },
    { classe: 'riscadeira', rotulo: 'Riscadeira e Vincadora de lâmina fina', re: /lamina fina|chines/ },
    { classe: 'arqueadora', rotulo: 'Arqueadora CINTAPACK', re: /cintapack/ },
  ];
  const txt = (m) => norm([m.nome, m.marca, m.modelo, m.codigo, m.obs].join(' '));
  function comparar(machines) {
    const ativas = machines.filter((m) => m.ativo !== false),
      cls = (m) => P.rules.classeMaquina(m);
    const auxiliares = ativas.filter(P.rules.isReserva),
      list = ativas.filter((m) => !P.rules.isReserva(m)),
      por = (c) => list.filter((m) => cls(m) === c);
    const itens = RELACAO.map((r) => {
      const f = por(r.classe);
      return {
        classe: r.classe,
        rotulo: r.rotulo,
        esperado: r.qtd,
        encontrado: f.length,
        codigos: f.map((m) => m.codigo),
        situacao: f.length === r.qtd ? 'ok' : f.length < r.qtd ? 'falta' : 'sobra',
      };
    });
    const fora = list.filter((m) => !RELACAO.some((r) => r.classe === cls(m)));
    const ident = IDENT.map((i) => {
      const m = por(i.classe).find((x) => i.re.test(txt(x)));
      return { rotulo: i.rotulo, ok: !!m, codigo: m ? m.codigo : null };
    });
    return {
      total: TOTAL,
      principais: list.length,
      auxiliares,
      fora,
      itens,
      ident,
      conforme: itens.every((i) => i.situacao === 'ok') && !fora.length,
    };
  }
  // Dados para CADASTRAR uma máquina faltante (só é gravada depois da confirmação do usuário). Não altera nenhuma existente.
  const PREFIXO = { cvplana: 'CV', flexo: 'IMP', coladeira: 'COL', riscadeira: 'RISC', arqueadora: 'ARQ' };
  const NOME = {
    cvplana: 'Corte e Vinco Plana',
    flexo: 'Flexoslotter',
    coladeira: 'Coladeira/Dobradeira automática',
    riscadeira: 'Riscadeira',
    arqueadora: 'Arqueadora semiautomática CINTAPACK',
  };
  const TIPO = {
    cvplana: 'Corte e Vinco Plana',
    flexo: 'Flexoslotter',
    coladeira: 'Coladeira/Dobradeira',
    riscadeira: 'Riscadeira',
    arqueadora: 'Arqueadora',
  };
  function novaMaquina(classe, machines) {
    const p = PREFIXO[classe],
      usados = machines.map((m) => String(m.codigo || '').toUpperCase());
    let n = 1;
    while (usados.includes(`${p}-${String(n).padStart(2, '0')}`)) n++;
    const num = classe === 'flexo' || classe === 'riscadeira' ? ` ${n}` : '';
    return {
      codigo: `${p}-${String(n).padStart(2, '0')}`,
      nome: NOME[classe] + num,
      tipo: TIPO[classe],
      status: 'ATIVA',
      reserva: false,
      marca: classe === 'arqueadora' ? 'CINTAPACK' : '',
      modelo: '',
      operacoes: P.rules.operacoesPadrao(classe),
      obs: 'Cadastrada pela conferência com a relação oficial, com confirmação do usuário.',
    };
  }
  P.relacao = { RELACAO, TOTAL, comparar, novaMaquina };
})();
