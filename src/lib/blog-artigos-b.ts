// Artigos 07 a 12 do blog (24/12/2026). Fonte: docs/blog/posts/.
// Ajustes sobre o texto original: lista VIP vira Instagram + WhatsApp
// (decisao 2a), sem "condicoes especiais" nem desconto prometido.
import type { Post } from "@/lib/blog";

export const ARTIGOS_B: Post[] = [
  {
    slug: "como-montar-cantinho-de-estudos-pequeno",
    categoria: "organizacao-e-estudos",
    semana: 7,
    titulo: "Como montar um cantinho de estudos funcional mesmo em espaços pequenos",
    tituloSeo: "Como montar um cantinho de estudos funcional mesmo em espaços pequenos",
    descricao: "Organização vertical, boa luz e papelaria funcional para transformar qualquer mesa pequena num espaço produtivo.",
    resumo: "Uma mesa de 60 cm basta: use a parede, deixe só o essencial à vista e cuide da luz.",
    data: "2026-12-24",
    icone: "🪴",
    abertura: [
      "Uma mesa de 60 cm bem organizada já basta para estudar com foco.",
      "O segredo é usar a parede e deixar à vista só o essencial.",
      "Veja três ajustes simples.",
    ],
    blocos: [
      {
        titulo: "1. Aproveite o espaço vertical",
        paragrafos: [
          "Deixe a mesa livre para o caderno e o notebook.",
          "Use suportes de parede, nichos ou porta-canetas altos para o que você usa sempre.",
        ],
      },
      {
        titulo: "2. Deixe só o essencial à vista",
        paragrafos: ["Sobre a mesa, mantenha:"],
        lista: {
          tipo: "pontos",
          itens: [
            "1 planner ou bloco de tarefas do dia;",
            "1 porta-canetas com os seus 4 ou 5 itens favoritos;",
            "1 suporte para notas autoadesivas.",
          ],
        },
      },
      {
        titulo: "3. Cuide da luz e do visual",
        paragrafos: [
          "Coloque a mesa perto da janela ou use uma luminária de luz neutra.",
          "Escolha 2 ou 3 cores para a sua papelaria. Isso reduz a bagunça visual e traz calma.",
        ],
      },
    ],
    itens: [
      { nome: "Organizadores de mesa", grupo: "escritorio-e-organizacao" },
      { nome: "Blocos e notas autoadesivas", grupo: "papeis-e-agendas" },
    ],
    cta: {
      titulo: "Transforme a sua mesa com praticidade e charme",
      texto: "Descubra organizadores, porta-canetas e blocos na Nuvem de Papel.",
      botao: "Ver escritório e organização",
      grupo: "escritorio-e-organizacao",
    },
  },
  {
    slug: "papelaria-fofa-no-trabalho-com-profissionalismo",
    categoria: "cultura-e-tendencias",
    semana: 8,
    titulo: "Papelaria fofa no trabalho: como usar itens criativos sem perder o profissionalismo",
    tituloSeo: "Papelaria fofa no trabalho: como usar itens criativos mantendo o profissionalismo",
    descricao: "Como unir personalidade e elegância no escritório ou no home office com tons pastéis, acabamento minimalista e acessórios discretos.",
    resumo: "Tons pastéis, detalhes discretos e capas limpas: charme na medida certa para o trabalho.",
    data: "2026-12-24",
    icone: "💼",
    abertura: [
      "Dá para levar leveza ao trabalho escolhendo tons suaves e acabamento limpo.",
      "O material de escritório não precisa mais ser só preto, cinza ou azul-marinho.",
      "A identidade aparece nos detalhes, sem perder a sobriedade.",
    ],
    blocos: [
      {
        titulo: "O segredo está na paleta e no acabamento",
        lista: {
          tipo: "pontos",
          itens: [
            "**Tons neutros e pastéis:** bege, sálvia, lilás suave e azul-claro passam organização e elegância.",
            "**Detalhes discretos:** uma caneta de corpo limpo com um toque metálico ou temático já traz charme.",
            "**Capa minimalista:** planners e cadernos de capa limpa combinam com qualquer reunião.",
          ],
        },
      },
      {
        titulo: "O benefício na prática",
        paragrafos: [
          "Um ambiente que agrada aos olhos melhora o humor.",
          "E as anotações de reuniões e metas ficam mais fáceis de consultar depois.",
        ],
      },
    ],
    itens: [
      { nome: "Cadernos e planners de capa limpa", grupo: "cadernos" },
      { nome: "Canetas", grupo: "lapis-e-canetas" },
      { nome: "Acessórios de mesa", grupo: "escritorio-e-organizacao" },
    ],
    cta: {
      titulo: "Equilíbrio entre charme e elegância",
      texto: "Conheça os itens em tons pastéis e estilo minimalista da Nuvem de Papel.",
      botao: "Ver escritório e organização",
      grupo: "escritorio-e-organizacao",
    },
  },
  {
    slug: "como-conservar-adesivos-washi-tapes-canetas-gel",
    categoria: "guia-de-materiais",
    semana: 9,
    titulo: "Como conservar adesivos, washi tapes e canetas em gel por muito mais tempo",
    tituloSeo: "Como conservar adesivos, washi tapes e canetas em gel por muito mais tempo",
    descricao: "Cuidados simples para a caneta em gel não ressecar, o adesivo não perder a cola e a washi tape não estragar.",
    resumo: "Caneta na horizontal, adesivo longe do sol e washi tape fechada: cuidados que fazem tudo durar.",
    data: "2026-12-24",
    icone: "🎀",
    abertura: [
      "Guarde canetas na horizontal e adesivos longe de umidade e sol.",
      "Papelaria bem guardada dura anos.",
      "Pequenos cuidados evitam desperdício e mantêm a coleção com cara de nova.",
    ],
    blocos: [
      {
        titulo: "Canetas em gel e pontas porosas",
        lista: {
          tipo: "pontos",
          itens: [
            "**Guarde na horizontal:** a tinta fica distribuída por igual e não forma bolhas de ar.",
            "**Tampe logo depois de usar:** principalmente canetas brush e marca-textos.",
            "**Não aperte demais a ponta:** a tinta em gel corre bem com pressão leve.",
          ],
        },
      },
      {
        titulo: "Adesivos e cartelas decorativas",
        lista: {
          tipo: "pontos",
          itens: [
            "Mantenha longe da umidade e do sol direto, para não desbotar nem secar a cola.",
            "Guarde em pastas plásticas ou caixas retas, para não amassar as bordas.",
          ],
        },
      },
      {
        titulo: "Washi tapes (fitas decorativas)",
        lista: {
          tipo: "pontos",
          itens: [
            "Empilhe em tubos ou caixas fechadas, para não juntar poeira nas laterais.",
            "Quando não estiver usando, deixe num lugar fresco.",
          ],
        },
      },
    ],
    itens: [
      { nome: "Adesivos e washi tapes", grupo: "adesivos-e-presentes" },
      { nome: "Canetas em gel", grupo: "lapis-e-canetas" },
      { nome: "Caixas e organizadores", grupo: "escritorio-e-organizacao" },
    ],
    cta: {
      titulo: "Hora de renovar a coleção?",
      texto: "Confira as washi tapes e as cartelas de adesivos da Nuvem de Papel.",
      botao: "Ver adesivos",
      grupo: "adesivos-e-presentes",
    },
  },
  {
    slug: "bullet-journal-para-iniciantes",
    categoria: "organizacao-e-estudos",
    semana: 10,
    titulo: "Bullet Journal para iniciantes: o guia sem complicação para começar hoje",
    tituloSeo: "Bullet Journal para iniciantes: o guia sem complicação para começar hoje",
    descricao: "Bullet Journal sem complicação: comece em 10 minutos com um caderno e uma caneta, sem precisar saber desenhar.",
    resumo: "Três símbolos e três páginas: o Bullet Journal em 10 minutos, sem desenho nenhum.",
    data: "2026-12-24",
    icone: "📓",
    abertura: [
      "Para começar um Bullet Journal basta um caderno, uma caneta e três símbolos.",
      "Não precisa fazer desenhos elaborados.",
      "O método foi criado para ser rápido, flexível e minimalista.",
    ],
    blocos: [
      {
        titulo: "Os 3 símbolos básicos",
        lista: {
          tipo: "pontos",
          itens: [
            "**Ponto (•):** tarefa a fazer.",
            "**X:** tarefa concluída.",
            "**Seta (>):** tarefa levada para outro dia ou para o mês seguinte.",
          ],
        },
      },
      {
        titulo: "Estrutura mínima para começar agora",
        lista: {
          tipo: "numeros",
          itens: [
            "**Índice:** deixe as duas primeiras páginas em branco para anotar onde está cada assunto.",
            "**Mês:** uma lista de 1 a 30 com as datas importantes.",
            "**Lista do dia:** escreva a data e anote o que precisa resolver, com os 3 símbolos.",
          ],
        },
        fechamento: [
          "O Bullet Journal se adapta à sua semana.",
          "Ficou dois dias sem anotar? Escreva a data de hoje e continue, sem desperdiçar páginas.",
        ],
      },
    ],
    itens: [
      { nome: "Cadernos pontilhados", grupo: "cadernos" },
      { nome: "Canetas de ponta fina", grupo: "lapis-e-canetas" },
      { nome: "Réguas", grupo: "material-escolar" },
    ],
    cta: {
      titulo: "Comece o seu Bullet Journal hoje",
      texto: "Escolha um caderno, uma caneta de ponta fina e uma régua na Nuvem de Papel.",
      botao: "Ver cadernos",
      grupo: "cadernos",
    },
  },
  {
    slug: "tendencias-papelaria-criativa-temporada",
    categoria: "cultura-e-tendencias",
    semana: 11,
    titulo: "Tendências de papelaria criativa para acompanhar nesta temporada",
    tituloSeo: "Tendências de papelaria criativa para acompanhar nesta temporada",
    descricao: "As cores, texturas, formatos e acessórios de papelaria criativa que estão em alta nesta temporada.",
    resumo: "Tons terrosos, texturas macias e kits na mesma paleta: o que está em alta nas mesas.",
    data: "2026-12-24",
    icone: "✨",
    abertura: [
      "Nesta temporada estão em alta tons terrosos, texturas macias e kits combinando.",
      "A papelaria criativa acompanha a moda, a decoração e o bem-estar.",
      "Veja o que mais aparece nas mesas de estudo e home office.",
    ],
    blocos: [
      {
        titulo: "O que está em alta",
        lista: {
          tipo: "pontos",
          itens: [
            "**Tons terrosos e botânicos:** verde-oliva, areia, terracota claro e azul-acinzentado.",
            "**Função com design lúdico:** itens que resolvem um problema real, como clipes organizadores e blocos de checklist, com um toque divertido.",
            "**Texturas:** capas aveludadas, papéis texturizados e canetas com empunhadura emborrachada.",
            "**Kits combinando:** estojo, planner e marca-textos na mesma paleta.",
          ],
        },
      },
      {
        titulo: "Como acompanhar sem exagero",
        paragrafos: [
          "Escolha uma tendência que combine com o seu gosto.",
          "Inclua um ou dois itens novos na mesa para renovar o ânimo.",
        ],
      },
    ],
    itens: [
      { nome: "Blocos de checklist", grupo: "papeis-e-agendas" },
      { nome: "Estojos", grupo: "material-escolar" },
      { nome: "Marca-textos", grupo: "lapis-e-canetas" },
    ],
    cta: {
      titulo: "Quer saber dos lançamentos antes de todo mundo?",
      texto: "Siga a Nuvem de Papel no Instagram e chame a gente no WhatsApp para receber as novidades.",
      botao: "Ver os produtos da loja",
      instagram: true,
    },
  },
  {
    slug: "checklist-volta-as-aulas-e-escritorio",
    categoria: "presentes-e-inspiracao",
    semana: 12,
    titulo: "Checklist definitivo de volta às aulas e renovação de escritório",
    tituloSeo: "Checklist definitivo de volta às aulas e renovação de escritório",
    descricao: "Organize as compras sem esquecer nada nem gastar demais com o checklist prático de volta às aulas e renovação da mesa.",
    resumo: "Escrita, organização e um toque criativo: a lista para conferir antes de fechar o carrinho.",
    data: "2026-12-24",
    icone: "🎒",
    abertura: [
      "Confira esta lista antes de fechar o carrinho e não esqueça nenhum item.",
      "Renovar o material marca o início de um ciclo novo.",
      "Com a lista na mão, você não compra por impulso.",
    ],
    blocos: [
      {
        titulo: "Essenciais de escrita",
        lista: {
          tipo: "checklist",
          itens: [
            "2 canetas pretas ou azuis (0.5mm ou 0.7mm) para o dia a dia",
            "1 a 3 marca-textos de cores diferentes",
            "Lápis ou lapiseira e uma borracha macia",
          ],
        },
      },
      {
        titulo: "Organização e planejamento",
        lista: {
          tipo: "checklist",
          itens: [
            "1 caderno ou fichário (confira a gramatura)",
            "1 planner semanal ou bloco de tarefas do dia",
            "Notas autoadesivas para lembretes rápidos",
          ],
        },
      },
      {
        titulo: "Toque criativo (opcional)",
        lista: {
          tipo: "checklist",
          itens: [
            "1 cartela de adesivos",
            "1 ou 2 washi tapes",
            "1 estojo espaçoso ou porta-canetas",
          ],
        },
      },
    ],
    itens: [
      { nome: "Material escolar", grupo: "material-escolar" },
      { nome: "Cadernos", grupo: "cadernos" },
      { nome: "Lápis e canetas", grupo: "lapis-e-canetas" },
    ],
    cta: {
      titulo: "Tudo num só lugar para o seu novo ciclo",
      texto: "Monte o seu kit na Nuvem de Papel. Ficou com dúvida em algum item? Chame a gente no WhatsApp.",
      botao: "Ver material escolar",
      grupo: "material-escolar",
    },
  },
];
