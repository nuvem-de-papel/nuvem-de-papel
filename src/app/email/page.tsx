import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { PAPEIS_GESTAO } from "@/lib/rbac";
import { UUID_RE, contasVisiveis, usuarioEmail } from "@/lib/email-acesso";
import { ClienteEmail } from "@/components/email/cliente/ClienteEmail";
import type {
  Acesso,
  Contagens,
  Gestor,
  ItemLista,
  MensagemAberta,
  Pasta,
  Regra,
} from "@/components/email/cliente/tipos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "E-mail - Nuvem de Papel",
  description: "Cliente de e-mail do painel: contas da loja, Gmail e Outlook.",
};

type Busca = { conta?: string; pasta?: string; q?: string; filtro?: string; m?: string; aviso?: string };

const COLUNAS_LISTA =
  "id, direction, status, folder, folder_id, from_email, from_name, to_emails, subject, text, attachments, read_at, starred, created_at, error";

function resumo(texto: string | null): string {
  return String(texto ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
}

export default async function EmailPage({ searchParams }: { searchParams: Busca }) {
  const u = await usuarioEmail();
  if (!u) redirect("/login?next=/email");

  const admin = createAdminClient();
  const contas = await contasVisiveis(u);
  const ativas = contas.filter((c) => c.active);
  const conta = ativas.find((c) => c.id === searchParams.conta) ?? ativas[0] ?? null;
  const pasta = String(searchParams.pasta || "inbox");
  const q = String(searchParams.q ?? "").trim().toLowerCase().slice(0, 100);
  const filtro = searchParams.filtro === "nao-lidas" || searchParams.filtro === "anexo" ? searchParams.filtro : "";

  let pastas: Pasta[] = [];
  let regras: Regra[] = [];
  let lista: ItemLista[] = [];
  let aberta: MensagemAberta | null = null;
  const contagens: Contagens = {};

  if (conta) {
    const [pastasRes, regrasRes, contRes] = await Promise.all([
      admin.from("email_folders").select("id, name, parent_id").eq("account_id", conta.id).order("name"),
      admin
        .from("email_rules")
        .select("id, match_type, pattern, action, folder_id")
        .eq("account_id", conta.id)
        .order("created_at"),
      admin
        .from("email_messages")
        .select("folder, folder_id, status, direction, read_at")
        .eq("account_id", conta.id)
        .or("read_at.is.null,status.in.(draft,queued,failed)")
        .limit(5000),
    ]);
    pastas = (pastasRes.data ?? []) as Pasta[];
    regras = (regrasRes.data ?? []) as Regra[];
    for (const m of contRes.data ?? []) {
      if (m.status === "draft" && m.folder === "drafts") contagens.drafts = (contagens.drafts ?? 0) + 1;
      else if (m.direction === "outbound" && ["queued", "failed"].includes(m.status) && m.folder !== "trash") {
        contagens.outbox = (contagens.outbox ?? 0) + 1;
      } else if (m.direction === "inbound" && !m.read_at) {
        const chave = m.folder === "custom" ? (m.folder_id as string) : m.folder;
        contagens[chave] = (contagens[chave] ?? 0) + 1;
      }
    }

    let consulta = admin
      .from("email_messages")
      .select(COLUNAS_LISTA)
      .eq("account_id", conta.id)
      .order("created_at", { ascending: false })
      .limit(q || filtro ? 500 : 200);
    if (pasta === "starred") consulta = consulta.eq("starred", true).neq("folder", "trash");
    else if (pasta === "all") consulta = consulta.not("folder", "in", "(trash,spam,drafts)");
    else if (pasta === "outbox") {
      consulta = consulta.eq("direction", "outbound").in("status", ["queued", "failed"]).neq("folder", "trash");
    } else if (pasta === "sent") consulta = consulta.eq("folder", "sent").not("status", "in", "(queued,failed)");
    else if (UUID_RE.test(pasta)) consulta = consulta.eq("folder", "custom").eq("folder_id", pasta);
    else consulta = consulta.eq("folder", ["inbox", "drafts", "archive", "spam", "trash"].includes(pasta) ? pasta : "inbox");

    const { data } = await consulta;
    lista = (data ?? []).map((m) => ({ ...(m as unknown as ItemLista), resumo: resumo((m as { text: string | null }).text) }));
    if (filtro === "nao-lidas") lista = lista.filter((m) => m.direction === "inbound" && !m.read_at);
    if (filtro === "anexo") lista = lista.filter((m) => (m.attachments ?? []).length > 0);
    if (q) {
      lista = lista.filter((m) =>
        [m.subject, m.from_email, m.from_name, m.resumo, ...(m.to_emails ?? []), ...(m.attachments ?? []).map((a) => a.filename)]
          .some((v) => String(v ?? "").toLowerCase().includes(q))
      );
    }
    lista = lista.slice(0, 200);

    if (searchParams.m && UUID_RE.test(searchParams.m)) {
      const { data: m } = await admin
        .from("email_messages")
        .select(`${COLUNAS_LISTA}, cc_emails, bcc_emails, reply_to, html, external_message_id, account_id, tenant_id`)
        .eq("id", searchParams.m)
        .maybeSingle();
      const linha = m as unknown as (MensagemAberta & { tenant_id: string }) | null;
      if (linha && linha.tenant_id === u.tenantId && contas.some((c) => c.id === linha.account_id)) {
        const resto: Partial<typeof linha> = { ...linha };
        delete resto.tenant_id;
        aberta = { ...(resto as MensagemAberta), resumo: resumo(linha.text) };
      }
    }
  }

  let gestores: Gestor[] = [];
  let acessos: Acesso[] = [];
  if (u.master) {
    const [gRes, aRes] = await Promise.all([
      admin
        .from("profiles")
        .select("id, full_name, email, role, status")
        .eq("tenant_id", u.tenantId)
        .eq("status", "ativo")
        .in("role", PAPEIS_GESTAO),
      admin
        .from("email_account_access")
        .select("account_id, user_id")
        .in("account_id", contas.map((c) => c.id).length ? contas.map((c) => c.id) : ["00000000-0000-0000-0000-000000000000"]),
    ]);
    // o master já vê todas: a chave só faz sentido para os outros papéis
    gestores = (gRes.data ?? []).filter((g) => g.role !== "master").map((g) => ({ id: g.id, nome: g.full_name || g.email || "Usuário", email: g.email }));
    acessos = (aRes.data ?? []) as Acesso[];
  }

  return (
    <ClienteEmail
      eu={{ id: u.id, nome: u.nome || u.email || "Você", email: u.email, master: u.master }}
      contas={contas}
      contaId={conta?.id ?? null}
      pasta={pasta}
      q={q}
      filtro={filtro}
      lista={lista}
      aberta={aberta}
      pastas={pastas}
      regras={regras}
      contagens={contagens}
      gestores={gestores}
      acessos={acessos}
      aviso={searchParams.aviso ?? null}
    />
  );
}
