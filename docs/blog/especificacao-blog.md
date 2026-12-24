# DOCUMENTO INSTITUCIONAL E ESPECIFICAÇÃO DE BLOG — NUVEM DE PAPEL

## 1. Identidade da Marca e Contexto
- **Marca:** Nuvem de Papel
- **Domínio:** https://nuvemdepapel.com.br/
- **Segmento:** Papelaria divertida / papelaria criativa / papelaria kawaii (*novelty stationery*)
- **Proposta de Valor:** Unir utilidade no dia a dia (estudos, trabalho, planejamento) com prazer visual, leveza e expressão de identidade.
- **Tom de Voz:** Acolhedor, claro, leve, informativo e orientador — sem exagerar no jargão técnico e sem soar apelativo. O conteúdo deve gerar valor antes de apresentar a oferta.

## 2. Objetivo do Módulo de Blog
- Criar um hub de conteúdo orgânico em `/blog` dentro de `nuvemdepapel.com.br`.
- Atrair tráfego qualificado via SEO (cauda longa e dúvidas práticas).
- Reter o público com leitura fluida e escaneável.
- Converter leitores em clientes por meio de links internos para coleções/produtos e CTAs de retenção (cupom, newsletter/lista VIP e materiais gratuitos).

## 3. Arquitetura de Categorias e Rotas (SEO)
Todas as páginas do blog devem seguir a estrutura abaixo:
- `/blog/` — Listagem geral com filtro por categoria e destaque para o artigo mais recente.
- `/blog/cultura-e-tendencias/` — História da papelaria criativa, estética kawaii, lançamentos e curiosidades de design.
- `/blog/organizacao-e-estudos/` — Métodos de planejamento, bullet journal, uso de planners semanais e memorização visual.
- `/blog/guia-de-materiais/` — Comparativos de pontas de caneta, gramaturas de papel, conservação de adesivos e marca-textos.
- `/blog/presentes-e-inspiracao/` — Sugestões de kits por perfil, volta às aulas, home office e datas sazonais.

## 4. Anatomia Obrigatória de Cada Artigo (Padrão de Retenção)
Todo post criado ou renderizado no blog deve conter:
1. **Cabeçalho SEO:** `title` otimizado, `meta description` (até 155 caracteres), `slug` limpo e categoria definida.
2. **Abertura de impacto (até 3 linhas):** responde diretamente à dúvida ou curiosidade principal para evitar rejeição.
3. **Escaneabilidade:** subtítulos claros (`H2` e `H3`), parágrafos curtos, listas com marcadores e espaço para imagens reais dos produtos em uso.
4. **Bloco "Itens citados neste artigo":** vitrine visual (no meio ou final do texto) com links internos diretos para as páginas de categoria/produto da loja.
5. **CTA de Retenção no encerramento:** convite claro para explorar a coleção relacionada, usar cupom de primeira compra (ex.: 10% OFF) ou entrar na newsletter/lista VIP.

## 5. Calendário Editorial Inicial (12 Posts — 1 por semana)
| Semana | Título do Artigo | Categoria | CTA Principal |
| :--- | :--- | :--- | :--- |
| 01 | De onde vem a papelaria divertida? A história da estética kawaii | Cultura & Tendências | Cupom 10% OFF na 1ª compra |
| 02 | Como montar um planner semanal que você realmente vai usar | Organização & Estudos | Download de checklist + link para planners |
| 03 | Ponta 0.5mm, 0.7mm ou brush: qual caneta escolher para cada uso? | Guia de Materiais | Vitrine de kits de canetas |
| 04 | 7 ideias de presentes de papelaria criativa que fogem do óbvio | Presentes & Inspiração | Kits prontos por faixa de preço |
| 05 | Método de estudo com código de cores: como usar marca-textos sem exagerar | Organização & Estudos | Combo de marca-textos pastéis |
| 06 | O que é gramatura de papel (75g, 90g, 120g) e por que a tinta atravessa? | Guia de Materiais | Cadernos e blocos de alta gramatura |
| 07 | Como montar um cantinho de estudos funcional mesmo em espaços pequenos | Organização & Estudos | Organizadores de mesa e blocos |
| 08 | Papelaria fofa no trabalho: como usar itens criativos com profissionalismo | Cultura & Tendências | Linha minimalista e tons pastéis |
| 09 | Como conservar adesivos, washi tapes e canetas em gel por mais tempo | Guia de Materiais | Coleção de washi tapes e adesivos |
| 10 | Bullet Journal para iniciantes: guia sem complicação para começar hoje | Organização & Estudos | Kit inicial (caderno + caneta + régua) |
| 11 | Tendências de papelaria criativa para acompanhar nesta temporada | Cultura & Tendências | Alerta de lançamento / lista VIP |
| 12 | Checklist definitivo de volta às aulas e renovação de escritório | Presentes & Inspiração | Desconto progressivo no kit completo |

## 6. Artigo Piloto (Semana 01 — Pronto para Publicação)
- **Título SEO:** De onde vem a papelaria divertida? A história da estética kawaii que transformou nossa rotina
- **Slug:** `/blog/cultura-e-tendencias/origem-papelaria-divertida-kawaii`
- **Meta Description:** Descubra como a cultura kawaii e o design lúdico transformaram itens comuns de escritório na papelaria divertida que conquista estudantes e apaixonados por organização.
- **Tópicos do Conteúdo:**
  1. Introdução conectando o hábito de escolher itens criativos ao prazer de organizar a rotina.
  2. A raiz japonesa dos anos 1970 e o conceito *kawaii* (*novelty/kawaii stationery*).
  3. Por que a papelaria criativa funciona (consistência, memorização visual por cores, valor afetivo para presentes).
  4. Como começar em 3 passos (planner semanal, caneta de ponta fina/gel, marca-textos pastéis ou criativos).
  5. Bloco de CTA final: convite para explorar a coleção de Papelaria Divertida da Nuvem de Papel + assinatura da newsletter (10% OFF na primeira compra).

## 7. Diretrizes Técnicas para o Claude Code
- Respeitar a arquitetura e stack já existentes no repositório antes de criar ou alterar arquivos.
- Garantir responsividade (mobile-first), boa performance de carregamento e SEO semântico (`<article>`, `<header>`, `<h1>` único por post, metadados Open Graph).
- Executar mudanças passo a passo, módulo por módulo, validando cada etapa antes de avançar para a próxima.
- Nunca remover ou quebrar rotas existentes da loja principal.
- Quando solicitado a criar código, entregar arquivos completos e prontos para uso, sem placeholders.

## 8. Próxima Ação Solicitada
Analise a estrutura atual deste projeto e apresente o plano técnico passo a passo para implementar o módulo `/blog` com as 4 categorias acima e o Artigo Piloto da Semana 01, aguardando minha validação antes de editar os arquivos.