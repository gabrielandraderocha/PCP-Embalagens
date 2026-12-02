# 🏭 PCP Embalagens

Sistema de Planejamento e Controle da Produção (PCP) para uma fábrica de caixas de papelão ondulado.

Programação diária por máquina, prazos de entrega, indicadores, estoque e inventário de chapas, entregas e acesso multiusuário na rede da fábrica, tudo no navegador, sem instalar nada.

🔗 **Demonstração:** https://gabrielandraderocha.github.io/PCP-Embalagens/ (dados fictícios, salvos só no seu navegador)

![Programação diária](docs/img/programacao.png)

## 📖 Objetivo

A programação da produção era feita em planilhas: cada máquina numa aba, prazos conferidos à mão e peso dos pedidos calculado caso a caso. Com uma meta de toneladas por mês, o PCP precisava saber **o que produzir, em qual máquina, em que ordem e até quando**, e enxergar os gargalos antes que virassem atraso na entrega.

## ✨ Funcionalidades

- **Programação diária:** quadro por máquina com arrastar e soltar. Calcula início e fim de cada OF pelo turno (almoço e pausas descontados), setup, velocidade da máquina e tamanho da peça. Mostra manhã/tarde e avisa quando passa do turno. Gera a planilha Excel de cada operador.
- **Prazos inteligentes:** a data do pedido é a saída do caminhão, então a produção precisa estar pronta no dia útil anterior. Considera os dias de caminhão de cada rota, feriados e exceções, e lista as OFs com prazo em risco.
- **Etapas:** roteiro automático pela descrição (riscador → flexo → corte e vinco → coladeira), com escolha manual. Bloqueia a mesma etapa duas vezes na OF (repetir só com senha do PCP).
- **✓ Feito:** lança a produção nos indicadores, cria o cartão do restante quando a OF foi parcial e manda a OF para as entregas ao terminar a última etapa.
- **Pedidos:** importação da planilha, peso automático por OF, feito/falta em kg e conclusão sem cancelar.
- **Indicadores:** produção por máquina, dia, semana e mês, comparada com o período anterior e com a meta diária.
- **Programação de entregas:** itens prontos, programação por dia e período, peso por caminhão e romaneio em Excel.
- **Estoque de chapas:** saldo por papelão e medida, reservas por OF e encaixe (qual chapa atende a OF e quanto rende).
- **Inventário:** contagem pelo celular, com várias pessoas ao mesmo tempo. No fechamento, cada medida contada é vinculada ao estoque existente, sem apagar nada.
- **Integração com ERP:** lê as exportações do ERP da fábrica e marca sozinho o que a produção já fez.
- **Multiusuário:** servidor na rede interna com login, senha e permissão por área (não vê, só visualiza ou pode alterar).

## 🖼️ Telas

| Indicadores | Estoque de chapas |
|---|---|
| ![Indicadores](docs/img/indicadores.png) | ![Estoque de chapas](docs/img/estoque-chapas.png) |

| Inventário | Programação de entregas |
|---|---|
| ![Inventário](docs/img/inventario-conferir.png) | ![Entregas](docs/img/entregas.png) |

<p align="center"><img src="docs/img/celular-programacao.png" alt="Versão para celular" width="260"></p>

## 🚀 Tecnologias

- HTML5
- CSS3
- JavaScript (sem framework)
- PowerShell (servidor da rede interna, já vem no Windows)
- Python (versão alternativa do servidor)
- Node.js (testes automáticos)

Outros pontos:

- Senhas com PBKDF2-SHA256, sessão em cookie HttpOnly e proteção contra CSRF
- Controle quando duas pessoas gravam ao mesmo tempo e backup diário automático
- Gerador próprio de planilhas Excel (.xlsx) com formatação
- Mais de 300 verificações automáticas

## 📁 Estrutura

```
PCP-Embalagens/
│
├── index.html              abre a demonstração
├── app/
│   ├── index.html          o sistema
│   ├── painel.html         painel só de consulta
│   ├── css/
│   ├── js/
│   │   ├── core/           utilitários e regras gerais
│   │   ├── services/       regras de negócio
│   │   ├── modules/        telas
│   │   ├── data/           dados de referência (fictícios)
│   │   └── demo.js         modo demonstração
│   ├── testes/
│   └── templates/
├── servidor/
│   ├── servidor.ps1
│   └── servidor.py
├── docs/
│   └── img/
└── INICIAR-SERVIDOR.bat
```

## ▶️ Como executar

**Demonstração:**

```bash
python -m http.server 8000
```

Depois abra `http://localhost:8000/app/index.html?demo=1`.

**Em um computador:** abra `app/index.html` no Chrome ou Edge. Os dados ficam salvos no navegador.

**Na rede da fábrica:** no Windows, dê dois cliques em `INICIAR-SERVIDOR.bat` e acesse `http://IP-DO-COMPUTADOR:8080` nos outros computadores e celulares. Veja o [guia do servidor](docs/GUIA-SERVIDOR.md).

## 🧪 Testes

```bash
node app/testes/rodar-todos.js
```

## 📚 Guias

- [Programação diária](docs/GUIA-PROGRAMACAO.md)
- [Estoque e inventário de chapas](docs/GUIA-ESTOQUE-CHAPAS.md)
- [Servidor da rede interna](docs/GUIA-SERVIDOR.md)

## 📝 Observações

Projeto criado para uso real no PCP de uma fábrica de embalagens. As regras de negócio foram definidas e testadas no dia a dia da produção.

Todos os dados deste repositório são fictícios: clientes, pedidos, pesos, estoque, cidades e nomes foram trocados.

## 👨‍💻 Autor

Gabriel Andrade Rocha
