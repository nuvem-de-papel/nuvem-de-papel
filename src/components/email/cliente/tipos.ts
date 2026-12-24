// Tipos compartilhados da tela /email (19/12/2026).

export type Anexo = { filename: string; content_type: string | null; size: number | null; storage_path?: string };

export type ItemLista = {
  id: string;
  direction: "inbound" | "outbound";
  status: string;
  folder: string;
  folder_id: string | null;
  from_email: string;
  from_name: string | null;
  to_emails: string[];
  subject: string;
  resumo: string;
  attachments: Anexo[];
  read_at: string | null;
  starred: boolean;
  created_at: string;
  error: string | null;
};

export type MensagemAberta = ItemLista & {
  cc_emails: string[];
  bcc_emails: string[];
  // Reply-To do e-mail recebido (24/12/2026); vazio quando nao veio
  reply_to: string[] | null;
  html: string | null;
  text: string | null;
  external_message_id: string | null;
  account_id: string;
};

export type Pasta = { id: string; name: string; parent_id: string | null };

export type Regra = {
  id: string;
  match_type: "remetente" | "dominio" | "assunto";
  pattern: string;
  action: "pasta" | "spam";
  folder_id: string | null;
};

export type Conta = {
  id: string;
  kind: "empresa" | "gmail" | "outlook";
  address: string;
  display_name: string | null;
  owner_user_id: string | null;
  active: boolean;
  last_sync_at: string | null;
  last_error: string | null;
  conectada: boolean;
};

export type Gestor = { id: string; nome: string; email: string | null };
export type Acesso = { account_id: string; user_id: string };

export const PASTAS_FIXAS = [
  { id: "inbox", nome: "Entrada" },
  { id: "starred", nome: "Com estrela" },
  { id: "sent", nome: "Enviados" },
  { id: "outbox", nome: "Caixa de saída" },
  { id: "drafts", nome: "Rascunhos" },
  { id: "archive", nome: "Arquivo" },
  { id: "spam", nome: "Spam" },
  { id: "trash", nome: "Lixo" },
  { id: "all", nome: "Todo o correio" },
] as const;

export type Contagens = Record<string, number>;
