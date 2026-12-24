// Artigos 01 a 06 do blog (24/12/2026). Fonte: docs/blog/posts/.
// Ajustes sobre o texto original: sem cupom nem newsletter (decisao 1a),
// CTA para a colecao da loja + WhatsApp, "Itens citados" com links da loja.
import type { Post } from "@/lib/blog";

export const ARTIGOS_A: Post[] = [
  {
    slug: "origem-papelaria-divertida-kawaii",
    categoria: "cultura-e-tendencias",
    semana: 1,
    titulo: "De onde vem a papelaria divertida? A história da estética kawaii",
    tituloSeo: "De onde vem a papelaria divertida? A história da estética kawaii que transformou nossa rotina",
    descricao: "Como a cultura kawaii e o design lúdico transformaram itens comuns de escritório na papelaria divertida que conquista estudantes.",
    resumo: "Do Japão dos anos 1970 até a sua mesa: por que itens fofos e coloridos deixam a rotina mais leve.",
    data: "2026-12-24",
    icone: "🌸",
    abertura: [
      "A papelaria divertida nasceu no Japão, nos anos 1970, com a cultura kawaii.",
      "Ela une a utilidade do dia a dia ao prazer visual.",
      "Se você sorri ao escolher uma caneta decorada, já faz parte desse movimento.",
    ],
    blocos: [
      {
        titulo: "A raiz japonesa: o nascimento do kawaii",
        paragrafos: [
          "Na década de 1970, jovens estudantes japonesas começaram a escrever com letras arredondadas.",
          "Elas enfeitavam o texto com pequenos corações, estrelas e rostinhos.",
          "A indústria percebeu que o público queria mais do que objetos funcionais: queria itens que despertassem afeto.",
          "Assim surgiram as borrachas em formato de comida, as lapiseiras ilustradas e os blocos de notas temáticos.",
          "Kawaii quer dizer \"fofo\" ou \"adorável\". A palavra virou sinônimo de bem-estar nos estudos e no trabalho.",
        ],
      },
      {
        titulo: "Por que a papelaria criativa funciona?",
        paragrafos: ["O ambiente visual muda a nossa vontade de começar uma tarefa. Quando estudar ganha cor e leveza:"],
        lista: {
          tipo: "pontos",
          itens: [
            "**Aumenta a constância:** dá prazer abrir o caderno ou o planner todos os dias.",
            "**Facilita a memorização:** cores e adesivos ajudam a separar o que é mais importante.",
            "**Vira um presente com significado:** um kit de papelaria é um carinho acessível.",
          ],
        },
      },
      {
        titulo: "Como começar em 3 passos",
        lista: {
          tipo: "numeros",
          itens: [
            "**Um planner semanal** para ver os compromissos sem sobrecarga.",
            "**Canetas de ponta fina ou em gel**, com escrita macia.",
            "**Marca-textos em tons pastéis** para destacar prioridades sem poluir a página.",
          ],
        },
      },
    ],
    itens: [
      { nome: "Planners e agendas", grupo: "papeis-e-agendas" },
      { nome: "Canetas em gel e ponta fina", grupo: "lapis-e-canetas" },
      { nome: "Marca-textos pastéis", grupo: "lapis-e-canetas" },
    ],
    cta: {
      titulo: "Quer deixar a sua rotina mais leve e criativa?",
      texto: "Na Nuvem de Papel você encontra planners, canetas e marca-textos escolhidos a dedo para os estudos e o home office.",
      botao: "Explorar a papelaria divertida",
    },
  },
  {
    slug: "como-montar-planner-semanal",
    categoria: "organizacao-e-estudos",
    semana: 2,
    titulo: "Como montar um planner semanal que você realmente vai usar",
    tituloSeo: "Como montar um planner semanal que você realmente vai usar",
    descricao: "Passo a passo simples para montar o seu planner semanal sem sobrecarga, manter a constância e concluir as prioridades.",
    resumo: "Três prioridades, compromissos separados das tarefas e 5 minutos no domingo: o planner que não fica na gaveta.",
    data: "2026-12-24",
    icone: "🗓️",
    abertura: [
      "O planner que funciona é o que mostra só o que importa na semana.",
      "O erro mais comum é tentar preencher cada minuto do dia.",
      "Em pouco tempo a agenda vira culpa e fica esquecida na gaveta.",
    ],
    blocos: [
      {
        titulo: "1. Escolha 3 prioridades da semana",
        paragrafos: [
          "Antes das tarefas pequenas, escreva no topo da página as **três entregas principais** da semana.",
          "Todo o resto é bônus.",
        ],
      },
      {
        titulo: "2. Separe compromissos de tarefas",
        lista: {
          tipo: "pontos",
          itens: [
            "**Compromissos** têm dia e hora: reuniões, aulas e consultas.",
            "**Tarefas** cabem em qualquer horário livre: responder e-mails, revisar um capítulo, comprar material.",
          ],
        },
      },
      {
        titulo: "3. Use cores com moderação",
        paragrafos: [
          "Escolha no máximo três marca-textos.",
          "Uma cor para trabalho ou estudos, outra para a vida pessoal e a terceira para o que é urgente.",
        ],
      },
      {
        titulo: "4. Feche a semana em 5 minutos no domingo",
        paragrafos: [
          "Olhe a semana seguinte e passe para ela o que ficou pendente, sem cobrança.",
          "Deixe o planner aberto na mesa para começar a segunda-feira com clareza.",
        ],
      },
    ],
    itens: [
      { nome: "Planner semanal de mesa", grupo: "papeis-e-agendas" },
      { nome: "Marca-textos em tons pastéis", grupo: "lapis-e-canetas" },
      { nome: "Adesivos para checklist", grupo: "adesivos-e-presentes" },
    ],
    cta: {
      titulo: "Tudo pronto para tirar os planos do papel?",
      texto: "Conheça os planners e as agendas da Nuvem de Papel e comece a semana mais leve.",
      botao: "Ver planners e agendas",
      grupo: "papeis-e-agendas",
    },
  },
  {
    slug: "ponta-05-07-ou-brush-qual-caneta-escolher",
    categoria: "guia-de-materiais",
    semana: 3,
    titulo: "Ponta 0.5mm, 0.7mm ou brush: qual caneta escolher para cada uso?",
    tituloSeo: "Ponta 0.5mm, 0.7mm ou brush: qual caneta escolher para cada uso?",
    descricao: "A diferença entre canetas 0.5mm, 0.7mm e ponta brush, para escolher o traço ideal para escrita, resumos, títulos e lettering.",
    resumo: "Letra pequena, escrita rápida ou títulos caprichados: a ponta certa para cada uso.",
    data: "2026-12-24",
    icone: "🖊️",
    abertura: [
      "Use 0.5mm para letra pequena, 0.7mm para escrever rápido e brush para títulos.",
      "A espessura da ponta muda a escrita e a leitura do caderno.",
      "A escolha certa evita borrões, mão cansada e letra apertada.",
    ],
    blocos: [
      {
        titulo: "Ponta 0.5mm: precisão e organização",
        lista: {
          tipo: "pontos",
          itens: [
            "Ideal para quem tem **letra pequena** ou escreve em espaço curto: planners, agendas e margens de livros.",
            "Ótima para tabelas, checklists e resumos detalhados.",
          ],
        },
      },
      {
        titulo: "Ponta 0.7mm: maciez e fluidez",
        lista: {
          tipo: "pontos",
          itens: [
            "Perfeita para **escrita rápida e contínua**, como anotações de aula e de reunião.",
            "Desliza fácil e deixa a cor mais viva no papel.",
          ],
        },
      },
      {
        titulo: "Ponta brush: destaque e criatividade",
        lista: {
          tipo: "pontos",
          itens: [
            "A ponta é flexível: o traço engrossa conforme a pressão da mão.",
            "Indicada para **títulos, divisórias de caderno, lettering e marcações visuais**.",
          ],
        },
      },
      {
        titulo: "Como montar um estojo equilibrado",
        paragrafos: [
          "Junte duas canetas **0.5mm ou 0.7mm**, em preto ou azul, para o texto corrido.",
          "Some duas **pontas brush ou marca-textos** para dar destaque aos títulos.",
        ],
      },
    ],
    itens: [
      { nome: "Canetas em gel e ponta fina", grupo: "lapis-e-canetas" },
      { nome: "Canetas brush", grupo: "lapis-e-canetas" },
      { nome: "Estojos", grupo: "material-escolar" },
    ],
    cta: {
      titulo: "Qual é o seu traço favorito?",
      texto: "Monte o seu estojo ideal com as canetas em gel, ponta fina e brush da Nuvem de Papel.",
      botao: "Ver lápis e canetas",
      grupo: "lapis-e-canetas",
    },
  },
  {
    slug: "ideias-presentes-papelaria-criativa",
    categoria: "presentes-e-inspiracao",
    semana: 4,
    titulo: "7 ideias de presentes de papelaria criativa que fogem do óbvio",
    tituloSeo: "7 ideias de presentes de papelaria criativa que fogem do óbvio",
    descricao: "Procurando um presente útil, bonito e acessível? Veja 7 combinações de papelaria criativa para surpreender em qualquer ocasião.",
    resumo: "Sete kits fáceis de montar, do começo de semana ao home office, para acertar no presente.",
    data: "2026-12-24",
    icone: "🎁",
    abertura: [
      "Papelaria criativa é um presente que a pessoa usa todos os dias.",
      "É bonita, útil e cabe em vários bolsos.",
      "Veja sete combinações para montar em minutos.",
    ],
    blocos: [
      {
        titulo: "7 combinações que encantam",
        lista: {
          tipo: "numeros",
          itens: [
            "**Kit Começo de Semana:** planner semanal, caneta em gel e bloco autoadesivo.",
            "**Kit Foco nos Estudos:** marca-textos pastéis, caneta 0.5mm e cartela de adesivos.",
            "**Kit Mesa Arrumada:** porta-canetas decorado, clipes temáticos e bloco de notas.",
            "**Kit Criatividade Livre:** caderno sem pauta ou pontilhado, 3 canetas coloridas e washi tape.",
            "**Kit Lembrancinha:** duas canetas divertidas e uma borracha temática num saquinho decorado.",
            "**Kit Home Office Leve:** checklist de mesa, marca-texto suave e caneta metálica.",
            "**Kit de uma cor só:** escolha um tom, como lilás, verde-menta ou rosa, e junte 4 itens dele.",
          ],
        },
      },
      {
        titulo: "Dica para embalar",
        paragrafos: [
          "Escreva um cartão à mão com a caneta nova do kit.",
          "Esse detalhe simples transforma o presente numa lembrança afetiva.",
        ],
      },
    ],
    itens: [
      { nome: "Adesivos e mimos", grupo: "adesivos-e-presentes" },
      { nome: "Planners e blocos", grupo: "papeis-e-agendas" },
      { nome: "Canetas coloridas", grupo: "lapis-e-canetas" },
    ],
    cta: {
      titulo: "Quer montar um presente em minutos?",
      texto: "Navegue pelos adesivos, mimos e canetas da Nuvem de Papel. Para montar um kit, chame a gente no WhatsApp.",
      botao: "Ver adesivos e presentes",
      grupo: "adesivos-e-presentes",
    },
  },
  {
    slug: "metodo-estudo-codigo-de-cores-marca-texto",
    categoria: "organizacao-e-estudos",
    semana: 5,
    titulo: "Método de estudo com código de cores: como usar marca-textos sem exagerar",
    tituloSeo: "Método de estudo com código de cores: como usar marca-textos sem exagerar",
    descricao: "Como aplicar o código de cores nos resumos com marca-textos, para memorizar melhor e revisar mais rápido.",
    resumo: "A regra das 3 cores para revisar uma página em segundos, sem pintar a folha inteira.",
    data: "2026-12-24",
    icone: "🖍️",
    abertura: [
      "Use só três cores, cada uma com uma função fixa.",
      "Quando a página inteira está pintada, nada se destaca.",
      "Com uma legenda simples, você revisa uma folha em segundos.",
    ],
    blocos: [
      {
        titulo: "A regra das 3 cores",
        paragrafos: ["Dê uma função para cada tom e mantenha a mesma lógica no caderno inteiro:"],
        lista: {
          tipo: "pontos",
          itens: [
            "**Cor 1 (amarelo ou pêssego):** conceitos principais e definições.",
            "**Cor 2 (azul ou verde pastel):** datas, números, fórmulas e exemplos.",
            "**Cor 3 (rosa ou lilás):** pontos de atenção, dúvidas e o que cai na prova.",
          ],
        },
      },
      {
        titulo: "Por que tons pastéis funcionam melhor?",
        paragrafos: [
          "Cores suaves destacam a informação sem cansar a vista.",
          "Isso ajuda nas sessões longas de leitura e revisão.",
        ],
      },
      {
        titulo: "Passo a passo para aplicar hoje",
        lista: {
          tipo: "numeros",
          itens: [
            "Leia o parágrafo inteiro primeiro, **sem marcar nada**.",
            "Volte e marque só a palavra-chave ou a frase central.",
            "Escreva a sua legenda de cores no topo da primeira folha do caderno.",
          ],
        },
      },
    ],
    itens: [
      { nome: "Marca-textos pastéis", grupo: "lapis-e-canetas" },
      { nome: "Cadernos", grupo: "cadernos" },
    ],
    cta: {
      titulo: "Deixe as revisões mais leves e visuais",
      texto: "Escolha os seus marca-textos pastéis e temáticos na Nuvem de Papel.",
      botao: "Ver marca-textos",
      grupo: "lapis-e-canetas",
    },
  },
  {
    slug: "o-que-e-gramatura-de-papel-75g-90g-120g",
    categoria: "guia-de-materiais",
    semana: 6,
    titulo: "O que é gramatura de papel (75g, 90g, 120g) e por que a tinta atravessa a folha?",
    tituloSeo: "O que é gramatura de papel (75g, 90g, 120g) e por que a tinta atravessa a folha?",
    descricao: "O que significa a gramatura (g/m²) e qual papel escolher para a caneta e o marca-texto não passarem para o verso.",
    resumo: "75g, 90g ou 120g: o papel certo para a tinta não manchar o verso da folha.",
    data: "2026-12-24",
    icone: "📄",
    abertura: [
      "Quanto maior a gramatura, mais encorpado o papel e menos a tinta atravessa.",
      "Na maioria das vezes, a mancha no verso não é culpa da caneta.",
      "É o papel que está fino demais para ela.",
    ],
    blocos: [
      {
        titulo: "O que significa gramatura?",
        paragrafos: [
          "A gramatura é medida em **g/m²** e indica o peso e a densidade da folha.",
          "Quanto maior o número, mais grosso e resistente o papel tende a ser.",
        ],
      },
      {
        titulo: "Guia rápido para acertar na compra",
        lista: {
          tipo: "pontos",
          itens: [
            "**75g/m² (sulfite comum):** bom para esferográfica e lápis. Marca-texto muito úmido pode marcar o verso.",
            "**90g/m² (conforto do dia a dia):** ótimo para cadernos e planners. Segura bem caneta em gel e marca-texto leve.",
            "**120g/m² ou mais (alta gramatura):** perfeito para bullet journal, caneta brush, aquarela leve e colagem.",
          ],
        },
      },
      {
        titulo: "Como testar uma caneta nova",
        paragrafos: [
          "Faça um traço de teste no canto da última página do caderno.",
          "Espere alguns segundos e veja como o papel reage à tinta.",
        ],
      },
    ],
    itens: [
      { nome: "Cadernos", grupo: "cadernos" },
      { nome: "Blocos e papéis", grupo: "papeis-e-agendas" },
    ],
    cta: {
      titulo: "Escreva nos dois lados da folha sem manchas",
      texto: "Confira os cadernos e os blocos da Nuvem de Papel.",
      botao: "Ver cadernos",
      grupo: "cadernos",
    },
  },
];
