"use client";
// Video do hero (24/12/2026). Sem som e em loop. Fica parado (so o poster) quando o
// sistema pede menos movimento ou quando a pessoa liga "Parar animacoes" na
// Acessibilidade (classe a11y-sem-animacao no <html>).
import { useEffect, useRef } from "react";

export function VideoHero({ src, poster, className = "pagina-hero-video" }: { src: string; poster?: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    // O React nao escreve o atributo muted no HTML do servidor; sem ele o navegador nao toca sozinho.
    v.muted = true;
    const menosMovimento = window.matchMedia("(prefers-reduced-motion: reduce)");
    const ajustar = () => {
      const parar = menosMovimento.matches || document.documentElement.classList.contains("a11y-sem-animacao");
      if (parar) v.pause();
      else v.play().catch(() => {});
    };
    ajustar();
    menosMovimento.addEventListener("change", ajustar);
    const obs = new MutationObserver(ajustar);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      menosMovimento.removeEventListener("change", ajustar);
      obs.disconnect();
    };
  }, []);

  return (
    <video
      ref={ref}
      className={className}
      src={src}
      poster={poster}
      muted
      loop
      playsInline
      preload="metadata"
      aria-hidden="true"
      tabIndex={-1}
    />
  );
}
