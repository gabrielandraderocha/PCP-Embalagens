# Estoque de chapas

Aba **Estoque de chapas**, com as telas **Estoque**, **Inventário**, **Entrada**, **Encaixe** e **Pedidos**. O saldo vem do **inventário** e das entradas e saídas lançadas aqui (o MDMBox não é mais usado para chapas). Funciona também no celular. Pelo Wi-Fi da fábrica, abra `http://192.168.0.10:8080` no navegador do celular.

## Estoque
- **Totais:** peças, lotes, lotes destinados, e área (m²) e peso estimados.
- **Filtros:** por tipo de papelão (B2E40, C2E34, BC48…) e busca por medida, fornecedor, NF ou cliente.
- **Cada lote mostra:** tipo, medida (largura × comprimento), fornecedor, quantidade, e se está **Livre no armazém** ou **Destinado** a um cliente ou OF.
- **Mostrar zerados** exibe também os lotes sem saldo.
- **Ao tocar no lote** você vê os dados, as reservas e o histórico de movimentos. Ali também ficam:
  - **Baixar do estoque**: a saída, com quantidade, OF e observação;
  - **Ajustar contagem**: para inventário ou avaria, com motivo obrigatório;
  - **Reservar para uma OF**;
  - **Excluir lote**: para quando foi lançado errado.

## Entrada
Lance a carga quando ela chega, com estes campos:
- tipo de papelão;
- fornecedor (ex.: Papelão Norte, Papelão Sul);
- largura e comprimento (mm);
- quantidade;
- NF (opcional);
- se a carga já vem destinada a um cliente ou a uma OF (`OF 3231`);
- observação.

Se a carga vier destinada a uma OF que estava "aguardando chapa", o pedido passa automaticamente para "material disponível".

## Encaixe
Escolha a OF ou informe o risco (papelão, largura e comprimento). O sistema lista os lotes do mesmo papelão que **cabem**, indicando para cada um:
- se o encaixe é **exato** ou se **cabe girando o lote**;
- a sobra na largura e no comprimento;
- quantos riscos **rende cada chapa**;
- se o lote está livre ou destinado.

Também mostra os lotes pequenos demais e quantos lotes de outros papelões ficaram de fora. O botão **Reservar para a OF** separa as chapas para aquele pedido.

O risco é calculado pela medida da caixa: (2C + 2L + 40) × (L + A). A caixa grande sai em 2 partes.

## Pedidos
Para cada OF em aberto, mostra o risco, quantas chapas precisa e a situação do estoque:
- **Reservada**;
- **Reservada em parte**;
- **Tem no estoque (livre)**;
- **Estoque cobre X de Y**;
- **Sem chapa no estoque**.

Tocar na OF abre o Encaixe.

## Integração com a Programação diária
Ao marcar **✓ Feito** na **primeira etapa** da OF (riscador ou flexo), aparece o quadro **"Chapas usadas"**:
- já traz o lote reservado para a OF, ou o que melhor encaixa;
- sugere quantas chapas usar;
- confirmando, a baixa sai do estoque e fica no histórico do lote como "pela Programação".

## Inventário (contagem do zero)
1. Em **Estoque de chapas → Inventário**, clique em **Abrir inventário**.
2. **Contar:** para cada pilha, informe papelão, fornecedor (opcional), largura, comprimento, quantidade e o local (rua/pilha). Se a pilha já está separada para uma OF, informe a OF em "Separada para uma OF?".
   - Depois de adicionar, papelão, fornecedor, medida e local continuam preenchidos: para a próxima pilha da mesma medida, é só digitar a quantidade. **Nova medida** limpa a medida.
   - Duas ou mais pessoas podem contar ao mesmo tempo (celular ou computador). A mesma medida em pilhas diferentes vai somando.
   - ✎ corrige e ✕ exclui uma linha. Durante a contagem, a tela não mostra o saldo do sistema (contagem às cegas).
3. **Conferir e fechar:** mostra, por medida, contado × sistema, a diferença e o que vai acontecer com cada lote. Dá para filtrar só as diferenças e baixar o Excel.
4. **Fechar inventário e atualizar o estoque:**
   - medida contada que já tem lote → o lote passa a ter o contado (movimento **Ajuste · Inventário** no histórico); as reservas por OF continuam, limitadas ao contado;
   - medida contada que não tem lote → lote novo (já reservado, se a OF foi informada);
   - medida que está no sistema e não foi contada → fica zerada (pode desmarcar). **Nenhum lote é apagado.**

A medida vale nos dois sentidos (1.900 × 1.250 = 1.250 × 1.900). Quando a mesma medida tem lotes de fornecedores diferentes, o vínculo é feito pelo fornecedor (PN = Papelão Norte).

Enquanto o inventário está aberto, o estoque continua valendo como antes. Se chegar carga durante a contagem, lance em **Entrada** e conte também no inventário.

**Cancelar inventário** não altera o estoque. Os inventários anteriores ficam listados na aba, com o Excel da contagem.
