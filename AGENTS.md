# AGENTS.md - Nuvem de Papel

Regras permanentes do projeto. Histórico de entregas, decisões, runbooks e detalhes de cada módulo estão em [docs/AGENTS-detalhes-2026-11-24.md](docs/AGENTS-detalhes-2026-11-24.md).

## 1. Ambientes e pastas

| Ambiente | Pasta local | Branch git | Supabase | Deploy |
|---|---|---|---|---|
| Produção | `F:\newproject\nuvem-de-papel\nuvem-de-papel` | `main` | `urlfwxeflxpdmmxkuuur` (nuvem-de-papel-staging-produção) | Vercel Production, dispara em push/merge em `main` |
| Staging/dev | `F:\newproject\nuvem-de-papel\nuvem-de-papel-staging` | `staging` (ou qualquer branch diferente de `main`) | `cwfvxthfwbvpfjhsxpmc` (nuvem-de-papel-staging-staging) | Vercel Preview |

- Repositório único: https://github.com/nuvem-de-papel/nuvem-de-papel
- Código se edita só na pasta de staging. A pasta de produção não recebe edição, só avanço de `main`.
- Projeto Supabase `cbnmnpnpioukbzircmzn` (`nuvem-de-papel-pausado`, INACTIVE): não escrever nele.
- **Decisão (24/11/2026, confirmada pelo Joaquim):** produção = `urlfwxeflxpdmmxkuuur`; staging = `cwfvxthfwbvpfjhsxpmc`. Registros antigos que chamam `cbnmnpnpioukbzircmzn` de produção estão errados.
- Chaves e senhas do banco não ficam neste arquivo (ver seção 4).

## 2. Fluxo staging-first

1. Toda mudança de código ou de banco começa em `F:\newproject\nuvem-de-papel\nuvem-de-papel-staging`.
2. Validar local antes de qualquer commit (seção 3).
3. Enviar para `staging` por PR. Push direto em `staging` ou `main` é recusado pelo GitHub (branch protection, `GH006`).
4. Migration: preflight, migration e pgTAP rodam primeiro no Supabase de staging. Depois o mesmo SQL vai para produção, antes do merge que depende dele.
5. Só avança para `main` com CI verde, Vercel Preview `success` e aprovação explícita (seção 5).
6. Antes de criar migration, listar `supabase/migrations/` e usar o próximo número livre. Não confiar em memória de sessão anterior.

## 3. Gates de validação

Ordem obrigatória antes de commit ou PR:

1. `npm run type-check`: zero erros.
2. `npm run lint`: sem erros novos. Os avisos antigos de `<img>` são conhecidos.
3. Parar o `next dev` da pasta e só então `npm run build`. Build com o dev aberto corrompe `.next`.
4. Testes E2E da área alterada (`npm run e2e` roda a cadeia completa e para no primeiro FAIL). Se uma suíte falhar isolada, rodar de novo avulsa antes de investigar: ambiente lento gera flake.
5. Migration: `supabase/tests/NNNN_test.sql` precisa fechar com `falhas = 0`.
6. CI (`.github/workflows/ci.yml`) verde. CI vermelha = sem merge. Acompanhar com `gh run watch <id> --exit-status`, a partir da pasta do repo.

## 4. Segredos

- Chaves `service_role`, senha do banco, tokens de pagamento, chaves de e-mail e IA, certificados fiscais, `CRON_SECRET` e segredos de webhook ficam só em:
  - `.env.local` (ignorado pelo git);
  - painel de variáveis da Vercel;
  - arquivo local fora do git.
- Nunca colar valor de segredo em chat, commit, documento, log, script ou URL. Citar só o nome da variável.
- `service_role` só no servidor. Nenhum componente cliente recebe essa chave.
- Certificado A1 de teste nunca vai para a Vercel.
- Scripts de teste não fixam e-mail nem senha de conta mestre. A conta mestre E2E existe só no staging e só no `.env.local`.
- Audit log nunca grava senha.
- Antes de commit: rodar `git status`, revisar qualquer `.env*`, `*.pfx`, `*.txt` com token ou export de dados reais. Se houver dúvida, não commitar.
- Se um segredo aparecer em chat, commit ou log, tratar como vazado: rotacionar antes de seguir.

## 5. Produção só com aprovação explícita

- Nenhuma ação em produção sem aprovação explícita do Joaquim na mensagem atual. Vale para migration, merge em `main`, deploy, variável de ambiente na Vercel, escrita em dados e importação.
- Aprovação anterior não vale para ação nova. Aprovar uma migration não aprova o merge.
- Ordem quando aprovado: preflight, migration, pgTAP com `falhas = 0`, merge em `main`, smoke de leitura.
- Migration de produção entra antes do merge que lê a coluna ou a tabela nova. Sem isso a página quebra.
- Variável de ambiente nova na Vercel exige redeploy. Um deploy disparado antes dela não a captura.
- Smoke em produção é só leitura, salvo aprovação escrita para outro tipo de teste.

## 6. Regra de commit

- Commit, push e PR só quando o Joaquim pedir na sessão.
- Nunca commitar direto em `main` ou `staging`. Usar branch de trabalho e PR para `staging`.
- Mensagem no formato `tipo(escopo): descrição em português`, por exemplo `feat(logistica): quadro kanban com arrastar entre etapas`.
- O commit inclui:
  - o código validado pelos gates da seção 3;
  - a atualização deste arquivo ou do arquivo de detalhes, quando a mudança cria regra, padrão ou decisão relevante;
  - a atualização de `docs/mapa-estrutural.html`, quando a mudança cria ou altera rota, módulo, tabela, cron, papel ou integração.
- Não usar `--no-verify` nem pular hooks sem autorização explícita.
- Não incluir arquivos do item 4.
