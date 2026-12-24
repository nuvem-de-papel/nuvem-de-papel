// Pecas do blog (24/12/2026): texto com negrito, menu lateral, cartao e corpo do artigo.
// Componentes de servidor; so o "Ver mais" e o video da capa rodam no navegador.
import Image from "next/image";
import Link from "next/link";
import { GradeVerMais } from "@/components/blog/GradeVerMais";
import { VideoHero } from "@/components/institucional/VideoHero";
import {
  CATEGORIAS,
  POSTS,
  INSTAGRAM_URL,
  WHATSAPP_URL,
  categoriaPorSlug,
  dataBr,
  postsDaCategoria,
  urlGrupo,
  urlPost,
  type Post,
} from "@/lib/blog";

// "**negrito**" vira <strong>; o resto e texto puro.
export function TextoBlog({ texto }: { texto: string }) {
  const partes = texto.split(/\*\*(.+?)\*\*/g);
  return <>{partes.map((p, i) => (i % 2 === 1 ? <strong key={i}>{p}</strong> : p))}</>;
}

// Menu lateral (24/12/2026, v2): as 4 categorias na ordem de CATEGORIAS e "Todos" por ultimo.
// Links de verdade (cada categoria tem endereco proprio, bom para o Google).
export function MenuBlog({ atual }: { atual?: string }) {
  const itens = [
    ...CATEGORIAS.map((c) => ({ href: `/blog/${c.slug}`, nome: c.nome, qtd: postsDaCategoria(c.slug).length, ativo: atual === c.slug })),
    { href: "/blog", nome: "Todos", qtd: POSTS.length, ativo: !atual },
  ];
  return (
    <nav className="blog-menu" aria-label="Categorias do blog">
      <p className="blog-menu-titulo">Assuntos</p>
      <ul>
        {itens.map((it) => (
          <li key={it.href}>
            <Link href={it.href} aria-current={it.ativo ? "page" : undefined}>
              {it.nome}
              <span className="blog-menu-qtd">{it.qtd} {it.qtd === 1 ? "artigo" : "artigos"}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Espaco da capa: imagem (capa), video curto (videoCapa) ou, sem os dois, o icone do artigo.
function MidiaCartao({ p }: { p: Post }) {
  if (p.videoCapa) return <VideoHero src={p.videoCapa} poster={p.capa} className="blog-card-video" />;
  if (p.capa) return <Image src={p.capa} alt="" fill sizes="(max-width: 520px) 100vw, (max-width: 860px) 50vw, 300px" />;
  return <>{p.icone}</>;
}

export function CartaoPost({ p }: { p: Post }) {
  const cat = categoriaPorSlug(p.categoria);
  return (
    <li className="blog-card">
      {/* a imagem leva ao mesmo artigo do titulo: fora do Tab e do leitor de tela para nao repetir o link */}
      <Link className="blog-card-midia" href={urlPost(p)} tabIndex={-1} aria-hidden="true">
        <MidiaCartao p={p} />
      </Link>
      <div className="blog-card-corpo">
        <p className={`blog-cat blog-cor-${p.categoria}`}>
          <Link href={`/blog/${p.categoria}`}>{cat?.nome}</Link>
        </p>
        <h2>
          <Link href={urlPost(p)}>{p.titulo}</Link>
        </h2>
        <p className="blog-data">
          <time dateTime={p.data}>{dataBr(p.data)}</time>
        </p>
      </div>
    </li>
  );
}

// Lista de cartoes: os 6 primeiros aparecem; "Ver mais" mostra o resto (todos ficam no HTML).
export function ListaPosts({ posts }: { posts: Post[] }) {
  return (
    <GradeVerMais total={posts.length}>
      {posts.map((p) => (
        <CartaoPost key={p.slug} p={p} />
      ))}
    </GradeVerMais>
  );
}

function ListaBloco({ lista }: { lista: NonNullable<Post["blocos"][number]["lista"]> }) {
  const itens = lista.itens.map((t) => (
    <li key={t}>
      <TextoBlog texto={t} />
    </li>
  ));
  if (lista.tipo === "numeros") return <ol>{itens}</ol>;
  return <ul className={lista.tipo === "checklist" ? "blog-checklist" : undefined}>{itens}</ul>;
}

export function CorpoArtigo({ p }: { p: Post }) {
  const cat = categoriaPorSlug(p.categoria);
  return (
    <article className="blog-artigo">
      <header>
        <p className={`blog-cat blog-cor-${p.categoria}`}>
          <Link href={`/blog/${p.categoria}`}>{cat?.nome}</Link>
        </p>
        <h1>{p.titulo}</h1>
        <p className="blog-data">
          <time dateTime={p.data}>{dataBr(p.data)}</time>
        </p>
        <div className="blog-abertura">
          {p.abertura.map((t) => (
            <p key={t}>
              <TextoBlog texto={t} />
            </p>
          ))}
        </div>
      </header>

      {p.youtube && (
        <div className="blog-youtube">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(p.youtube)}`}
            title={`Vídeo: ${p.titulo}`}
            loading="lazy"
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      )}

      {p.blocos.map((b) => (
        <section key={b.titulo}>
          <h2>{b.titulo}</h2>
          {b.paragrafos?.map((t) => (
            <p key={t}>
              <TextoBlog texto={t} />
            </p>
          ))}
          {b.lista && <ListaBloco lista={b.lista} />}
          {b.fechamento?.map((t) => (
            <p key={t}>
              <TextoBlog texto={t} />
            </p>
          ))}
        </section>
      ))}

      <aside className="blog-itens" aria-labelledby="itens-citados">
        <h2 id="itens-citados">Itens citados neste artigo</h2>
        <ul>
          {p.itens.map((it) => (
            <li key={it.nome}>
              <Link href={urlGrupo(it.grupo)}>{it.nome}</Link>
            </li>
          ))}
        </ul>
      </aside>

      <section className="blog-cta-final" aria-labelledby="cta-final">
        <h2 id="cta-final">{p.cta.titulo}</h2>
        <p>{p.cta.texto}</p>
        <p className="blog-cta-botoes">
          <Link className="blog-botao" href={urlGrupo(p.cta.grupo)}>{p.cta.botao}</Link>
          <a className="blog-botao blog-botao-whats" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
            Falar no WhatsApp
          </a>
          {p.cta.instagram && (
            <a className="blog-botao blog-botao-insta" href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
              Seguir no Instagram
            </a>
          )}
        </p>
      </section>
    </article>
  );
}
