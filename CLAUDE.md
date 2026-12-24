## Ficha do projeto

Atualizada em 2026-12-16. Fonte: AGENTS.md (seção 1), REGISTRO-AMBIENTES do hub (13/12/2026), `supabase\.temp\project-ref` das duas pastas, `git remote -v`, painel da Vercel e respostas do Joaquim (P1 e P2, 15/12/2026). Antes de qualquer SQL, link ou comando, escrever **Onde / Projeto / Ambiente / Banco** com os dados desta ficha.

**Pastas**

- Pasta de trabalho (TESTE): `F:\newproject\nuvem-de-papel\nuvem-de-papel-staging`
- Pasta de produção (só leitura para agentes): `F:\newproject\nuvem-de-papel\nuvem-de-papel`
- Todo comando de terminal, numa linha (regra 4 v4, D-01): `Set-Location -LiteralPath "F:\newproject\nuvem-de-papel\nuvem-de-papel-staging" -ErrorAction Stop; <comando>`

**Bancos (Supabase)**

| Banco | Ref / nome | Ambiente | Situação | Uso |
|---|---|---|---|---|
| Produção | `urlfwxeflxpdmmxkuuur` (projeto `nuvem-de-papel-staging-produção`, nome enganoso) | **PRODUÇÃO** | ATIVO | dados reais da loja; SQL só com ok do Joaquim, pelo SQL Editor |
| Staging | `cwfvxthfwbvpfjhsxpmc` (projeto `nuvem-de-papel-staging-staging`) | TESTE | ATIVO | E2E, migrations e pgTAP primeiro aqui |
| Antigo | `cbnmnpnpioukbzircmzn` (projeto `nuvem-de-papel-pausado`) | antigo | PAUSADO (INACTIVE) | não escrever; registros antigos que o chamam de produção estão errados |

- CLI da pasta de trabalho: ligado a `cwfvxthfwbvpfjhsxpmc`.
- CLI da pasta de produção: ligado a `cbnmnpnpioukbzircmzn` (PAUSADO). Fica assim por decisão do Joaquim (15/12/2026): a pasta é só leitura e o SQL roda só pelo SQL Editor. O CLI está logado na conta da Adega e não tem acesso a este projeto.
- Cópia diária do banco de PRODUÇÃO (desde 16/12/2026): VPS-A 189.11.188.59, todo dia às 03:00, retenção de 30 dias, em `/var/backups/cc-bancos/nuvemdepapel-prod/`, cifrada com `age` (chave privada só no PC). Restauração testada em 17/12/2026 (4d): 80 tabelas e 7.916 linhas, 0 diferenças (auth 8 e storage 3.137 linhas contadas à parte). As cópias de 16/12 (`20261216-2006` e `-2013`, sem cifra) são as únicas de antes do zeramento de 17/12 e saem pela retenção por volta de 15/01/2027.

**Links**

- SQL PRODUÇÃO: https://supabase.com/dashboard/project/urlfwxeflxpdmmxkuuur/sql/new
- SQL TESTE: https://supabase.com/dashboard/project/cwfvxthfwbvpfjhsxpmc/sql/new
- Site PRODUÇÃO: https://nuvemdepapel.com.br (também `nuvem-de-papel-staging.vercel.app`, que é PRODUÇÃO apesar do nome)
- Site TESTE: o Vercel Preview de cada PR (link no comentário da Vercel dentro do PR)
- Vercel: https://vercel.com/nuvem-de-papel/nuvem-de-papel-staging
- Vercel deploys: https://vercel.com/nuvem-de-papel/nuvem-de-papel-staging/deployments
- Vercel variáveis: https://vercel.com/nuvem-de-papel/nuvem-de-papel-staging/settings/environment-variables
- GitHub: https://github.com/nuvem-de-papel/nuvem-de-papel
- GitHub PRs: https://github.com/nuvem-de-papel/nuvem-de-papel/pulls
- Mercado Pago (webhooks): https://www.mercadopago.com.br/developers/panel/app/129835275670205/webhooks

**Contas**

- GitHub: conta `nuvem-de-papel` no `gh`. Depois de usar, voltar para `connection-adega-sb`.
- Vercel: time `nuvem-de-papel`, projeto `nuvem-de-papel-staging` (`prj_oD2hm4LK4KgfSlEBAnKXYmGAJMNn`), plano Hobby (log de execução guardado só por 1 hora). É o único projeto Vercel do produto.
- Supabase: organização `drzukkymavarlsprdccg`.
- Mercado Pago: aplicativo `App-Checkout-Pro-20261001-7dab55dd72` (129835275670205).

**Contato do produto**

- Padrão: dados da empresa (`F:\connectioncyber-technology-hub\00 Central de Controle e Governança\00.05 Inventário de Projetos\DADOS-EMPRESA.md`).
- Contato próprio do produto (vale mais): contato@nuvemdepapel.com.br (sem "s"; corrigido pelo Joaquim em 17/12/2026, antes estava registrado como contatos@, errado) | WhatsApp https://wa.me/5519993631145 (confirmado pelo Joaquim em 13/12/2026).
- E-mail recebido no portal (/email): a Hostinger encaminha contato@ para contato@erkiiseb.resend.app (Resend Receiving), com cópia salva na caixa da Hostinger. MX do domínio continua na Hostinger. Webhook do Resend (conta satcyber006, id 83c3bada-e298-407a-bc75-5c11ddffc453) aponta para https://nuvemdepapel.com.br/api/webhooks/resend; a chave dele é a RESEND_WEBHOOK_SECRET da Vercel (Production). Situação: ATIVO desde 17/12/2026 (teste do Gmail recebido e respondido pelo portal).

**Temporário**

- `MP_WEBHOOK_SECRET_TESTE` (Vercel, Production), criada em 15/12/2026 porque o simulador do MP assina com a chave do Modo de teste. Apagar e fazer redeploy depois que o 1º pagamento real logar `assinatura ok chave=producao`.

**Regra:** banco, site ou conta que não estiver nesta ficha é "ficha do projeto ausente": perguntar ao Joaquim, nunca adivinhar.

## Referência do espelho M56

- Esta loja é a referência do espelho M56 no projeto `connectioncyber-staging` (`F:\newproject\connectioncyber\connectioncyber-staging`).
- Toda mudança aqui depois será sincronizada para lá (SYNC-NDP-NN). O marco fica em `docs/m56/NDP-BASE.md` daquele projeto, que lê o `origin/staging` desta loja.
- Migration nova: registrar na tabela abaixo, com número e descrição, no mesmo commit.

| Nº | Arquivo | Descrição |
|---|---|---|
| 0062 | `estoque_baixa_automatica` | baixa automática de estoque na venda |
| 0063 | `view_estoque_security_invoker` | view de estoque com security_invoker |
| 0064 | `email_cliente` | cliente de e-mail: contas Gmail/Outlook, acesso por conta, pastas e regras |
| 0065 | `endereco_expedicao` | endereço de expedição (origem do frete) separado do fiscal da NF-e |

@AGENTS.md
