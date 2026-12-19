// Regras dos anexos enviados pela Caixa de e-mail. Arquivo puro (sem
// import): roda no navegador, antes do envio, e de novo no servidor.
// Limites (19/12/2026, pedido do Joaquim: 3 MB era pouco):
//  - até 20 arquivos e 25 MB somados. O navegador sobe cada arquivo direto
//    no Storage (link assinado), sem passar pela função da Vercel (que corta
//    em 4,5 MB); a Resend recebe o link do arquivo (campo path) e aceita até
//    40 MB por e-mail. Gmail aceita 25 MB; Outlook, 25 MB no envio em partes;
//  - executáveis e scripts recusados (a Resend também recusa esses tipos).

export const MAX_ANEXOS = 20;
export const MAX_BYTES_ANEXOS = 25 * 1024 * 1024;

const BLOQUEADAS = new Set([
  "exe", "bat", "cmd", "com", "msi", "msp", "scr", "pif", "cpl", "dll", "sys",
  "js", "jse", "vbs", "vbe", "wsf", "wsh", "ps1", "psm1", "hta", "jar", "lnk",
  "reg", "inf", "scf", "sh", "app", "gadget", "msc", "url",
]);

export type AnexoEntrada = { nome: string; tamanho: number };

export function extensao(nome: string): string {
  const base = (nome || "").split(/[\\/]/).pop() ?? "";
  const ponto = base.lastIndexOf(".");
  return ponto > 0 ? base.slice(ponto + 1).toLowerCase() : "";
}

export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

// Devolve a mensagem de erro para a tela, ou null quando a lista serve.
export function validarAnexos(anexos: AnexoEntrada[]): string | null {
  if (anexos.length > MAX_ANEXOS) return `No máximo ${MAX_ANEXOS} anexos por mensagem.`;
  let total = 0;
  for (const a of anexos) {
    if (!a.nome || a.tamanho <= 0) return "Arquivo vazio não pode ser anexado.";
    if (BLOQUEADAS.has(extensao(a.nome))) {
      return `Tipo de arquivo não permitido: ${a.nome}.`;
    }
    total += a.tamanho;
  }
  if (total > MAX_BYTES_ANEXOS) {
    return `Anexos somam ${tamanhoLegivel(total)}; o limite é ${MAX_BYTES_ANEXOS / (1024 * 1024)} MB.`;
  }
  return null;
}

// Nome seguro para o caminho no Storage (o nome original vai no e-mail).
export function nomeParaCaminho(nome: string): string {
  const base = (nome || "anexo").split(/[\\/]/).pop() ?? "anexo";
  return base.replace(/[^\w.\-]+/g, "_").replace(/^\.+/, "").slice(0, 80) || "anexo";
}

// Pasta no Storage onde o navegador sobe os anexos antes do envio. O
// servidor só aceita caminhos dentro da pasta do próprio usuário.
export function prefixoUpload(userId: string): string {
  return `envio/${userId}/`;
}
