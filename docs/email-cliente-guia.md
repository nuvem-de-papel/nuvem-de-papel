# /email: guia de instalação e testes

Versão 19/12/2026, ramo `feat/email-cliente-completo`. O mapa estrutural (v1.30) descreve as rotas e tabelas.

## 1. O que existe

- Cliente de e-mail em tela cheia, em `/email`, só para a gestão (master e gerente).
- Contas suportadas:
  - a conta da loja (`contato@`), que recebe pela Resend;
  - Gmail, com senha de app (IMAP para ler, SMTP para enviar);
  - Hotmail/Outlook, com login da Microsoft (OAuth + Graph).
- Acesso por conta:
  - o master vê todas;
  - cada gerente vê as próprias;
  - o master libera uma conta para outra pessoa na aba **Acesso**, em Configurações (engrenagem).
- Anexos: até 25 MB e até 20 arquivos. Sobem direto para o Storage (bucket `email-attachments`), sem passar pela Vercel.

## 2. Instalação em PRODUÇÃO (só o Joaquim)

Ordem: banco, variáveis, Microsoft, deploy e, por último, o cron.

| # | Onde | O que fazer |
|---|---|---|
| 1 | SQL Editor PRODUÇÃO (`urlfwxeflxpdmmxkuuur`) | Rodar `supabase/migrations/0064_email_cliente.sql` e depois `supabase/tests/0064_test.sql`. O resultado precisa ser `falhas = 0`. |
| 2 | Vercel, variáveis (Production) | `EMAIL_CRED_KEY`: 32 bytes aleatórios em hex (64 caracteres). Cifra as senhas e os tokens das contas. Se perder a chave, as contas precisam ser conectadas de novo. |
| 3 | Microsoft Entra (portal.azure.com, "Registros de aplicativo") | App novo com tipos de conta "qualquer diretório + contas pessoais da Microsoft". Redirect (Web): `https://nuvemdepapel.com.br/api/email/outlook/retorno`. Permissões delegadas: `offline_access`, `User.Read`, `Mail.ReadWrite`, `Mail.Send`. Criar um segredo do cliente. |
| 4 | Vercel, variáveis (Production) | `MS_CLIENT_ID` (ID do aplicativo) e `MS_CLIENT_SECRET` (valor do segredo do passo 3). |
| 5 | GitHub | Merge do PR em `staging` e, com "ok main", em `main`. O deploy captura as variáveis novas. |
| 6 | VPS-A (crontab) | A cada 5 min: `POST https://nuvemdepapel.com.br/api/email/sync` com o cabeçalho `Authorization: Bearer <CRON_SECRET>`. A chave fica num arquivo da VPS, nunca na linha do crontab. A Vercel Hobby só roda o cron 1 vez por dia (03:41 BRT). |

Respostas do sync:

| Código | Significado |
|---|---|
| 200 | `{contas, novas, falhas: 0, lixo_apagadas}` |
| 207 | alguma conta falhou; ver Configurações > Contas |
| 401 | chave errada |
| 503 | falta a variável `CRON_SECRET` |

## 3. Conectar as contas (depois da instalação)

1. **Gmail da loja:**
   - na Conta Google, ligar a verificação em 2 etapas;
   - criar uma senha de app em https://myaccount.google.com/apppasswords;
   - no /email: engrenagem > Contas > Gmail, informar o endereço e a senha de app (16 letras);
   - uma senha errada é recusada na hora, e nada é gravado.
2. **Hotmail da Camila:**
   - a Camila entra no portal com o login dela;
   - no /email: engrenagem > Contas > "Conectar Hotmail / Outlook";
   - ela faz o login na Microsoft e aceita as permissões;
   - volta para o /email com o aviso "conta conectada".
3. **Liberar uma conta para outra pessoa:**
   - o master abre engrenagem > Acesso e marca "<pessoa> vê <conta>";
   - para tirar o acesso, desmarca a mesma caixa.

## 4. Testes automáticos (TESTE, sem e-mail real)

Todos usam servidores falsos (Resend, Microsoft, IMAP e SMTP) e o banco TESTE `cwfvxthfwbvpfjhsxpmc`. Nenhum e-mail sai da máquina.

| Suíte | O que cobre | Resultado em 19/12/2026 |
|---|---|---|
| `e2e/email-cliente.cjs` | escrever, anexar (1 arquivo, vídeo, PDF, docx e os três juntos), enviar, responder, imprimir, pastas fixas e do usuário, mover, regras, spam, lixo, rascunho, caixa de saída | 52/52 |
| `e2e/email-contas.cjs` | Gmail (IMAP/SMTP), Hotmail (OAuth, delta, envio em partes de 12 MB), isolamento da Camila, chave de acesso do André | 44/44 |
| `e2e/email.cjs` | /email sem login vai para /login; vendedor leva 403; mensagem recebida abre e fica lida; webhook da Resend | 17/17 |
| `e2e/acessibilidade.cjs` | painel de acessibilidade e VLibras | 35/35 |
| `supabase/tests/0064_test.sql` | RLS, gatilhos e pastas | falhas = 0 |

Cada suíte sobe o próprio `next start` (portas 3101 e 3102) e apaga, no fim, tudo o que criou no banco e no Storage.

## 5. Teste manual em PRODUÇÃO (depois do deploy)

1. Conectar o Gmail da loja e clicar em Atualizar: as mensagens dos últimos 30 dias aparecem (no Gmail, as 50 mais novas).
2. Mandar do Gmail da loja um e-mail com um PDF para outro endereço seu; conferir se chegou e se o PDF abre.
3. A Camila conecta o Hotmail; um gerente sem chave não pode ver essa conta.
4. Mandar um anexo de cerca de 10 MB pelo Hotmail: ele vai em partes, e o arquivo precisa chegar inteiro.
5. Depois de 5 min, uma mensagem nova chega sozinha. É o cron da VPS-A.
