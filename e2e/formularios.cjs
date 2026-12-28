/* E2E de Contato e Trabalhe conosco (24/12/2026).
 * Sobe sozinho: Resend falsa (127.0.0.1:3198) + `next start` (:3102).
 * Requisito: `npm run build` feito antes e .env.local do TESTE.
 * Nada sai da máquina. Confere: envio para contato@ com Reply-To da pessoa,
 * currículo anexado íntegro, recusa de arquivo falso, envio repetido e
 * clique duplo sem e-mail duplicado, robô sem envio e o Responder da Caixa
 * de e-mails indo para o Reply-To.
 * Uso: node e2e/formularios.cjs */
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { abrirResend, subirNext, sha } = require("./_email-falsos.cjs");
const { email: EMAIL_MASTER, password: SENHA_MASTER } = require("./_credenciais-e2e.cjs");

const RAIZ = path.join(__dirname, "..");
const PORTA_NEXT = Number(process.env.E2E_PORTA || 3102);
const PORTA_RESEND = 3198;
const EPOCH = Date.now();
const M = `E2E-FORM-${EPOCH}`;
const PESSOA = `pessoa.e2e.${EPOCH}@example.com`;
const DESTINO = "contato@nuvemdepapel.com.br";
let BASE = "";

function lerEnv() {
  const env = {};
  for (const linha of fs.readFileSync(path.join(RAIZ, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = linha.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}
const env = lerEnv();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const resultados = [];
function check(nome, cond, detalhe = "") {
  resultados.push({ nome, ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"} - ${nome}${detalhe ? " | " + detalhe : ""}`);
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperar(fn, ms = 20000, passo = 400) {
  const fim = Date.now() + ms;
  let ultimo;
  while (Date.now() < fim) {
    try {
      ultimo = await fn();
      if (ultimo) return ultimo;
    } catch {}
    await dormir(passo);
  }
  return ultimo;
}
const envioCom = (resend, trecho) => [...resend.estado.envios].reverse().find((e) => (e.json.subject || "").includes(trecho)) ?? null;

async function webhook(body) {
  const payload = JSON.stringify(body);
  const id = `msg_${EPOCH}_${Math.floor(Math.random() * 1e6)}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const s = env.RESEND_WEBHOOK_SECRET;
  const chave = Buffer.from(s.startsWith("whsec_") ? s.slice(6) : s, "base64");
  const mac = crypto.createHmac("sha256", chave).update(`${id}.${ts}.${payload}`).digest("base64");
  const r = await fetch(BASE + "/api/webhooks/resend", {
    method: "POST",
    headers: { "content-type": "application/json", "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${mac}` },
    body: payload,
  });
  return r.status;
}

// PDF mínimo (bytes conhecidos) e um "PDF" falso (texto com extensão .pdf)
const PDF = { name: "meu curriculo.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% ${M}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`) };
const FALSO = { name: "curriculo.pdf", mimeType: "application/pdf", buffer: Buffer.from("isto nao e um pdf") };

async function blocoContato(page, resend) {
  await page.goto(BASE + "/contato", { waitUntil: "networkidle" });
  check("T1 /contato abre com o formulário", await page.getByRole("button", { name: "Enviar mensagem" }).isVisible());
  await page.selectOption("select[name=assunto]", "entrega");
  const dicas = page.locator(".form-site-dicas");
  check("T2 assunto Entrega mostra perguntas da Central de ajuda", (await dicas.locator("details").count()) >= 2 && (await dicas.locator('a[href="/ajuda#entrega"]').count()) === 1);
  check("T3 assunto Entrega pede o número do pedido", await page.locator("input[name=pedido]").isVisible());
  await page.fill("input[name=nome]", `Maria ${M}`);
  await page.fill("input[name=email]", PESSOA);
  await page.fill("input[name=telefone]", "(19) 99999-0000");
  await page.fill("input[name=pedido]", "1234");
  await page.fill("textarea[name=mensagem]", "Quero saber o prazo de entrega <b>para</b> Piracicaba.");
  await dormir(3200);
  await page.getByRole("button", { name: "Enviar mensagem" }).click();
  const ok = await page.getByRole("status").filter({ hasText: "Mensagem enviada" }).waitFor({ timeout: 30000 }).then(() => true, () => false);
  check("T4 tela confirma o envio", ok);
  const e = await esperar(() => envioCom(resend, `Maria ${M}`));
  check("T5 e-mail vai para contato@", e && JSON.stringify(e.json.to) === JSON.stringify([DESTINO]), JSON.stringify(e && e.json.to));
  check("T6 Reply-To é o e-mail da pessoa", e && JSON.stringify(e.json.reply_to) === JSON.stringify([PESSOA]), JSON.stringify(e && e.json.reply_to));
  check("T7 assunto e corpo certos (HTML escapado)", e && e.json.subject.startsWith("[Contato do site] Entrega e frete") && e.json.html.includes("1234") && e.json.html.includes("&lt;b&gt;"));
  const linha = await esperar(async () => {
    const { data } = await admin.from("email_messages").select("status, related_entity").eq("subject", e?.json.subject ?? "-").limit(1);
    return data?.[0]?.status === "sent" ? data[0] : null;
  });
  check("T8 registro na Caixa com origem contato_site", linha && linha.related_entity === "contato_site", JSON.stringify(linha));
}

async function blocoTrabalhe(page, resend) {
  async function preencher(nome, arquivo) {
    await page.goto(BASE + "/trabalhe-conosco", { waitUntil: "networkidle" });
    await page.fill("input[name=nome]", nome);
    await page.fill("input[name=email]", PESSOA);
    await page.fill("input[name=telefone]", "19999990000");
    await page.fill("input[name=cidade]", "Piracicaba");
    await page.selectOption("select[name=area]", "Vendas");
    await page.fill("textarea[name=mensagem]", "Gosto de papelaria.");
    await page.setInputFiles("input[name=curriculo]", arquivo);
    await page.check("input[name=aceite]");
    await dormir(3200);
    await page.getByRole("button", { name: "Enviar currículo" }).click();
  }
  // arquivo falso primeiro: recusa sem envio
  const antes = resend.estado.envios.length;
  await preencher(`Joao Falso ${M}`, FALSO);
  const caixaErro = page.locator(".form-site-erro[role=alert]");
  const alerta = await caixaErro.waitFor({ timeout: 30000 }).then(() => caixaErro.innerText(), () => "");
  check("W1 arquivo que não é PDF é recusado", /PDF ou Word/.test(alerta), alerta);
  check("W1 nada enviado", resend.estado.envios.length === antes);

  await preencher(`João da Conceição ${M}`, PDF);
  const ok = await page.getByRole("status").filter({ hasText: "Currículo enviado" }).waitFor({ timeout: 30000 }).then(() => true, () => false);
  check("W2 tela confirma o envio", ok);
  const e = await esperar(() => envioCom(resend, `João da Conceição ${M}`));
  check("W3 vai para contato@ com Reply-To da pessoa", e && e.json.to?.[0] === DESTINO && e.json.reply_to?.[0] === PESSOA);
  const nomeArq = `curriculo-joao-da-conceicao-${M.toLowerCase()}.pdf`;
  const a = e?.anexos?.[0];
  check("W4 currículo anexado íntegro (SHA-256)", e && e.anexos.length === 1 && a.sha === sha(PDF.buffer), JSON.stringify(e?.anexos));
  check("W5 nome do anexo sem acento nem espaço", a && a.nome === nomeArq, a && a.nome);
  check("W6 assunto Trabalhe conosco com a área", e && e.json.subject.startsWith("[Trabalhe conosco] Vendas"));
}

// Envio repetido (28/12/2026): em produção o Contato chegou 2 vezes (24/12).
async function blocoRepetido(page, resend) {
  async function preencher(nome) {
    await page.goto(BASE + "/contato", { waitUntil: "networkidle" });
    await page.fill("input[name=nome]", nome);
    await page.fill("input[name=email]", PESSOA);
    await page.selectOption("select[name=assunto]", "outro");
    await page.fill("textarea[name=mensagem]", "Mensagem igual enviada duas vezes.");
    await dormir(3200);
  }
  const confirma = () => page.getByRole("status").filter({ hasText: "Mensagem enviada" }).waitFor({ timeout: 30000 }).then(() => true, () => false);
  const linhas = async (trecho) => {
    const { count } = await admin.from("email_messages").select("id", { count: "exact", head: true }).eq("direction", "outbound").ilike("subject", `%${trecho}%`);
    return count ?? -1;
  };

  // D1-D3: a mesma mensagem de novo, depois de recarregar a página
  const nome1 = `Rita Repete ${M}`;
  await preencher(nome1);
  await page.getByRole("button", { name: "Enviar mensagem" }).click();
  check("D1 1º envio confirmado", await confirma());
  await esperar(() => envioCom(resend, nome1));
  const antes = resend.estado.envios.length;
  await preencher(nome1);
  await page.getByRole("button", { name: "Enviar mensagem" }).click();
  check("D2 2º envio igual também mostra 'Mensagem enviada'", await confirma());
  await dormir(1500);
  check("D3 2º envio igual não sai de novo (1 e-mail, 1 linha)", resend.estado.envios.length === antes && (await linhas(nome1)) === 1, `envios +${resend.estado.envios.length - antes}, linhas ${await linhas(nome1)}`);

  // D4: dois envios do formulário no mesmo instante (clique duplo rápido)
  const nome2 = `Rui Duplo ${M}`;
  await preencher(nome2);
  await page.evaluate(() => {
    const f = document.querySelector("form.form-site");
    f.requestSubmit();
    f.requestSubmit();
  });
  check("D4 clique duplo confirma o envio", await confirma());
  await dormir(1500);
  const n2 = resend.estado.envios.filter((e) => (e.json.subject || "").includes(nome2)).length;
  check("D5 clique duplo gera 1 e-mail só", n2 === 1 && (await linhas(nome2)) === 1, `e-mails ${n2}, linhas ${await linhas(nome2)}`);
}

async function blocoRobo(page, resend) {
  const antes = resend.estado.envios.length;
  await page.goto(BASE + "/contato", { waitUntil: "networkidle" });
  await page.fill("input[name=nome]", `Robo ${M}`);
  await page.fill("input[name=email]", PESSOA);
  await page.selectOption("select[name=assunto]", "outro");
  await page.fill("textarea[name=mensagem]", "Mensagem de robo com link.");
  await page.evaluate(() => { document.querySelector('input[name="site"]').value = "http://spam.example"; });
  await dormir(3200);
  await page.getByRole("button", { name: "Enviar mensagem" }).click();
  await page.getByRole("status").waitFor({ timeout: 30000 }).catch(() => {});
  await dormir(1500);
  check("B1 robô (campo armadilha) não gera e-mail", resend.estado.envios.length === antes);
}

async function blocoResponder(page, resend) {
  // O e-mail do formulário volta pela caixa contato@ com o Reply-To da pessoa.
  const id = `e2e-form-${EPOCH}`;
  const assunto = `[Contato do site] Outro assunto — Volta ${M}`;
  resend.receber(id, {
    from: "Nuvem de Papel <no-reply@nuvemdepapel.com.br>",
    to: [DESTINO],
    cc: [],
    subject: assunto,
    // mesmo formato do montarHtml (tabela): a citação precisa ficar legível
    html: '<div><h2>Contato pelo site: Outro assunto</h2><table style="border-collapse:collapse"><tr><th style="text-align:left">Nome</th><td style="padding:6px 0">Maria Volta</td></tr><tr><th>Mensagem</th><td>Mensagem do formulário</td></tr></table></div>',
    text: null,
    headers: { "reply-to": `Maria <${PESSOA}>` },
    message_id: `<${id}@example.com>`,
  });
  check("R1 webhook recebe a volta (200)", (await webhook({ type: "email.received", data: { email_id: id } })) === 200);
  const linha = await esperar(async () => {
    const { data } = await admin.from("email_messages").select("reply_to, direction").eq("subject", assunto).limit(1);
    return data?.[0] ?? null;
  });
  check("R2 Reply-To guardado na mensagem recebida", linha && JSON.stringify(linha.reply_to) === JSON.stringify([PESSOA]), JSON.stringify(linha));

  await page.goto(BASE + "/login", { waitUntil: "networkidle" });
  await page.fill("#email", EMAIL_MASTER);
  await page.fill("#senha", SENHA_MASTER);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  await page.goto(BASE + "/email?pasta=inbox", { waitUntil: "domcontentloaded" });
  const item = page.getByRole("option").filter({ hasText: `Volta ${M}` }).first();
  await item.waitFor({ timeout: 30000 });
  await item.click();
  await page.getByRole("region", { name: "Mensagem aberta" }).waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "↩ Responder", exact: true }).click();
  const form = page.getByRole("form", { name: "Responder" });
  await form.waitFor({ timeout: 15000 });
  await form.locator(".ProseMirror").click();
  await page.keyboard.type("Resposta E2E. ");
  await form.getByRole("button", { name: "Enviar", exact: true }).click();
  const re = await esperar(() => envioCom(resend, `Re: ${assunto}`), 30000);
  check("R3 Responder vai para a pessoa (Reply-To), não para o site", re && JSON.stringify(re.json.to) === JSON.stringify([PESSOA]), JSON.stringify(re && re.json.to));
  const citado = (re?.json.html ?? "").replace(/<[^>]+>/g, "|");
  check("R4 citação legível no Responder (Nome: valor, sem texto grudado)", /Nome: Maria Volta/.test(citado) && /Mensagem: Mensagem do formulário/.test(citado) && !/NomeMaria/.test(citado.replace(/\|/g, "")), citado.slice(0, 200));
}

async function limpar() {
  const { data: msgs } = await admin.from("email_messages").select("id, attachments").ilike("subject", `%${M}%`);
  const caminhos = (msgs ?? []).flatMap((m) => (m.attachments ?? []).map((a) => a.storage_path).filter(Boolean));
  for (let i = 0; i < caminhos.length; i += 100) await admin.storage.from("email-attachments").remove(caminhos.slice(i, i + 100));
  if (msgs?.length) await admin.from("email_messages").delete().in("id", msgs.map((m) => m.id));
  await admin.from("webhook_events").delete().like("external_id", `e2e-form-${EPOCH}%`);
  const { count } = await admin.from("email_messages").select("id", { count: "exact", head: true }).ilike("subject", `%${M}%`);
  console.log(`limpeza: ${msgs?.length ?? 0} mensagens, ${caminhos.length} arquivos; restam ${count ?? "?"}`);
}

(async () => {
  if (!env.RESEND_WEBHOOK_SECRET) throw new Error("Falta RESEND_WEBHOOK_SECRET no .env.local (TESTE).");
  const resend = await abrirResend(PORTA_RESEND);
  const next = await subirNext(RAIZ, PORTA_NEXT, { RESEND_API_KEY: "re_falso", RESEND_API_URL: `http://127.0.0.1:${PORTA_RESEND}` });
  BASE = next.base;
  console.log(`servidor de teste: ${BASE}`);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.setDefaultTimeout(30000);
  const errosTela = [];
  page.on("pageerror", (e) => errosTela.push(e.message));
  try {
    for (const [nome, fn] of [["contato", blocoContato], ["trabalhe", blocoTrabalhe], ["repetido", blocoRepetido], ["robo", blocoRobo], ["responder", blocoResponder]]) {
      console.log(`--- bloco ${nome}`);
      try {
        await fn(page, resend);
      } catch (e) {
        check(`bloco ${nome} sem erro`, false, (e && e.message ? e.message : String(e)).split("\n")[0]);
      }
    }
    check("Z1 sem erro de JavaScript na tela", errosTela.length === 0, errosTela.slice(0, 3).join(" | "));
  } finally {
    await browser.close().catch(() => {});
    if (process.env.E2E_LOG) console.log(next.log.join("").slice(-4000));
    next.parar();
    await resend.fechar();
    await limpar().catch((e) => console.log("aviso limpeza:", e.message));
  }
  const falhas = resultados.filter((r) => !r.ok);
  console.log(`\nformularios: ${resultados.length - falhas.length}/${resultados.length} PASS`);
  process.exit(falhas.length ? 1 : 0);
})().catch((e) => {
  console.error("ERRO:", e);
  process.exit(1);
});
