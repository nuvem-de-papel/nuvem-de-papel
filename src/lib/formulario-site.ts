// Formularios publicos do site: Contato e Trabalhe conosco (24/12/2026).
// Decisao do Joaquim (opcao "a"): cada envio vira um e-mail para a caixa da
// loja (contato@), com Reply-To da pessoa e o curriculo anexado. Sem tabela
// nova: a trilha fica em email_messages (related_entity abaixo).
// Funcoes puras aqui; as server actions ficam em src/app/contato e
// src/app/trabalhe-conosco.

export const DESTINO_PADRAO = "contato@nuvemdepapel.com.br";
export const ENTIDADE_CONTATO = "contato_site";
export const ENTIDADE_TRABALHE = "trabalhe_conosco";

// Robo: campo invisivel preenchido ou envio mais rapido que uma pessoa.
export const CAMPO_ARMADILHA = "site";
export const TEMPO_MINIMO_MS = 3000;

// Curriculo: a server action aceita ate 4 MB (next.config.mjs) e a Vercel 4,5 MB.
export const MAX_CURRICULO = 3 * 1024 * 1024;

export type Assunto = { id: string; rotulo: string; grupoAjuda?: string; pedePedido?: boolean };

// grupoAjuda = id do grupo em src/lib/ajuda.ts (a pagina mostra as perguntas dele).
export const ASSUNTOS: Assunto[] = [
  { id: "produtos", rotulo: "Dúvida sobre um produto", grupoAjuda: "produtos" },
  { id: "pagamento", rotulo: "Pedido e pagamento", grupoAjuda: "pagamento", pedePedido: true },
  { id: "entrega", rotulo: "Entrega e frete", grupoAjuda: "entrega", pedePedido: true },
  { id: "trocas", rotulo: "Troca ou devolução", grupoAjuda: "trocas", pedePedido: true },
  { id: "empresas", rotulo: "Compras para empresa ou revenda" },
  { id: "sugestao", rotulo: "Sugestão ou elogio" },
  { id: "outro", rotulo: "Outro assunto" },
];

export const AREAS: string[] = [
  "Loja e atendimento",
  "Vendas",
  "Estoque e expedição",
  "Marketing e redes sociais",
  "Administrativo e financeiro",
  "Outra área",
];

export type ResultadoForm = { ok: true } | { ok: false; erro: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function limpar(valor: unknown, max: number): string {
  return String(valor ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);
}

export function ehEmail(valor: string): boolean {
  return valor.length <= 200 && EMAIL_RE.test(valor);
}

// Telefone brasileiro: 10 ou 11 digitos (com DDD), aceita +55 na frente.
export function telefoneValido(valor: string): boolean {
  let d = valor.replace(/\D/g, "");
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11;
}

export function pareceRobo(armadilha: string, inicioMs: number, agoraMs = Date.now()): boolean {
  if (armadilha) return true;
  if (!Number.isFinite(inicioMs) || inicioMs <= 0) return true;
  return agoraMs - inicioMs < TEMPO_MINIMO_MS;
}

// Tipo do curriculo pelos primeiros bytes (nao confia so no nome do arquivo).
export function tipoCurriculo(nome: string, inicio: Uint8Array): { ext: string; mime: string } | null {
  const ext = (nome.split(".").pop() ?? "").toLowerCase();
  const b = inicio;
  const pdf = b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
  const zip = b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04; // PK (docx)
  const ole = b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0; // doc antigo
  if (ext === "pdf" && pdf) return { ext, mime: "application/pdf" };
  if (ext === "docx" && zip)
    return { ext, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  if (ext === "doc" && ole) return { ext, mime: "application/msword" };
  return null;
}

// Nome do anexo: "curriculo-maria-silva.pdf" (sem acento, sem espaco).
export function nomeCurriculo(nomePessoa: string, ext: string): string {
  const base = nomePessoa
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `curriculo-${base || "candidato"}.${ext}`;
}

export function escaparHtml(valor: string): string {
  return valor
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Corpo do e-mail: titulo e uma tabela rotulo | valor (quebra de linha mantida).
export function montarHtml(titulo: string, campos: [string, string][], rodape: string): string {
  const linhas = campos
    .filter(([, v]) => v)
    .map(
      ([r, v]) =>
        `<tr><th style="text-align:left;vertical-align:top;padding:6px 12px 6px 0;color:#555;white-space:nowrap">${escaparHtml(r)}</th>` +
        `<td style="padding:6px 0">${escaparHtml(v).replace(/\r?\n/g, "<br>")}</td></tr>`
    )
    .join("");
  return (
    `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111">` +
    `<h2 style="margin:0 0 12px">${escaparHtml(titulo)}</h2>` +
    `<table style="border-collapse:collapse">${linhas}</table>` +
    `<p style="margin-top:18px;color:#666;font-size:13px">${escaparHtml(rodape)}</p></div>`
  );
}

// Limite por endereco IP, na memoria da instancia (5 envios a cada 10 minutos).
// O teto geral por hora, que vale entre instancias, fica na server action.
const JANELA_MS = 10 * 60 * 1000;
const MAX_POR_IP = 5;
const envios = new Map<string, number[]>();

export function passouDoLimite(ip: string, agoraMs = Date.now()): boolean {
  const lista = (envios.get(ip) ?? []).filter((t) => agoraMs - t < JANELA_MS);
  if (lista.length >= MAX_POR_IP) {
    envios.set(ip, lista);
    return true;
  }
  lista.push(agoraMs);
  envios.set(ip, lista);
  if (envios.size > 5000) envios.clear();
  return false;
}

export const TETO_POR_HORA = 40;

// Envio repetido (28/12/2026): em 24/12 o Contato chegou 2 vezes em producao
// (2 chamadas da server action, 10 s de diferenca, 1 clique so). Mensagem
// igual (mesmo assunto, mesmo corpo, mesmo Reply-To) dentro da janela e que
// nao falhou conta como repeticao: a tela diz "enviado" e nada sai de novo.
export const JANELA_REPETICAO_MS = 2 * 60 * 1000;

export type EnvioAnterior = { html: string | null; reply_to: string[] | null; status: string | null };

export function ehRepeticao(anteriores: EnvioAnterior[], html: string, replyTo: string): boolean {
  return anteriores.some(
    (a) => a.status !== "failed" && a.html === html && (a.reply_to ?? []).includes(replyTo)
  );
}
