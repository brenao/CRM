# CRM Rosset

CRM B2B próprio, com carteira por representante, região por gerente e visão Brasil para a diretora. Esta versão cobre as Sprints 0 a 9 do plano.

## O que já funciona

| Sprint | Entrega |
|---|---|
| 0 | Login com segundo fator, 7 perfis, regras de acesso no banco, dados de exemplo, registro de erros e verificação automática no GitHub |
| 1 | Clientes (CNPJ com letras), contatos com consentimento, grupo econômico, regiões, transferência de carteira e importação de clientes com conferência |
| 2 | Artigos, tabelas de preço com validade, proposta em PDF, pedido, aprovação de desconto em dois níveis, cancelamento com motivo e repetição |
| 3 | Entrega em partes, lote, nota fiscal, atraso, ajuste depois da entrega e importação de pedidos |
| 4 | Reclamações com fila, triagem, laudo, solução, aprovação por valor, prazos em dias úteis e avisos |
| 5 | Portal do cliente, fotos, PDF e áudio, protocolo, registro pelo celular e e-mail de entrada e saída |
| 6 | Reclame Aqui (pronto para ligar), caso principal do lote e lista de clientes por lote |
| 7 | Conta 360, clientes em queda, Minha região, Visão Brasil e análise de perdas |
| 8 | Cópia de segurança cifrada com teste de restauração e teste automático de acesso em todas as rotas |
| 9 | Leads, distribuição por estado, conversão, funil, motivo de perda e previsão |

## Rodar no seu computador

Precisa de [Node.js 22.12 ou mais novo](https://nodejs.org) e [Docker](https://www.docker.com/products/docker-desktop/).

```bash
npm ci
npm run preparar     # cria o .env com segredos aleatórios
npm run banco        # sobe o PostgreSQL
npm run db:migrar    # cria as tabelas
npm run db:exemplo   # clientes, 26 meses de pedidos, reclamações, quedas e leads inventados; mostra os acessos e a senha
npm run dev          # abre em http://localhost:3000
```

O portal do cliente fica em http://localhost:3000/portal/entrar.

**Já rodava a versão anterior?** Troque os arquivos, mantenha o seu `.env` e rode `npm ci`, `npm run preparar` (completa o `.env`), `npm run banco` e `npm run db:migrar`. Seus dados continuam. Os exemplos novos só entram em um banco vazio.

Se a porta 5432 já estiver em uso, troque `BANCO_PORTA` no `.env` antes de `npm run banco`.

Para começar vazio, sem exemplos, troque `db:exemplo` por:

```bash
npm run admin -- "Nome da pessoa" pessoa@empresa.com.br
```

O comando mostra um link de uso único para criar a senha. Gerente, diretora e administrador cadastram o segundo fator no primeiro acesso, com um aplicativo como Google Authenticator.

## Colocar no ar

Em um servidor com Docker, com o domínio apontando para ele:

1. `npm run preparar` e, no `.env`, `APP_URL=https://crm.seudominio.com.br`.
2. `docker compose --profile completo up -d --build`. O HTTPS é emitido sozinho.
3. Crie o primeiro administrador: `npm ci`, `npm run build -w apps/api` e `npm run admin -- "Nome" email`.

Antes de usar dados reais, preencha `ALERTA_WEBHOOK_URL`, agende a cópia de segurança e contrate um teste de invasão.

## Cópia de segurança

```bash
npm run copia                               # cria um arquivo cifrado em copias/ e guarda os 30 mais novos
npm run copia:testar                        # faz uma cópia, restaura em um banco descartável e compara linha por linha
npm run copia:restaurar -- copias/arquivo   # restaura em um banco vazio; depois rode npm run db:migrar
```

- Agende `npm run copia` todo dia e `npm run copia:testar` toda semana. No Linux: `0 2 * * * cd /caminho/crm-rosset && npm run copia`.
- Envie a pasta `copias/` para outro lugar, como um armazenamento na nuvem. `COPIA_PASTA` e `COPIA_MANTER` mudam a pasta e a quantidade.
- Guarde o `COPIA_SEGREDO` do `.env` em um cofre de senhas. Sem ele, a cópia não abre.

## Integrações

Preencha as linhas no `.env` e reinicie. A tela **Integrações** mostra o que está ligado e o que falhou. As senhas ficam só no processo de tarefas (`npm run tarefas -w apps/api`, já incluído em `npm run dev` e no Docker).

- **E-mail:** `SMTP_URL`, `EMAIL_REMETENTE`, `EMAIL_RESPOSTA` e `IMAP_URL`. A caixa precisa aceitar endereço com `+`. Use uma caixa só para reclamações: toda mensagem nova vira um caso.
- **Reclame Aqui:** `RA_URL`, `RA_USUARIO` e `RA_SENHA`, que vêm do contrato com o Reclame Aqui. Os endereços e campos estão só em `apps/api/src/tarefas/reclame-aqui.ts` e **precisam ser conferidos com a documentação da conta contratada**. Para experimentar sem contrato, rode `npm run simulador` e use `RA_URL=http://127.0.0.1:4100`, com usuário e senha `simulador`.
- **Leads do site:** o administrador cria a chave em **Integrações**. O servidor do site (nunca o navegador do visitante) envia:

```bash
curl -X POST https://crm.seudominio.com.br/api/entrada/leads \
  -H 'Authorization: Bearer site_...' -H 'Content-Type: application/json' \
  -d '{"empresa":"Moda Mar","contato":"Lia","email":"lia@modamar.com","uf":"SP","cnpj":"","mensagem":"Quero amostras","chave":"id-do-formulario"}'
```

  `chave` é opcional e evita repetir o lead se o site enviar duas vezes.

## Segurança

- **A permissão é decidida no banco.** Cada consulta roda em nome de quem está logado e as regras do PostgreSQL filtram por carteira, região ou país. Um erro na tela não mostra dados de outra carteira.
- **A API nunca recebe a senha da conta dona do banco.** Usa duas contas limitadas, uma para o CRM e outra para o login.
- **Rota sem perfil declarado é recusada.** O esquecimento fecha, não abre.
- Senha com ao menos 12 caracteres, bloqueio de 15 minutos após 8 erros, sessão de 12 horas. Não há cadastro aberto: só o administrador cria usuários, e ele nunca conhece a senha de ninguém.
- A auditoria não pode ser alterada pela aplicação. Dados pessoais de contato não são copiados para ela.
- O cliente do portal tem login separado do da equipe e uma conta de banco que só enxerga as funções do portal, sempre filtradas pela empresa dele.
- Arquivos recebidos são conferidos pelo conteúdo, e não pelo nome. A foto enviada pela tela perde a localização.
- Dados de consumidor final ficam separados, aparecem só para o atendimento e cada consulta vai para a auditoria.
- Resposta no Reclame Aqui só sai depois de uma confirmação na tela, e uma única vez.
- `testes/seguranca.test.mjs` percorre todas as rotas: sem login, com o perfil errado e com códigos de outra carteira.
- Planilhas são lidas em processo separado, com limite de memória, tempo e tamanho.

## Regras que podem mudar

Em **Configurações**: desconto do representante (8%), desconto do gerente (15%), tolerância na entrega (0%), validade da proposta (15 dias), um estado por região e um gerente por representante. Os estados de cada região ficam em **Equipe e regiões**.

Também em **Configurações**: prazos por assunto, expediente, feriados, limites de custo da solução (R$ 1.000 sem aprovação, R$ 10.000 pelo gerente), quantas reclamações abrem o caso do lote (3) e as regras de queda (30% em 90 dias).

## Organização

- `apps/api`: servidor (NestJS). As regras do banco estão em `migracoes/`. Migração aplicada não se edita, cria-se outra.
- `apps/web`: telas (Next.js).
- `npm test`: testes do servidor, com um PostgreSQL de verdade. Precisa de `TESTE_BANCO_URL` com uma conta que possa criar bancos, por exemplo: `docker run -d --name crm-testes -e POSTGRES_PASSWORD=dev-local -p 127.0.0.1:55432:5432 postgres:17-alpine`.
