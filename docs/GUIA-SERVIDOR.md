# PCP Embalagens na rede interna (com login e permissões)

Um computador da fábrica fica sendo o **servidor**. Os dados ficam guardados nele, e todo mundo abre o sistema pelo navegador, no mesmo endereço. Não precisa de internet, e não precisa instalar nada no servidor: usa o PowerShell, que já vem no Windows 10 e 11.

## Conteúdo da pasta

| Arquivo | Para que serve |
|---|---|
| `INICIAR-SERVIDOR.bat` | Liga o servidor. A janela precisa ficar aberta, pode ser minimizada. |
| `LIBERAR-NA-REDE (executar como administrador).bat` | Libera a porta 8080 no firewall do Windows. Só precisa rodar uma vez. |
| `INICIAR-JUNTO-COM-O-WINDOWS.bat` | Faz o servidor abrir sozinho quando o computador liga. |
| `INICIAR-SERVIDOR-PYTHON (alternativa).bat` | Mesmo servidor, para computador que tenha Python instalado. |
| `app\` | O sistema. Numa atualização, só esta pasta é trocada. |
| `dados\` | Os dados de todos os usuários e as senhas (criptografadas). **Não apague.** |
| `backups\` | Cópia automática da pasta `dados` todo dia, guardada por 30 dias. |

## Instalação (uma vez)

1. **Traga seus dados.** No computador onde você usa o sistema hoje (aberto pelo arquivo), vá em **Sistema › Baixar backup** e guarde o arquivo `.json`.
2. **Escolha o servidor.** Use um computador que fique ligado o expediente todo. Copie a pasta `PCP-Embalagens Modelo-Servidor` para `C:\PCP-Embalagens Modelo-Servidor`. Evite a Área de Trabalho e a pasta Downloads, porque podem estar sincronizadas com o OneDrive.
3. **Libere a rede.** Clique com o botão direito em `LIBERAR-NA-REDE (executar como administrador).bat` e escolha *Executar como administrador*. Se você não tiver a senha de administrador, peça ao TI.
4. **Ligue o servidor.** Dê dois cliques em `INICIAR-SERVIDOR.bat`. A janela mostra dois endereços:
   - `Neste computador: http://localhost:8080`
   - `Nos outros computadores: http://SEU-IP:8080`, em amarelo.

   O número do IP é do seu computador (exemplo: `192.168.0.10`). Também dá para ver pelo comando `ipconfig`, na linha "Endereço IPv4".
5. **Crie o administrador.** No navegador do servidor, abra `http://localhost:8080`. No primeiro acesso aparece **Criar o administrador**. Esse é o seu usuário, com acesso total.
6. **Restaure seus dados.** Vá em **Sistema › Restaurar backup** e escolha o arquivo do passo 1.
7. **Crie os usuários.** No menu **Usuários**, crie cada pessoa com uma senha provisória e escolha as permissões. No primeiro acesso, a pessoa é obrigada a trocar a senha provisória.
8. **Nos outros computadores**, abra o endereço "Nos outros computadores" no Chrome ou no Edge e salve nos favoritos.
9. *(Opcional)* Rode `INICIAR-JUNTO-COM-O-WINDOWS.bat` para o servidor ligar sozinho. Configure também a energia do computador para **não suspender**.

> **IP fixo:** peça ao TI para reservar o IP do servidor no roteador. Se o IP mudar, o endereço muda junto e os favoritos param de funcionar.

## Permissões

Em **Usuários**, cada pessoa recebe, para cada área, um destes níveis:

- **Não vê**: a tela some do menu.
- **Só visualiza**: vê as telas e baixa o Excel, mas não encontra os botões de alterar. Mesmo que tente, o servidor recusa a gravação.
- **Pode alterar**.

As áreas são:

| Área | Telas |
|---|---|
| Programação diária | Programação: inclui marcar etapa feita e escolher as etapas da OF |
| Pedidos e importação da planilha | Pedidos, Importar Excel |
| Produção, indicadores e metas | Indicadores, Produção importada, Metas em toneladas |
| Prontos / Saídas | Prontos / Saídas |
| Máquinas | Máquinas |
| Programação de entregas | Programação de entregas (comercial) |
| Estoque de chapas | Estoque de chapas (armazém) |

- **Exportar Excel** e **Histórico** são só de consulta e ficam abertos a todos que estão logados.
- **Sistema** (backup e restauração) e **Usuários** são só do administrador.
- **Usuário novo** começa com tudo em "Só visualiza". Você libera o que cada um pode alterar.
- **Desativar um usuário** impede que ele entre. O histórico dele é mantido.
- **Esqueceu a senha:** o administrador clica em **Nova senha** e define uma senha provisória.
- O **Histórico** registra o nome de quem fez cada alteração.

**Limite conhecido:** para marcar etapa feita e gravar o roteiro da OF, quem tem "Pode alterar" na Programação também consegue gravar pedidos e lançamentos de produção. Isso acontece pela própria tela de Programação. Nas telas Pedidos e Indicadores ele continua só visualizando, se for essa a permissão dele.

## MDMBox (estoque de chapas e produção)
O servidor procura as exportações do MDMBox e entrega a mais nova de cada uma para o sistema:
- **Chapas:** `ConsChpOC.xls` (Estoque → Chapas → Consulta chapas / OC → Exportar Excel).
- **Produção:** qualquer arquivo que comece com `producao` (Consulta geral da produção → Apontamentos → Exportar).

Onde ele procura: `\\SERVIDOR-ERP\MDMBox\Temp` e a subpasta de cada usuário, a **Área de Trabalho** deste computador e a pasta **entrada-mdmbox** (criada ao lado de `dados`).

A leitura acontece no navegador de quem está com o sistema aberto e tem permissão (o computador do PCP já basta). O computador do servidor precisa enxergar essa pasta da rede (o mesmo acesso que o MDMBox já usa).

Se a pasta mudar, crie `servidor\mdmbox.json` com:
```
{ "pastaTemp": "\\\\SERVIDOR-ERP\\MDMBox\\Temp", "arquivo": "ConsChpOC.xls" }
```

## Duas pessoas ao mesmo tempo

- Se duas pessoas gravarem a mesma informação no mesmo instante, a segunda recebe o aviso "Outra pessoa alterou estes dados", a tela é atualizada e ela refaz a ação. Nada é sobrescrito sem aviso.
- Quando outra pessoa altera alguma coisa, aparece um aviso no canto da tela com o botão **Atualizar a tela**. O sistema não atualiza sozinho para não atrapalhar quem está programando.

## Atualizar o sistema (quando eu mandar versão nova)

1. Feche a janela do servidor.
2. Apague as pastas `app` e `servidor` e coloque as novas no lugar. Faça o mesmo com os arquivos `.bat`, se vierem novos. **Não mexa em `dados` nem em `backups`.**
3. Ligue o servidor de novo.
4. Nos outros computadores, basta atualizar a página (F5).

## Segurança e cuidados

- As senhas ficam guardadas com hash PBKDF2-SHA256 e "sal": nem o administrador consegue ler as senhas.
- Depois de 5 senhas erradas, o computador fica 5 minutos sem conseguir entrar.
- O acesso dura 12 horas sem uso. Depois disso, é preciso entrar de novo. O acesso também cai quando o servidor é reiniciado.
- O servidor só funciona na rede interna. **Não** libere a porta 8080 no roteador para a internet.
- Uma vez por semana, copie a pasta `dados` (ou a mais recente de `backups`) para um pendrive ou para a nuvem.
- Se o servidor estiver desligado, ninguém acessa. O arquivo `index.html` aberto direto pelo arquivo continua funcionando no modo local antigo, mas com dados separados dos do servidor.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Nos outros computadores a página não abre | Confira se a janela do servidor está aberta e se rodou o `LIBERAR-NA-REDE`. Teste o endereço no próprio servidor. Os computadores precisam estar na mesma rede. |
| "O servidor JÁ ESTÁ LIGADO em outra janela" | Está tudo certo: o servidor já está ligado em outra janela. Procure-a na barra de tarefas. |
| "Não consegui abrir a porta 8080" | Outro programa usa essa porta. Troque `8080` por `8081` no `INICIAR-SERVIDOR.bat` e no `LIBERAR-NA-REDE`. |
| A janela do servidor fecha com erro | Tire uma foto da mensagem e me envie. Enquanto isso, se o computador tiver Python, use `INICIAR-SERVIDOR-PYTHON (alternativa).bat`. Os dados são os mesmos. |
