// Blog da Nuvem de Papel (23/12/2026). Artigos no codigo, sem banco: para
// publicar um novo, acrescente um item em POSTS (o mais novo primeiro).
// Texto em frases curtas e diretas, para o VLibras ler bem.

export type Bloco = { titulo?: string; paragrafos: string[] };

export type Post = {
  slug: string;
  titulo: string;
  resumo: string;
  data: string; // AAAA-MM-DD
  icone: string;
  blocos: Bloco[];
  link: { texto: string; href: string };
};

export const POSTS: Post[] = [
  {
    slug: "organizar-a-semana-com-planner",
    titulo: "5 jeitos divertidos de organizar a semana com um planner",
    resumo: "Cores por assunto, adesivos de prioridade e a regra das 3 tarefas: ideias simples para a semana render mais.",
    data: "2026-12-23",
    icone: "🗓️",
    blocos: [
      {
        paragrafos: [
          "Organizar a semana não precisa ser chato.",
          "Com um planner, algumas canetas e uns adesivos, a rotina fica mais leve e mais bonita.",
          "Veja cinco ideias fáceis para começar hoje.",
        ],
      },
      {
        titulo: "1. Uma cor para cada assunto",
        paragrafos: [
          "Escolha uma cor para cada parte da vida: estudo, trabalho, casa e lazer.",
          "Use sempre a mesma cor de caneta ou de marca-texto para cada assunto.",
          "Em poucos dias, você bate o olho na página e já sabe como está a semana.",
        ],
      },
      {
        titulo: "2. Adesivos para o que é importante",
        paragrafos: [
          "Separe um adesivo para marcar o que não pode esquecer: provas, contas e aniversários.",
          "Uma estrela, um coração ou uma nuvem já resolvem.",
          "O adesivo chama a atenção e deixa a página mais divertida.",
        ],
      },
      {
        titulo: "3. A regra das 3 tarefas",
        paragrafos: [
          "Uma lista enorme cansa só de olhar.",
          "Escolha as 3 tarefas mais importantes de cada dia e escreva primeiro.",
          "Terminou as três? O resto é bônus.",
        ],
      },
      {
        titulo: "4. Um espaço para comemorar",
        paragrafos: [
          "No fim de cada dia, anote uma coisa boa que aconteceu.",
          "Pode ser uma tarefa concluída, um elogio ou um café gostoso.",
          "Ver as pequenas conquistas dá ânimo para a semana seguinte.",
        ],
      },
      {
        titulo: "5. Domingo é dia de planejar",
        paragrafos: [
          "Reserve 15 minutos no domingo para olhar a semana que vem.",
          "Anote os compromissos, escolha as cores e cole os adesivos.",
          "Na segunda-feira, você já começa sabendo o caminho.",
        ],
      },
    ],
    link: { texto: "Ver os produtos da loja", href: "/produtos" },
  },
  {
    slug: "caderno-com-a-sua-cara",
    titulo: "Caderno com a sua cara: canetas, marca-textos e adesivos",
    resumo: "Lettering simples, uma paleta de 3 cores e capa personalizada: o caderno vira um cantinho que dá vontade de abrir.",
    data: "2026-12-23",
    icone: "🖍️",
    blocos: [
      {
        paragrafos: [
          "Um caderno bonito dá mais vontade de estudar, anotar e criar.",
          "E não precisa ser artista para isso.",
          "Com poucos materiais, você deixa cada página com o seu jeito.",
        ],
      },
      {
        titulo: "Escolha uma paleta de 3 cores",
        paragrafos: [
          "Muitas cores juntas confundem a página.",
          "Escolha só 3: uma para títulos, uma para destaques e uma para detalhes.",
          "Tons pastel combinam entre si e cansam menos a vista.",
        ],
      },
      {
        titulo: "Títulos com lettering simples",
        paragrafos: [
          "Escreva o título com uma caneta de ponta fina.",
          "Depois, engrosse as linhas que descem em cada letra.",
          "Pronto: é o lettering mais fácil que existe, e fica lindo.",
        ],
      },
      {
        titulo: "Marca-texto com moderação",
        paragrafos: [
          "Grife só as palavras mais importantes, não a frase inteira.",
          "Assim, na hora de revisar, os olhos vão direto ao que importa.",
        ],
      },
      {
        titulo: "Adesivos e washi tape",
        paragrafos: [
          "Adesivos marcam o começo de cada matéria ou assunto.",
          "A fita washi decora as bordas e ainda segura bilhetes e fotos.",
          "Ela sai sem rasgar o papel, então dá para mudar quando quiser.",
        ],
      },
      {
        titulo: "Uma capa que é só sua",
        paragrafos: [
          "Cole uma foto, um recorte de revista ou o seu nome em letras grandes.",
          "A capa é a primeira coisa que você vê. Faça ela sorrir para você.",
        ],
      },
    ],
    link: { texto: "Ver os produtos da loja", href: "/produtos" },
  },
  {
    slug: "volta-as-aulas-sem-estresse",
    titulo: "Volta às aulas sem estresse: a lista de material criativa",
    resumo: "O básico que não pode faltar e os itens que deixam o estudo mais gostoso, com dicas para economizar.",
    data: "2026-12-23",
    icone: "🎒",
    blocos: [
      {
        paragrafos: [
          "A volta às aulas pode ser divertida.",
          "O segredo é comprar com calma e escolher itens que dão prazer de usar.",
          "Separamos a lista em três partes.",
        ],
      },
      {
        titulo: "O básico que não pode faltar",
        paragrafos: [
          "Cadernos ou fichário, lápis, borracha, apontador e régua.",
          "Canetas azul e preta, cola, tesoura sem ponta e lápis de cor.",
          "Confira sempre a lista da escola antes de comprar.",
        ],
      },
      {
        titulo: "Os itens que deixam o estudo mais gostoso",
        paragrafos: [
          "Um estojo bonito e espaçoso, que organiza tudo.",
          "Marca-textos em tons pastel para destacar o que é importante.",
          "Post-its coloridos para lembretes e um planner para as provas e trabalhos.",
        ],
      },
      {
        titulo: "Dicas para economizar",
        paragrafos: [
          "Antes de comprar, veja o que sobrou do ano passado.",
          "Muita coisa ainda está boa: réguas, tesouras e estojos.",
          "Etiquete tudo com o nome da criança. Assim, nada se perde na escola.",
        ],
      },
      {
        titulo: "Envolva quem vai estudar",
        paragrafos: [
          "Deixe a criança ou o estudante escolher as cores e os personagens.",
          "Quem escolhe o próprio material cuida melhor dele e estuda com mais vontade.",
        ],
      },
    ],
    link: { texto: "Ver os produtos da loja", href: "/produtos" },
  },
];

export function postPorSlug(slug: string): Post | undefined {
  return POSTS.find((p) => p.slug === slug);
}

export function dataBr(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}
