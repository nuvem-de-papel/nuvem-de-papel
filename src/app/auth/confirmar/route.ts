import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Link do e-mail "Redefinir sua senha" (17/12/2026). Troca o token_hash pela
// sessao (cookie) e leva para a tela de nova senha. Link vencido, usado ou
// invalido volta para /login/esqueci com aviso.
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const tipo = url.searchParams.get("type");
  if (tokenHash && tipo === "recovery") {
    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL("/login/nova-senha", url.origin));
  }
  return NextResponse.redirect(new URL("/login/esqueci?erro=link", url.origin));
}
