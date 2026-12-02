# Programação diária — PCP Embalagens

Nova tela **Programação diária**. É a primeira do menu e abre quando o sistema inicia. A tela **Produção ao Vivo** saiu do menu até a produção ter acesso ao sistema. Ela continua existindo e abre pelo endereço `#/ao-vivo`. Serve para montar a programação de cada dia, mexer nas OFs (máquina, dia e sequência) e entregar **um Excel por máquina** para cada operador.

## Como usar no dia a dia

1. **Importe a planilha de pedidos** como sempre (Importar Excel). As OFs aparecem na fila **OFs a programar**, à esquerda, em ordem de caminhão e prazo.
2. **Programe** de um destes jeitos:
   - Arraste a OF da fila e solte na coluna da máquina. Entra a etapa pendente daquele tipo de máquina.
   - Use o botão **Programar** na OF. Aparece o roteiro sugerido (riscador › flexo › coladeira, ou flexo › corte e vinco), com máquina, dia e quantidade de cada etapa para você conferir.
   - Use **Sugerir programação**. Ele distribui todas as etapas pendentes nos próximos dias úteis e só preenche o espaço livre (o que você já programou não muda).
3. **Ajuste** no quadro:
   - Arraste o cartão para outra máquina, para outro dia (solte em cima do dia, na faixa da semana) ou para cima/baixo de outro cartão. Também dá para usar os botões ↑ ↓ ◀ ▶.
   - Arrastar o cartão de volta para a fila tira a OF da programação.
   - **Editar** troca a máquina (do mesmo tipo), o dia, a quantidade, o setup e a observação para o operador, e marca a etapa como feita.
   - **Dividir** separa parte da quantidade para outra máquina ou outro dia. Exemplo: 700 impressas + 300 lisas.
4. **Marque o que foi feito.** Clique em **✓ Feito** no cartão e informe a quantidade realmente feita. Essa quantidade entra nos **Indicadores** como produção daquela máquina no dia (operação = etapa, com a OF). Se ficou faltando, o sistema já cria um cartão com o restante para o próximo dia útil. Para desfazer, abra **Editar** e desmarque "Etapa feita": o lançamento sai dos Indicadores e o cartão do restante é apagado. Tudo fica no Histórico.
5. **Excel por máquina** gera um arquivo para cada máquina que tem OF no dia, pronto para imprimir em A4 paisagem. Se o navegador perguntar, permita vários downloads.
   - O botão **⬇ Excel** no topo da coluna gera só aquela máquina.
   - **Arquivo único** gera um arquivo com uma aba por máquina.

## O que a ficha do operador traz

Sequência, horário previsto (início–fim), OF, pedido, cliente, produto com medida da chapa, etapa, quantidade, **peso (kg)**, próxima etapa (máquina e dia), caminhão/entrega e observações.

Também traz colunas em amarelo para o operador preencher (qtd feita, início real, fim real, refugo), totais e espaço para assinatura do operador e do PCP.

## Como os horários são calculados

- **Turno:** 07:30–17:48, almoço 12:00–13:30, pausas 09:00–09:10 e 15:00–15:10. Isso dá **508 min úteis** por dia.
- **Tempo de cada OF:** setup + quantidade ÷ velocidade da máquina.
- **Setup:** o padrão é **25 min em todas as máquinas**. Para mudar sem instalar uma nova versão, clique em **"setup 25 min ✎"** no topo da coluna da máquina, ou abra **Parâmetros**. Dá para mudar só uma máquina ou o padrão de todas. O valor fica gravado no sistema, entra no backup e é preservado nas próximas atualizações. Cada cartão mostra "setup X min + produção Y min", e a ficha em Excel tem a coluna **Setup (min)**. O fator de melhoria **não** reduz o setup.
- **Velocidades** (caixas/h), medidas no MDMBox de jun a nov/2026. Sobre elas é aplicado o **fator 1,2** (melhoria de 20%):

  | Máquina | Caixas/h |
  |---|---|
  | XY | 2.150 |
  | Pequena | 2.000 |
  | Antiga | 520 |
  | Riscador 1 | 1.600 |
  | Riscador 2 | 1.140 |
  | Chinês | 1.280 |
  | Coladeira | 2.290 |
  | Corte e vinco | 600 a 800, conforme o tamanho da peça (sem fator) |

- **Mesmo cliente em seguida na mesma máquina:** o setup cai para 60%.
- **Etapa seguinte da mesma OF no mesmo dia:** só começa depois que a anterior soltou o primeiro lote. Se precisar, a máquina fica em espera e o cartão mostra "espera X min".
- **Corte e vinco:** só segunda, terça e quinta. Na quarta, o operador vai para o Chinês.

## Prazo: a data da planilha é a saída do caminhão

- A data da planilha é a **previsão de saída** do produto no caminhão. A OF precisa estar **pronta no dia útil anterior**. Exemplo: sai quarta 18/11, fica pronta até terça 17/11. Se sai segunda 23/11 e sexta 20/11 é feriado, fica pronta até quinta 19/11.
- **Exceção: caminhão à tarde.** Se não der para fechar no dia anterior, aceita-se terminar **na manhã do dia da saída, até 12:00**. O horário pode ser alterado em Parâmetros, no campo "Limite da manhã". Essas OFs aparecem em **amarelo**, com o aviso "sai hoje à tarde", e o Excel do operador traz "SAI HOJE À TARDE: terminar até 12:00". Depois desse horário, a OF conta como atraso e aparece em vermelho.
- Se a data já passou, a OF vai para o próximo caminhão da rota e fica marcada como "saída vencida".
- Se a data não é dia de caminhão daquela rota, o sistema avisa, mas mantém a data da planilha.
- O painel **Prazos em risco** mostra as OFs com saída nos próximos 7 dias que:
  - ainda têm etapa sem programar;
  - terminam depois do dia em que precisam estar prontas;
  - estão sem chapa.
- **Sugerir programação** ordena as OFs pela data de pronto e tem dois modos:
  - **Preencher espaço livre**: o que já está programado não muda.
  - **Replanejar por prazo**: reorganiza tudo o que ainda não foi feito. Mantém as etapas feitas, as 📌 fixadas e as OFs sem chapa já programadas.

  No fim, mostra a lista do que não fica pronto a tempo.

## Alertas (cartão vermelho / linha laranja no Excel)

- A última etapa termina depois do dia em que a OF precisa estar pronta.
- Uma etapa anterior foi programada depois desta.
- OF sem chapa ou com pagamento pendente.
- Chapa fora do limite da flexo escolhida:

  | Flexo | Comprimento máximo | Largura |
  |---|---|---|
  | XY | 1970 | 280–840 |
  | Pequena | 1830 | 170–700 |
  | Antiga | 2190 | 360–1240 |

- A máquina passa das 17:48.

## Parâmetros

No botão **Parâmetros** você pode mudar:

- Turno e pausas.
- Fator de melhoria.
- Redução de setup quando o cliente se repete.
- Operadores, setup e velocidade de cada máquina.
- Quais máquinas aparecem no quadro.
- Caminhões da semana normal (exemplo: Seg Centro, Ter Capital, Qua Interior, Qui Capital, Sex Centro).
- Exceções de caminhão. Exemplo: Capital na quarta 18/11, Interior na quinta 19/11, nada na sexta 20/11.
- Feriados.

## Peso automático

Nenhuma OF fica sem peso. Ao abrir qualquer tela, as OFs sem peso recebem o peso automático, marcado como "automático". O peso vem, nesta ordem:

1. Do peso informado na OF (botão Peso em Pedidos). Esse sempre tem prioridade e nunca é sobrescrito.
2. Da referência de pesos por OF.
3. Do **histórico do MDMBox** da mesma OF ou do mesmo produto (área da peça × gramatura do papelão). São 1.978 OFs e 1.034 produtos, de jan a nov/2026.
4. De uma estimativa pela medida da chapa × gramatura da onda, quando o produto é novo.

Pedido incompleto: em **Pedidos** e em **Metas em toneladas**, cada OF mostra o peso do pedido, o **feito** e o que **falta**. O feito é o maior valor entre o produzido no cadastro e o finalizado no MDMBox (ACABAMENTO/EXP). As toneladas contam só o que foi feito.

## Dados

- Cada etapa programada é um registro da coleção `programacao`. Entra no backup JSON junto com o resto.
- Toda ação fica no **Histórico**: incluir, mover, editar, dividir e sugestão automática.
- Nada é apagado: retirar da programação só desativa o registro.

## Arquivos novos

- `js/services/programacao.js`: turno, rotas, roteiro, tempos e sugestão.
- `js/services/ficha-xlsx.js`: gera o Excel formatado. Não precisa do SheetJS.
- `js/modules/programacao.js`: a tela.
- `css/programacao.css`: estilos da tela.
- `js/services/peso-auto.js` + `js/data/pesos-historico.js`: peso automático.
- `testes/testes_programacao.js` (44 verificações) e `testes/testes_peso_automatico.js` (11 verificações).

Alterados (só acréscimos):

- `index.html`: carrega os arquivos novos.
- `js/app.js`: item do menu e peso automático.
- `js/core/schema.js`: formato do registro de programação.
- `js/services/metas-peso.js`: peso automático nas toneladas.
- `js/modules/metas-peso.js`: lista dos pesos automáticos e colunas feito/falta.
- `js/modules/orders.js`: colunas peso pedido/feito/falta e quantidade finalizada.

## Concluir pedidos sem cancelar (tela Pedidos)

- Cada OF em aberto tem o botão **✓ Concluir**. Você informa a quantidade feita (vem preenchida com o total do pedido) e a data. A OF fica com status **Concluído**.
- Para concluir várias de uma vez, marque as OFs na primeira coluna e clique em **✓ Concluir selecionados**. A caixa do cabeçalho marca todas as OFs da lista.
- Por padrão, a lista mostra só as OFs **em aberto**. As concluídas e as canceladas aparecem em "Todos os status" ou no filtro do status. A OF concluída tem o botão **Reabrir**, que pede um motivo.
- A OF concluída sai da fila da Programação e do painel de prazos.
- Uma nova importação da planilha não reabre uma OF concluída ou cancelada.
- Tudo fica no Histórico.

## Painel "Prazos em risco"

- O painel só abre ou fecha quando você clica. Atualizar a tela, trocar de dia ou programar uma OF não muda o estado do painel. A escolha fica gravada neste computador.
- As OFs sem chapa ou com pagamento pendente só entram no painel quando "mostrar sem chapa / pagamento" está marcado, igual à fila.

## Escolher por quais máquinas a OF passa

- O botão **Etapas / programar**, na fila, sempre mostra as 4 etapas: **Riscagem, Impressão, Corte e vinco e Colagem**. As sugeridas pela medida aparecem marcadas como "sugerida". Em cada linha:
  - **Passa**: a OF passa por essa etapa. A etapa entra no roteiro e fica pendente até ser programada.
  - **Programar**: cria o cartão agora, na máquina, no dia e com a quantidade escolhidos.
- O roteiro escolhido fica gravado na OF. Exemplo: uma divisória que também vai ser impressa e colada. Para desfazer, use **Voltar ao roteiro sugerido**.
- **Arrastar a OF da fila para uma máquina de outro tipo:** o sistema pergunta se é para adicionar essa etapa ao roteiro e programar.
- **Arrastar um cartão para uma máquina de outro tipo** (por exemplo, do riscador para uma impressora): o sistema pergunta o que fazer.
  - **➕ Adicionar etapa**: a OF passa pelas duas máquinas. O cartão original fica onde está e um novo cartão é criado.
  - **⇄ Trocar etapa**: a OF deixa de passar pela etapa antiga e o cartão muda de máquina.
- **OF já toda programada ou feita:** ela não aparece na fila, mas dá para achar digitando o número na **busca da fila**. O cartão aparece com "tudo programado" e o botão **Etapas / programar**. No cartão do quadro também há **Editar › Etapas da OF…**.
- **Ordem fixa das etapas no fluxo:** riscador › impressão › corte e vinco › colagem. O cartão mostra a posição da etapa no roteiro da OF (ex.: "Impressão 1/2").

## Horários do dia de hoje, manhã e tarde

- Etapa marcada como **✓ Feito** não ocupa mais tempo no quadro. O cartão fica apagado, com "✓ feito".
- No dia de **hoje**, as etapas que faltam são recalculadas **a partir do horário atual**. O "fim previsto" no topo de cada coluna e o aviso "passa das 17:48" passam a refletir o que realmente falta fazer.
- Cada cartão mostra se cai de **manhã**, à **tarde** ou de manhã → tarde (atravessa o almoço). Uma faixa "🍽 almoço 12:00–13:30 · tarde" separa os dois períodos na coluna. O topo da coluna mostra quantas etapas são de manhã, quantas são à tarde e quantas já foram feitas.
- A ficha em Excel também tem a faixa do almoço, e o horário de cada linha diz manhã ou tarde.
- **Sugerir programação** para hoje também começa a partir de agora.
- O quadro tem rolagem própria. A barra de rolar para o lado fica sempre visível na parte de baixo da tela, e o cabeçalho das máquinas fica fixo ao rolar para baixo.
- A fila tem a opção de ordem **OF menor → maior** / **maior → menor**. Na tela Pedidos também.

## Programação de entregas (comercial)

- Nova aba **Programação de entregas**.
- Ao marcar **✓ Feito** na **última etapa** da OF (normalmente a coladeira), o sistema mostra a opção **"Enviar para a Programação de entregas"**. Ela já vem preenchida com o dia da saída da planilha, e dá para escolher manhã ou tarde. Deixe a data vazia se for o comercial que vai decidir.
- Itens que já estavam prontos entram pelo botão **＋ Adicionar item pronto**: busque a OF, informe a quantidade e, se quiser, o dia.
- **Prontos aguardando data:** cada item já vem com a sugestão do próximo caminhão da rota do cliente. Escolha o dia e o período e clique em **Programar**.
- **Por dia:** a tela mostra o total de entregas e de toneladas, e qual caminhão de rota sai naquele dia. Avisa quando o cliente é de uma rota sem caminhão no dia escolhido. Tem o botão **⬇ Romaneio (Excel)** para o motorista conferir.
- **✓ Entregue:** registra a data da entrega e, se quiser, conclui a OF no sistema, que então sai de Pedidos em aberto. Também dá para desfazer.
- Itens com data vencida e ainda não entregues aparecem em **Atrasadas**.
- **Permissão:** área nova **Programação de entregas**, para dar "Pode alterar" a pessoa do comercial e pessoa do comercial. Quem pode alterar a Programação diária também consegue enviar itens prontos para essa aba.

## Sem duplicidade de etapa (autorização do PCP)

- **A regra:** cada etapa da OF (riscagem, impressão, corte e vinco, colagem) só pode somar a **quantidade do pedido**.
  - Dividir entre máquinas ou dias pode. Exemplo: 2.000 caixas = 1.200 no Riscador 1 + 800 no Chinês.
  - Etapa diferente pode. A mesma OF aparece no riscador, depois na impressora e depois na coladeira.
  - Depois que a etapa foi toda feita ou programada, ela **não pode entrar de novo na mesma etapa**. Isso vale para arrastar da fila, para o botão Etapas / programar, para o aumento de quantidade em Editar e para Adicionar etapa.
- **Exceção:** para repetir a etapa, o sistema pede a **autorização do PCP**: o usuário e a senha de um administrador, mais o motivo. A autorização fica no Histórico, com quem autorizou e por quê. Fora do servidor, pede só o motivo.
- **Cartões que já estão repetidos:** aparecem em vermelho, com o aviso **"etapa repetida: X de Y"**.
- **Feito com menos que o programado:** o sistema mostra quanto faltou e oferece criar o cartão do restante. Desmarque essa opção se a etapa terminou com menos caixas. Se a quantidade foi lançada errada, abra **Editar** no cartão feito e corrija a **Quantidade feita**. Se você colocar o total, o cartão do restante é apagado e os Indicadores são corrigidos.
- **Quantidade do pedido alterada** (na tela Pedidos ou pela importação da planilha): ao abrir a Programação, os cartões pendentes são ajustados à nova quantidade. O que já foi feito fica como está. Os cartões pendentes são reduzidos ou retirados, começando pelos mais tardios, para que a etapa não passe da nova quantidade. As repetições autorizadas pelo PCP não mudam. O ajuste fica no Histórico. Exemplo: um pedido de 6.500 passou para 2.500, com a riscagem já feita com 2.505. O restante de 3.995 da riscagem sai, e a impressão de 6.500 vira 2.500.


## Produção vinda do MDMBox (automática)
O que a produção lança no MDMBox entra sozinho na Programação diária e nos Indicadores.

**No MDMBox:**
1. Abra a **Consulta geral da produção**. Na aba lateral **Consulta**, deixe o período desejado e a máquina em branco (todas).
2. Vá em **Apontamentos → Consultar → Exportar**.
3. Salve na **Área de Trabalho do computador do servidor** com o nome **producao**. O MDMBox lembra a pasta e o nome; pode substituir o arquivo anterior.

Em até 1 minuto o sistema lê o arquivo (vale o mais novo que começar com "producao", na Área de Trabalho do servidor, na pasta `entrada-mdmbox` do PCP ou em `\\SERVIDOR-ERP\MDMBox\Temp\<usuário>`).

**O que acontece com cada apontamento:**
- Vai para **Produção importada**, sem repetir: a Chave origem do MDMBox identifica cada lançamento, e uma correção feita no MDMBox atualiza o registro.
- **Cartão em aberto** da mesma OF na mesma etapa (riscador, flexo, corte e vinco, coladeira): fica **✓ feito** com a quantidade do MDMBox. A máquina pode ser outra da mesma etapa (Riscador 1 em vez do Riscador principal, por exemplo).
- **Fez menos de 90%** do cartão: o restante vira cartão no próximo dia útil.
- **Cartão já marcado à mão:** passa a valer a quantidade do MDMBox, sem contar duas vezes nos Indicadores.
- **Última etapa da OF** (normalmente a coladeira): a OF vai para a **Programação de entregas** como "pronto, sem data".
- **Sem cartão:** entra nos Indicadores e aparece na barra do MDMBox como **feito fora da programação** (com aviso quando a OF não está cadastrada).
- **ACABAMENTO/EXP** (código 8) continua sendo a finalização do PCP: alimenta feito/falta em Pedidos e não conta como máquina.

A barra do MDMBox no topo da Programação mostra quando a produção foi lida e o que foi feito, e tem o botão **Ler produção agora**. Para não repetir lançamentos antigos, só entram nos Indicadores os apontamentos a partir do dia anterior ao primeiro uso.
