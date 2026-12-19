"use client";

import { useRef, useState } from "react";

// Corpo do e-mail num iframe isolado (19/12/2026). Sandbox sem
// allow-scripts: nenhum script do e-mail roda. allow-same-origin só serve
// para a tela medir a altura do conteúdo (assim imprime inteiro). Links
// abrem em aba nova, sem enviar de onde veio. <meta refresh> é tirado.

const CABECALHO =
  '<base target="_blank"><meta name="referrer" content="no-referrer">' +
  "<style>body{font-family:'Open Sans',Arial,sans-serif;font-size:14px;color:#100d0d;margin:0;word-wrap:break-word}" +
  "img{max-width:100%;height:auto}pre{white-space:pre-wrap}</style>";

function escapar(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}

export function documentoDoEmail(html: string | null, texto: string | null): string {
  if (html && html.trim()) {
    const limpo = html.replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*>/gi, "");
    return /<head[^>]*>/i.test(limpo) ? limpo.replace(/<head[^>]*>/i, (h) => h + CABECALHO) : CABECALHO + limpo;
  }
  return `${CABECALHO}<pre style="font-family:inherit">${escapar(texto ?? "")}</pre>`;
}

export function CorpoMensagem({ html, texto, titulo }: { html: string | null; texto: string | null; titulo: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [altura, setAltura] = useState(240);

  function medir() {
    try {
      const doc = ref.current?.contentDocument;
      if (doc?.body) setAltura(Math.min(Math.max(doc.documentElement.scrollHeight, 120), 20000));
    } catch {
      /* sem acesso: fica a altura padrão */
    }
  }

  return (
    <iframe
      ref={ref}
      title={`Conteúdo: ${titulo}`}
      sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin"
      referrerPolicy="no-referrer"
      srcDoc={documentoDoEmail(html, texto)}
      onLoad={() => {
        medir();
        setTimeout(medir, 400);
      }}
      style={{ width: "100%", height: altura, border: 0, display: "block" }}
    />
  );
}
