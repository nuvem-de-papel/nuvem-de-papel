import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { usuarioEmail } from "@/lib/email-acesso";
import { cifrar, criptoConfigurada } from "@/lib/email-cripto";
import { origemPublica, outlookConfigurado, urlAutorizar } from "@/lib/email-outlook";

// "Entrar com a Microsoft" (19/12/2026): manda o usuário para o login da
// Microsoft. O state vai cifrado (quem pediu + hora + nonce) e o nonce fica
// num cookie httpOnly: a volta só vale no mesmo navegador, em até 10 min.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  // host que o navegador usou: a volta da Microsoft precisa cair no mesmo host da sessão
  const origem = origemPublica(req);
  const volta = new URL("/email", origem);
  const u = await usuarioEmail();
  if (!u) return NextResponse.redirect(new URL("/login?next=/email", origem));
  if (!outlookConfigurado() || !criptoConfigurada()) {
    volta.searchParams.set("aviso", "outlook_nao_configurado");
    return NextResponse.redirect(volta);
  }
  const nonce = randomBytes(16).toString("base64url");
  const state = cifrar({ u: u.id, n: nonce, t: Date.now() });
  const redirectUri = `${origem}/api/email/outlook/retorno`;
  const resp = NextResponse.redirect(urlAutorizar(state, redirectUri));
  resp.cookies.set("np_ms_nonce", nonce, {
    httpOnly: true,
    secure: origem.startsWith("https:"),
    sameSite: "lax",
    path: "/api/email/outlook",
    maxAge: 600,
  });
  return resp;
}
