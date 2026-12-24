// Reply-To de um e-mail recebido (24/12/2026). Os formularios do site (Contato
// e Trabalhe conosco) chegam na caixa com o remetente do sistema e o e-mail da
// pessoa no Reply-To; o botao Responder da Caixa usa este endereco, como o
// Gmail e o Outlook. Aceita os cabecalhos como objeto ({ "reply-to": "..." })
// ou como lista ([{ name, value }]).

const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;

function valorDoCabecalho(headers: unknown): string {
  if (!headers) return "";
  if (Array.isArray(headers)) {
    const h = headers.find(
      (x) => x && typeof x === "object" && String((x as { name?: unknown }).name ?? "").toLowerCase() === "reply-to"
    ) as { value?: unknown } | undefined;
    return h ? String(h.value ?? "") : "";
  }
  if (typeof headers === "object") {
    for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
      if (k.toLowerCase() === "reply-to") return Array.isArray(v) ? v.map(String).join(", ") : String(v ?? "");
    }
  }
  return "";
}

// Campo reply_to da Resend (lista ou texto) primeiro; sem ele, o cabecalho.
export function replyToDoRecebido(email: { reply_to?: unknown; headers?: unknown }): string[] {
  const campo = Array.isArray(email.reply_to) ? email.reply_to.map(String).join(", ") : typeof email.reply_to === "string" ? email.reply_to : "";
  const doCampo = campo ? separar(campo) : [];
  return doCampo.length ? doCampo : lerReplyTo(email.headers);
}

export function lerReplyTo(headers: unknown): string[] {
  const bruto = valorDoCabecalho(headers);
  return bruto ? separar(bruto) : [];
}

function separar(bruto: string): string[] {
  const saida: string[] = [];
  for (const parte of bruto.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
    const m = /<([^>]+)>/.exec(parte);
    const email = (m ? m[1] : parte).trim().replace(/^"|"$/g, "").toLowerCase();
    if (EMAIL_RE.test(email) && !saida.includes(email)) saida.push(email);
    if (saida.length >= 5) break;
  }
  return saida;
}
