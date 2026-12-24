// Pecas do blog (24/12/2026): texto com negrito, cartao, filtro de categorias
// e corpo do artigo. Componentes de servidor, sem JavaScript no navegador.
import Link from "next/link";
import {
  CATEGORIAS,
  INSTAGRAM_URL,
  WHATSAPP_URL,
  categoriaPorSlug,
  dataBr,
  urlGrupo,
  urlPost,
  type Post,
} from "@/lib/blog";

// "**negrito**" vira <strong>; o resto e texto puro.
export function TextoBlog({ texto }: { texto: string }) {
  const partes = texto.split(/\*\*(.+?)\*\*/g);
  return <>{partes.map((p, i) => (i % 2 === 1 ? <strong key={i}>{p}</strong> : p))}</>;
}

export function FiltroCategorias({ atual }: { atual?: string }) {
  return (
    <nav className="blog-filtro" aria-label="Categorias do blog">
      <Link href="/blog" aria-current={!atual ? "page" : undefined}>Todos</Link>
      {CATEGORIAS.map((c) => (
        <Link key={c.slug} href={`/blog/${c.slug}`} aria-current={atual === c.slug ? "page" : undefined}>
          {c.nome}
        </Link>
      ))}
    </nav>
  );
}

export function CartaoPost({ p, destaque = false }: { p: Post; destaque?: boolean }) {
  const cat = categoriaPorSlug(p.categoria);
  return (
    <li className={destaque ? "blog-card blog-card-destaque" : "blog-card"}>
      <div className="blog-capa" aria-hidden="true">{p.icone}</div>
      {destaque && <p className="blog-selo">Mais recente</p>}
      <p className="blog-cat">
        <Link href={`/blog/${p.categoria}`}>{cat?.nome}</Link>
      </p>
      <h2>
        <Link href={urlPost(p)}>{p.titulo}</Link>
      </h2>
      <p className="blog-data">{dataBr(p.data)}</p>
      <p>{p.resumo}</p>
      <p>
        <Link href={urlPost(p)}>Ler artigo</Link>
      </p>
    </li>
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
        <div className="blog-capa" aria-hidden="true">{p.icone}</div>
        <p className="blog-cat">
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
