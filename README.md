# VectorOS — uso local

Execute `python serve-local.py` nesta pasta e abra http://127.0.0.1:8765. O servidor escuta somente no próprio computador e entrega apenas os quatro arquivos da interface. Use sempre a mesma porta e navegador: o armazenamento muda conforme o endereço, porta e navegador. Os dados ficam no navegador, sem criptografia ou sincronização. Exporte um backup regularmente e transfira-o manualmente para outros dispositivos.

Em Hoje, crie tarefas, escolha até três prioridades e use Importar JSON para visualizar e mesclar registros. Mesclar preserva registros com IDs existentes e valores locais de histórico em conflito; restaurar substitui os dados do aplicativo. Antes de alterar os dados, o navegador baixa um backup anterior: confira se o download foi salvo. Não use arquivos de fonte desconhecida e mantenha backups independentes.

O histórico de protótipos e o histórico Git contêm dados anteriores e não foram liberados para publicação. O `.gitignore` não protege arquivos já rastreados. Não publique a raiz do repositório. Para preparar uma pasta pública isolada, execute `python build-public.py CAMINHO_NOVO_FORA_DO_REPOSITORIO`; ela conterá somente `index.html`, `styles.css`, `app.js` e `today.js`. Confira seu conteúdo e as configurações de hospedagem antes de publicar. A existência de uma pasta preparada não autoriza publicação nem elimina dados já expostos em histórico remoto.

## Inicialização com Docker no Windows

Dê dois cliques em `Iniciar VectorOS.bat`. Para abrir pela área de trabalho, use um atalho para esse arquivo. Feche o servidor Python anterior se ele ainda estiver usando a porta 8765. O inicializador aguarda o Docker e verifica o serviço antes de abrir o VectorOS no navegador padrão.

Antes de trocar de servidor, exporte um JSON pela interface **Hoje** e guarde o arquivo em uma pasta local. Abra o calendário no mesmo navegador e perfil, em `http://127.0.0.1:8765`, para continuar usando os dados existentes. Se antes você abria por outro endereço ou como arquivo HTML, exporte nesse endereço original e importe o JSON na nova instalação. O contêiner serve a interface e os dados continuam no navegador.

## Banco local e cópias de segurança

A interface continua lendo os dados do navegador. O SQLite recebe uma cópia do JSON exportado em **Hoje → Dados e transferência**. O comando abaixo importa o arquivo que você indicar. Execute na pasta do projeto, com o calendário iniciado, e substitua o caminho pelo do seu backup.

```powershell
cmd /c 'docker compose exec -T calendario python vectoros_db.py import < "C:\caminho\backup-vectoros.json"'
```

Para recuperar a última cópia importada em um novo JSON, use um caminho de saída que ainda não exista. Depois, abra o arquivo no importador da tela **Hoje** para revisar os dados e escolher entre mesclar e restaurar.

```powershell
cmd /c 'docker compose exec -T calendario python vectoros_db.py export > "C:\caminho\backup-recuperado.json"'
```

O volume `calendario-produtividade_calendar-data` preserva o banco quando o contêiner é recriado. Os nomes técnicos no Compose foram mantidos para que o VectorOS continue usando esse volume. Depois da importação e a cada 24 horas enquanto o servidor roda, o SQLite salva uma cópia por dia no próprio volume. Guarde também o JSON em uma pasta pessoal fora do volume para ter uma cópia independente.

## Uso offline no computador

O navegador pode instalar o calendário pelo próprio menu de aplicativos. Abra o calendário pelo menos uma vez com o servidor disponível para salvar a interface. O aplicativo continua usando o armazenamento do navegador. Abra sempre pelo mesmo endereço e perfil para encontrar os dados locais.

### Cópia atualizada enquanto você usa o calendário

Na sua instalação Docker, abra **Hoje → Dados e transferência** e marque **Manter uma cópia atualizada no Docker** no navegador e perfil que você usa diariamente. A primeira cópia é imediata. Ao alterar os dados, deixe o calendário aberto até aparecer **Cópia local atualizada**. Use essa opção em um perfil por instalação.

Se precisar recuperar os dados, use **Baixar cópia do Docker** e depois **Importar JSON**. Revise a prévia antes de mesclar ou restaurar. O Docker mantém a última cópia automática e o servidor inclui essa cópia no backup diário. A importação manual pelo terminal continua disponível.

## Base da sincronização por item

O servidor local tem uma API experimental em `/api/local-items`. O calendário usa essa API ao ativar a sincronização de itens. O registro de tarefas, eventos e compromissos fica separado da cópia automática completa.

Envie um POST JSON com `operationId` único, `itemId`, `baseRevision` e `item`. Para incluir um item novo, use a revisão zero. Para editar ou excluir, informe a última revisão conhecida. Uma exclusão envia `item: null` e fica registrada para os demais clientes. Em caso de conflito, o servidor devolve 409 com a revisão atual. Reenvie uma operação já aceita com o mesmo identificador e conteúdo para recuperar a confirmação original. Um GET com `after` retorna as alterações após esse cursor, até 100 por página.

As duas chamadas exigem o cabeçalho `X-Calendar-Local: 1` e o endereço local. O acesso atual é restrito ao próprio computador.

### Sincronização de itens no computador

Em **Hoje → Dados e transferência**, marque **Sincronizar itens com o Docker local**. O calendário registra novas inclusões, edições e exclusões no SQLite e consulta as alterações gravadas no servidor. Para migrar os itens que já estavam no navegador, clique em **Enviar itens existentes ao Docker** e confirme. A cópia automática completa continua disponível para proteger também os outros dados.

O IndexedDB guarda alterações pendentes até a confirmação do servidor. Se houver conflito, escolha **Manter minhas alterações** para reenviar ou **Usar versão do banco** para substituir o item local após confirmar. Nesta versão, use um perfil e uma aba por vez. A instalação ainda fica restrita ao próprio computador.
## Acesso pelo celular na rede local

1. No Windows, descubra o IPv4 privado do computador na mesma rede Wi-Fi que o celular. Na pasta do calendário, execute `powershell -ExecutionPolicy Bypass -File configurar-rede.ps1 -Endereco 192.168.1.100`, substituindo o IP pelo endereço do computador. O script usa o OpenSSL do Git para Windows e gera os arquivos dentro de `lan-local`, ignorada pelo Git.
2. Transfira **somente** `lan-local\autoridade.cer` ao celular e instale-o como autoridade confiável para sites. Mantenha a chave da autoridade, a chave do servidor e a senha no computador. No celular, pode ser necessário habilitar a confiança no certificado também nas configurações do sistema.
3. Crie um arquivo vazio `lan-local\ativado` e execute `Iniciar VectorOS.bat`. No celular, abra `https://IP-DO-COMPUTADOR:8443`. Entre com o usuário `calendario` e a senha em `lan-local\senha.txt`. Se houver aviso de certificado, confira o endereço e a instalação da autoridade. Para desligar o acesso, renomeie o arquivo de ativação e execute o inicializador novamente.
4. No computador, em **Hoje → Dados e transferência**, ative **Sincronizar itens com o Docker local** e use **Enviar itens existentes ao Docker** se quiser migrar os itens já cadastrados. No celular, ative a sincronização no mesmo menu e espere a confirmação. Use uma aba por endereço. O acesso pelo Wi-Fi compartilha tarefas, eventos e compromissos. Cronograma de estudos, hábitos, preferências e status do acompanhamento continuam específicos de cada navegador e integram o backup completo do computador.

O endereço HTTPS guarda para uso offline as tarefas abertas e os itens datados de 7 dias atrás a 30 dias à frente. Alterações pendentes ficam no IndexedDB até a confirmação do servidor, mesmo que estejam fora desse intervalo. Para consultar a lista completa de itens existentes no banco, use **Baixar histórico de itens do Docker** com o servidor acessível.
