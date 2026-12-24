// Pagina com video de fundo (24/12/2026): Sobre, Como navegar, Central de ajuda e Blog.
// O video fica atras da pagina inteira, com um veu claro para dar leitura ao texto.
import type { CSSProperties, ReactNode } from "react";
import { VideoHero } from "./VideoHero";

export type HeroNome = "sobre" | "como-navegar" | "ajuda" | "blog";

export function PaginaHero({
  video,
  titulo,
  chamada,
  className = "",
  children,
}: {
  video: HeroNome;
  titulo?: ReactNode; // sem titulo (artigo do blog), o <h1> fica dentro do conteudo
  chamada?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const estilo = { "--hero-poster": `url(/hero/${video}.jpg)` } as CSSProperties;
  return (
    <main className={`pagina-hero ${className}`.trim()} style={estilo}>
      <VideoHero src={`/hero/${video}.mp4`} poster={`/hero/${video}.jpg`} />
      <div className="pagina-hero-veu" aria-hidden="true" />
      <div className="pagina-hero-conteudo">
        {titulo && (
          <div className="pagina-hero-chamada">
            <h1>{titulo}</h1>
            {chamada && <p>{chamada}</p>}
          </div>
        )}
        {children}
      </div>
    </main>
  );
}
