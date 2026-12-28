import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { NUVEM_DE_PAPEL_TENANT_ID } from "@/lib/tenant";
import { enviarEmail, type AnexoEnvio } from "@/lib/email";
import {
  DESTINO_PADRAO,
  ENTIDADE_CONTATO,
  ENTIDADE_TRABALHE,
  JANELA_REPETICAO_MS,
  TETO_POR_HORA,
  ehRepeticao,
  passouDoLimite,
} from "@/lib/formulario-site";

// Parte de servidor dos formularios publicos (24/12/2026): limite de envios e
// o e-mail para a caixa da loja. CONTATO_DESTINO troca o endereco (opcional).

export function destinoFormularios(): string {
  return (process.env.CONTATO_DESTINO || DESTINO_PADRAO).trim().toLowerCase();
}

function ipDoPedido(): string {
  const h = headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "sem-ip";
}

// Teto geral: os dois formularios juntos, na ultima hora (vale entre instancias).
async function tetoGeralAtingido(): Promise<boolean> {
  const admin = createAdminClient();
  const desde = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await admin
    .from("email_messages")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .in("related_entity", [ENTIDADE_CONTATO, ENTIDADE_TRABALHE])
    .gte("created_at", desde);
  if (error) {
    console.error("[formulario] contagem falhou:", error.message);
    return false;
  }
  return (count ?? 0) >= TETO_POR_HORA;
}

// Mesma mensagem enviada ha pouco (ver ehRepeticao). Se a consulta falhar,
// segue o envio: melhor chegar repetido do que nao chegar.
async function jaEnviadaHaPouco(e: Envio): Promise<boolean> {
  const admin = createAdminClient();
  const desde = new Date(Date.now() - JANELA_REPETICAO_MS).toISOString();
  const { data, error } = await admin
    .from("email_messages")
    .select("html, reply_to, status")
    .eq("tenant_id", NUVEM_DE_PAPEL_TENANT_ID)
    .eq("direction", "outbound")
    .eq("related_entity", e.entidade)
    .eq("subject", e.assunto)
    .gte("created_at", desde)
    .limit(10);
  if (error) {
    console.error("[formulario] checagem de repeticao falhou:", error.message);
    return false;
  }
  return ehRepeticao(data ?? [], e.html, e.replyTo);
}

export type Envio = {
  entidade: typeof ENTIDADE_CONTATO | typeof ENTIDADE_TRABALHE;
  assunto: string;
  html: string;
  replyTo: string;
  anexos?: AnexoEnvio[];
};

export async function enviarFormulario(e: Envio): Promise<{ ok: true } | { ok: false; erro: string }> {
  const ocupado = "Recebemos muitas mensagens agora. Tente de novo em alguns minutos ou fale com a loja pelo WhatsApp.";
  if (passouDoLimite(ipDoPedido())) return { ok: false, erro: ocupado };
  if (await tetoGeralAtingido()) return { ok: false, erro: ocupado };
  if (await jaEnviadaHaPouco(e)) {
    console.info(`[formulario] ${e.entidade} repetido em ${JANELA_REPETICAO_MS / 1000}s: nao reenviado`);
    return { ok: true };
  }
  const r = await enviarEmail(destinoFormularios(), e.assunto, e.html, {
    replyTo: e.replyTo,
    relatedEntity: e.entidade,
    anexos: e.anexos,
  });
  if (!r.ok) {
    console.error(`[formulario] ${e.entidade} nao enviado: ${r.motivo}`);
    return { ok: false, erro: "Não conseguimos enviar agora. Tente de novo ou fale com a loja pelo WhatsApp." };
  }
  return { ok: true };
}
