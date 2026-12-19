import { NextRequest, NextResponse } from "next/server";
import { limparLixo, sincronizarTodas } from "@/lib/email-sync";

// Busca das contas Gmail/Outlook + limpeza do Lixo (19/12/2026).
// Chamado a cada ~5 min pela VPS-A (POST) e 1x/dia pelo Vercel Cron (GET).
// Fail-closed: sem CRON_SECRET → 503. Auth: Bearer <CRON_SECRET>.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function rotear(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ erro: "cron nao configurado" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ erro: "nao autorizado" }, { status: 401 });
  }
  const contas = await sincronizarTodas();
  const lixo = await limparLixo();
  const ok = contas.every((c) => c.ok);
  // resposta sem e-mail das contas: só quantidades e erros resumidos
  return NextResponse.json(
    {
      contas: contas.length,
      novas: contas.reduce((s, c) => s + c.novas, 0),
      falhas: contas.filter((c) => !c.ok).length,
      lixo_apagadas: lixo.apagadas,
    },
    { status: ok ? 200 : 207 }
  );
}

export async function GET(req: NextRequest) {
  return rotear(req);
}

export async function POST(req: NextRequest) {
  return rotear(req);
}
