// Cifra das credenciais das contas externas (senha de app do Gmail, tokens
// da Microsoft). AES-256-GCM com a chave EMAIL_CRED_KEY (32 bytes em base64
// ou hex, só no servidor/Vercel). Formato guardado: v1.<iv>.<tag>.<dados>
// (base64url). Sem a chave, nada é cifrado nem lido: falha fechada.

import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

function chave(): Buffer {
  const bruta = (process.env.EMAIL_CRED_KEY || "").trim();
  if (!bruta) throw new Error("EMAIL_CRED_KEY ausente");
  const buf = /^[0-9a-f]{64}$/i.test(bruta) ? Buffer.from(bruta, "hex") : Buffer.from(bruta, "base64");
  if (buf.length !== 32) throw new Error("EMAIL_CRED_KEY precisa ter 32 bytes");
  return buf;
}

export function criptoConfigurada(): boolean {
  try {
    chave();
    return true;
  } catch {
    return false;
  }
}

export function cifrar(obj: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave(), iv);
  const dados = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), dados.toString("base64url")].join(".");
}

export function decifrar<T = unknown>(texto: string): T {
  const [versao, iv, tag, dados] = (texto || "").split(".");
  if (versao !== "v1" || !iv || !tag || !dados) throw new Error("credencial em formato desconhecido");
  const d = createDecipheriv("aes-256-gcm", chave(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  const claro = Buffer.concat([d.update(Buffer.from(dados, "base64url")), d.final()]);
  return JSON.parse(claro.toString("utf8")) as T;
}
