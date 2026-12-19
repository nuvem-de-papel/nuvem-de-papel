/* E2E das contas externas do /email (19/12/2026): Gmail (IMAP/SMTP),
 * Hotmail/Outlook (OAuth + Graph) e a "chave" de acesso por gerente.
 * Sobe sozinho servidores FALSOS em 127.0.0.1 (Resend, Microsoft, IMAP,
 * SMTP) + `next start` (:3102). Nada sai da máquina.
 * Requisito: `npm run build` feito antes e .env.local do TESTE.
 * Uso: node e2e/email-contas.cjs */
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const MailComposer = require("nodemailer/lib/mail-composer");
const { abrirResend, abrirMicrosoft, abrirImap, abrirSmtp, subirNext, sha } = require("./_email-falsos.cjs");
const { email: EMAIL_MASTER, password: SENHA_MASTER } = require("./_credenciais-e2e.cjs");

const RAIZ = path.join(__dirname, "..");
const PORTA_NEXT = Number(process.env.E2E_PORTA || 3102);
const P = { resend: 3189, ms: 3188, imap: 3143, smtp: 3125 };
const TENANT = "00000000-0000-0000-0000-000000000001";
const EPOCH = Date.now();
const M = `E2E-CONTAS-${EPOCH}`;
const GMAIL = `loja.e2e.${EPOCH}@gmail.com`;
const GMAIL_SENHA = "abcdefghijklmnop";
const HOTMAIL = `camila.e2e.${EPOCH}@hotmail.com`;
const SENHA_GER = `E2e!${crypto.randomBytes(9).toString("base64url")}`;
const CAMILA = { email: `camila.ger.${EPOCH}@example.com`, nome: `Camila E2E ${EPOCH}` };
const ANDRE = { email: `andre.ger.${EPOCH}@example.com`, nome: `André E2E ${EPOCH}` };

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
function bytes(n, semente) {
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i++) b[i] = (i * semente + (i >> 8)) % 256;
  return b;
}
const ARQ = {
  pdf: { name: "orcamento.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), bytes(300000, 13)]) },
  video: { name: "video-teste.mp4", mimeType: "video/mp4", buffer: bytes(12 * 1024 * 1024, 7) },
  doc: { name: "contrato.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.concat([Buffer.from("PK\x03\x04"), bytes(150000, 29)]) },
};

async function mime({ de, para, assunto, anexos = [] }) {
  const buf = await new MailComposer({
    from: de,
    to: para,
    subject: assunto,
    html: `<p>Corpo de ${assunto}</p>`,
    messageId: `<${crypto.randomBytes(6).toString("hex")}.${EPOCH}@example.com>`,
    attachments: anexos.map((a) => ({ filename: a.name, contentType: a.mimeType, content: a.buffer })),
  })
    .compile()
    .build();
  return buf.toString("utf8");
}

async function contaPorEndereco(end) {
  const { data } = await admin.from("email_accounts").select("id, kind, address, owner_user_id, credentials_enc, last_error").eq("tenant_id", TENANT).eq("address", end).maybeSingle();
  return data;
}
async function linhaPorAssunto(assunto) {
  const { data } = await admin
    .from("email_messages")
    .select("id, account_id, status, folder, direction, from_email, attachments")
    .eq("tenant_id", TENANT)
    .eq("subject", assunto)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data ?? [])[0] ?? null;
}
async function anexosGuardadosBatem(linha, arquivos) {
  if (!linha || (linha.attachments || []).length !== arquivos.length) return false;
  for (const a of arquivos) {
    const x = linha.attachments.find((y) => y.filename === a.name);
    if (!x?.storage_path) return false;
    const { data, error } = await admin.storage.from("email-attachments").download(x.storage_path);
    if (error || !data) return false;
    if (sha(Buffer.from(await data.arrayBuffer())) !== sha(a.buffer)) return false;
  }
  return true;
}

// ------------------------------------------------------------ tela
let BASE = "";
async function login(page, email, senha) {
  await page.goto(BASE + "/login", { waitUntil: "networkidle" });
  await page.fill("#email", email);
  await page.fill("#senha", senha);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
}
async function abrir(page, consulta = "") {
  await page.goto(BASE + "/email" + consulta, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "✎ Enviar e-mail" }).waitFor({ timeout: 30000 });
}
async function config(page, aba) {
  const dlg = page.getByRole("dialog", { name: "Configurações do e-mail" });
  if (!(await dlg.isVisible().catch(() => false))) await page.getByRole("button", { name: "Configurações do e-mail" }).click();
  await dlg.getByRole("tab", { name: aba }).click();
  return dlg;
}
async function contasNoSeletor(page) {
  return page.getByRole("combobox", { name: "Conta de e-mail" }).locator("option").allInnerTexts().catch(() => []);
}
async function compor(page, { para, assunto, texto, arquivos = [], de = null }) {
  await page.getByRole("button", { name: "✎ Enviar e-mail" }).click();
  const jan = page.getByRole("dialog", { name: "Nova mensagem" });
  await jan.waitFor();
  if (de && (await jan.locator("#npm-de").count())) await jan.locator("#npm-de").selectOption(de);
  await jan.locator("#npm-dest-para").fill(para);
  await jan.locator("#npm-dest-para").press("Enter");
  await jan.locator("#npm-assunto-n").fill(assunto);
  await jan.locator(".ProseMirror").click();
  await page.keyboard.type(texto);
  if (arquivos.length) {
    await jan.locator('[data-teste="anexar"]').setInputFiles(arquivos);
    await jan.getByRole("button", { name: `Tirar o anexo ${arquivos[arquivos.length - 1].name}` }).waitFor({ timeout: 30000 });
    await esperar(async () => (await jan.getByRole("progressbar").count()) === 0, 90000, 300);
  }
  await jan.getByRole("button", { name: "Enviar", exact: true }).click();
  await jan.waitFor({ state: "detached", timeout: 120000 }).catch(() => {});
}
async function sync() {
  const r = await fetch(BASE + "/api/email/sync", { method: "POST", headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
  let corpo = null;
  try {
    corpo = await r.json();
  } catch {}
  return { status: r.status, corpo };
}

async function criarGerente(g) {
  const r = await admin.auth.admin.createUser({ email: g.email, password: SENHA_GER, email_confirm: true });
  const id = r.data?.user?.id;
  if (!id) throw new Error(`createUser ${g.email}: ${r.error?.message}`);
  const { error } = await admin
    .from("profiles")
    .upsert({ id, tenant_id: TENANT, email: g.email, full_name: g.nome, role: "gerente", status: "ativo" }, { onConflict: "id" });
  if (error) throw new Error(`profile ${g.email}: ${error.message}`);
  g.id = id;
  return id;
}

// ------------------------------------------------------------ blocos
const ids = { gmail: null, outlook: null };

async function blocoGmail(page, smtp, imap) {
  // G1: senha errada é recusada (o IMAP falso nega o login)
  let dlg = await config(page, "Contas");
  await dlg.getByLabel("E-mail do Gmail").fill(GMAIL);
  await dlg.getByLabel("Senha de app").fill("senhaerradaxxxxx");
  await dlg.getByRole("button", { name: "Conectar Gmail" }).click();
  const alerta = await esperar(async () => (await dlg.getByRole("alert").isVisible()) && (await dlg.getByRole("alert").innerText()), 30000);
  check("G1 Gmail com senha errada é recusado", !!alerta && !(await contaPorEndereco(GMAIL)), String(alerta));

  // G2: senha certa conecta e a senha fica cifrada
  await dlg.getByLabel("E-mail do Gmail").fill(GMAIL);
  await dlg.getByLabel("Senha de app").fill(GMAIL_SENHA);
  await dlg.getByLabel("Nome que aparece (opcional)").fill("Loja Gmail E2E");
  await dlg.getByRole("button", { name: "Conectar Gmail" }).click();
  const conta = await esperar(() => contaPorEndereco(GMAIL), 30000);
  ids.gmail = conta?.id ?? null;
  check("G2 Gmail conectado (conta gravada, tipo gmail)", conta && conta.kind === "gmail", JSON.stringify(conta && { k: conta.kind }));
  check("G3 senha de app não fica em texto puro", conta && !String(conta.credentials_enc || "").includes(GMAIL_SENHA));
  check("G3 aparece na lista de contas", await dlg.getByRole("row").filter({ hasText: GMAIL }).first().waitFor({ timeout: 15000 }).then(() => true, () => false));

  // G4: Atualizar traz a mensagem que estava no IMAP, com o anexo íntegro
  const linhaG = dlg.getByRole("row").filter({ hasText: GMAIL });
  await linhaG.getByRole("button", { name: "⟳ Atualizar" }).click();
  const g4 = await esperar(() => linhaPorAssunto(`${M} gmail chegou`), 45000);
  check("G4 Atualizar traz a mensagem do Gmail", g4 && g4.account_id === ids.gmail && g4.direction === "inbound", JSON.stringify(g4 && { a: g4.account_id, d: g4.direction }));
  check("G4 anexo do Gmail íntegro (SHA-256)", await anexosGuardadosBatem(g4, [ARQ.pdf]));

  // G5: mensagem nova + sync da VPS (POST com CRON_SECRET)
  imap.acrescentar(await mime({ de: "Fornecedor <fornecedor.e2e@example.com>", para: GMAIL, assunto: `${M} gmail pelo cron` }));
  const s = await sync();
  check("G5 /api/email/sync com a chave responde", s.status === 200 || s.status === 207, JSON.stringify(s));
  const g5 = await esperar(() => linhaPorAssunto(`${M} gmail pelo cron`), 30000);
  check("G5 sync traz a mensagem nova do Gmail", g5 && g5.account_id === ids.gmail);
  const semChave = await fetch(BASE + "/api/email/sync", { method: "POST" });
  check("G6 sync sem a chave leva 401", semChave.status === 401, String(semChave.status));
  await dlg.getByRole("button", { name: "Fechar" }).click();

  // G7: aparece na tela, na conta Gmail
  await abrir(page, `?conta=${ids.gmail}&pasta=inbox`);
  check("G7 mensagem do Gmail aparece na Entrada da conta", await page.getByRole("option").filter({ hasText: `${M} gmail chegou` }).first().isVisible().catch(() => false));

  // G8: enviar pelo Gmail (SMTP), com anexo
  const assunto = `${M} enviado pelo gmail`;
  await compor(page, { para: "cliente.gmail.e2e@example.com", assunto, texto: "Saiu pelo Gmail.", arquivos: [ARQ.doc], de: ids.gmail });
  const rec = await esperar(() => smtp.recebidos.find((r) => r.assunto === assunto), 60000);
  check("G8 envio pelo Gmail chega no SMTP", !!rec && rec.usuario === GMAIL && rec.de === GMAIL, JSON.stringify(rec && { u: rec.usuario, de: rec.de }));
  check("G8 anexo pelo Gmail íntegro (SHA-256)", rec && rec.anexos.length === 1 && rec.anexos[0].sha === sha(ARQ.doc.buffer), JSON.stringify(rec?.anexos));
  const l8 = await esperar(async () => {
    const l = await linhaPorAssunto(assunto);
    return l && l.status === "sent" ? l : null;
  }, 30000);
  check("G8 fica em Enviados da conta Gmail", l8 && l8.account_id === ids.gmail && l8.folder === "sent", JSON.stringify(l8 && { a: l8.account_id, f: l8.folder }));
}

function msgGraph(assunto, anexos = []) {
  const id = `AAMk-${crypto.randomBytes(6).toString("hex")}`;
  return {
    id,
    subject: assunto,
    from: { emailAddress: { address: "amiga.e2e@example.com", name: "Amiga E2E" } },
    toRecipients: [{ emailAddress: { address: HOTMAIL } }],
    ccRecipients: [],
    body: { contentType: "html", content: `<p>Corpo de ${assunto}</p>` },
    receivedDateTime: new Date().toISOString(),
    internetMessageId: `<${id}@outlook.example>`,
    hasAttachments: anexos.length > 0,
    anexos: anexos.map((a) => ({ nome: a.name, tipo: a.mimeType, dados: a.buffer })),
  };
}

async function blocoOutlook(page, ms) {
  ms.estado.identidade = { mail: HOTMAIL, displayName: "Camila Hotmail E2E" };
  // O1: Camila (gerente) conecta o Hotmail pelo botão
  await page.goto(BASE + "/email", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Configurações do e-mail" }).waitFor({ timeout: 30000 });
  const dlg = await config(page, "Contas");
  await dlg.getByRole("link", { name: "Conectar Hotmail / Outlook" }).click();
  await page.waitForURL((u) => u.pathname === "/email" && u.searchParams.has("aviso"), { timeout: 45000 });
  const aviso = new URL(page.url()).searchParams.get("aviso");
  check("O1 Conectar Hotmail volta com conta_conectada", aviso === "conta_conectada", String(aviso));
  check("O1 pediu o login com client_id e redirect certos", ms.estado.ultimoAuthorize?.client_id === "cliente-falso-e2e" && ms.estado.ultimoAuthorize?.redirect_uri === `${BASE}/api/email/outlook/retorno`, JSON.stringify(ms.estado.ultimoAuthorize?.redirect_uri));
  const conta = await esperar(() => contaPorEndereco(HOTMAIL), 15000);
  ids.outlook = conta?.id ?? null;
  check("O2 conta Hotmail gravada com a Camila como dona", conta && conta.kind === "outlook" && conta.owner_user_id === CAMILA.id, JSON.stringify(conta && { k: conta.kind, dono: conta.owner_user_id === CAMILA.id }));
  check("O2 token não fica em texto puro", conta && !/acc_|ref_/.test(String(conta.credentials_enc || "")));

  // O3: chega no Hotmail (delta) com anexo; Camila clica Atualizar
  ms.chegar(HOTMAIL, msgGraph(`${M} hotmail chegou`, [ARQ.pdf]));
  const dlg2 = await config(page, "Contas");
  await dlg2.getByRole("row").filter({ hasText: HOTMAIL }).getByRole("button", { name: "⟳ Atualizar" }).click();
  const o3 = await esperar(() => linhaPorAssunto(`${M} hotmail chegou`), 45000);
  ids.msgCamila = o3?.id ?? null;
  check("O3 Atualizar traz a mensagem do Hotmail", o3 && o3.account_id === ids.outlook, JSON.stringify(o3 && { a: o3.account_id }));
  check("O3 anexo do Hotmail íntegro (SHA-256)", await anexosGuardadosBatem(o3, [ARQ.pdf]));
  await dlg2.getByRole("button", { name: "Fechar" }).click();
  await abrir(page, `?conta=${ids.outlook}&pasta=inbox`);
  check("O4 Camila vê a mensagem na Entrada", await page.getByRole("option").filter({ hasText: `${M} hotmail chegou` }).first().isVisible().catch(() => false));

  // O5: envio pequeno (sendMail direto) com anexo
  const a5 = `${M} hotmail pequeno`;
  await compor(page, { para: "cliente.hot.e2e@example.com", assunto: a5, texto: "Pelo Hotmail.", arquivos: [ARQ.pdf] });
  const e5 = await esperar(() => ms.estado.envios.find((e) => e.mensagem?.subject === a5), 60000);
  check("O5 envio pequeno pelo Hotmail (direto)", e5 && e5.modo === "direto" && e5.quem === HOTMAIL, JSON.stringify(e5 && { m: e5.modo, q: e5.quem }));
  check("O5 anexo íntegro (SHA-256)", e5 && e5.anexos.length === 1 && e5.anexos[0].sha === sha(ARQ.pdf.buffer), JSON.stringify(e5?.anexos));

  // O6: envio grande (12 MB): rascunho + upload em partes
  const a6 = `${M} hotmail video`;
  await abrir(page, `?conta=${ids.outlook}&pasta=inbox`);
  await compor(page, { para: "cliente.hot.e2e@example.com", assunto: a6, texto: "Vídeo pelo Hotmail.", arquivos: [ARQ.video] });
  const e6 = await esperar(() => ms.estado.envios.find((e) => e.mensagem?.subject === a6), 120000);
  const an6 = e6?.anexos?.[0];
  check("O6 vídeo de 12 MB pelo Hotmail (em partes)", e6 && e6.modo === "em-partes", JSON.stringify(e6 && { m: e6.modo }));
  check("O6 vídeo íntegro e partes sem token", an6 && an6.sha === sha(ARQ.video.buffer) && an6.partes > 1 && an6.comToken === false, JSON.stringify(an6 && { p: an6.partes, t: an6.comToken, ok: an6.sha === sha(ARQ.video.buffer) }));
  const l6 = await esperar(async () => {
    const l = await linhaPorAssunto(a6);
    return l && l.status === "sent" ? l : null;
  }, 30000);
  check("O6 fica em Enviados da conta Hotmail", l6 && l6.account_id === ids.outlook && l6.folder === "sent");
}

async function andreVe(pageA, consulta = "") {
  await pageA.goto(BASE + "/email" + consulta, { waitUntil: "domcontentloaded" });
  await pageA.getByRole("button", { name: "Configurações do e-mail" }).waitFor({ timeout: 30000 });
  await dormir(500);
  return {
    contas: await contasNoSeletor(pageA),
    texto: await pageA.locator("body").innerText(),
  };
}

async function blocoAcesso(pageM, pageA) {
  // A1: sem chave, André não vê a conta da Camila, nem a da loja, nem o Gmail do master
  let v = await andreVe(pageA);
  check("A1 André não vê o Hotmail da Camila", !v.contas.some((t) => t.includes(HOTMAIL)) && !v.texto.includes(HOTMAIL), JSON.stringify(v.contas));
  check("A1 André não vê a conta da loja nem o Gmail sem chave", !v.contas.some((t) => t.includes("nuvemdepapel.com.br") || t.includes(GMAIL)), JSON.stringify(v.contas));
  v = await andreVe(pageA, `?m=${ids.msgCamila}`);
  check("A2 André não abre a mensagem da Camila pelo link ?m=", !v.texto.includes(`${M} hotmail chegou`));
  const { data: rlsA } = await admin.from("email_account_access").select("account_id").eq("user_id", ANDRE.id);
  check("A2 André sem nenhuma chave no banco", (rlsA ?? []).length === 0);

  // A3: master vê tudo, inclusive a conta da Camila
  await abrir(pageM, `?conta=${ids.outlook}&pasta=inbox`);
  check("A3 master vê o Hotmail da Camila", (await contasNoSeletor(pageM)).some((t) => t.includes(HOTMAIL)));
  check("A3 master vê a mensagem da Camila", await pageM.getByRole("option").filter({ hasText: `${M} hotmail chegou` }).first().isVisible().catch(() => false));

  // A4: master liga a chave "André vê o Hotmail da Camila"
  let dlg = await config(pageM, "Acesso");
  const caixa = dlg.getByRole("checkbox", { name: `${ANDRE.nome} vê ${HOTMAIL}` });
  check("A4 aba Acesso mostra a Camila como dona", await dlg.getByRole("row").filter({ hasText: HOTMAIL }).getByText("dono", { exact: true }).isVisible().catch(() => false));
  check("A4 aba Acesso lista a conta da loja", await dlg.getByRole("row").filter({ hasText: "(loja)" }).first().isVisible().catch(() => false));
  await caixa.click();
  const ac = await esperar(async () => {
    const { data } = await admin.from("email_account_access").select("account_id").eq("user_id", ANDRE.id).eq("account_id", ids.outlook);
    return (data ?? []).length === 1;
  }, 15000);
  check("A4 chave gravada no banco", !!ac);
  check("A4 caixa aparece marcada depois de salvar", await esperar(() => caixa.isChecked(), 15000));
  v = await andreVe(pageA, `?conta=${ids.outlook}&pasta=inbox`);
  check("A5 com a chave, André vê o Hotmail da Camila", v.contas.some((t) => t.includes(HOTMAIL)), JSON.stringify(v.contas));
  check("A5 André vê a mensagem da Camila", await pageA.getByRole("option").filter({ hasText: `${M} hotmail chegou` }).first().isVisible().catch(() => false));
  check("A5 André continua sem ver a loja e o Gmail", !v.contas.some((t) => t.includes("nuvemdepapel.com.br") || t.includes(GMAIL)), JSON.stringify(v.contas));

  // A6: master desliga a chave e a conta some para o André
  dlg = await config(pageM, "Acesso");
  await dlg.getByRole("checkbox", { name: `${ANDRE.nome} vê ${HOTMAIL}` }).click();
  const tirou = await esperar(async () => {
    const { data } = await admin.from("email_account_access").select("account_id").eq("user_id", ANDRE.id);
    return (data ?? []).length === 0;
  }, 15000);
  check("A6 chave removida no banco", !!tirou);
  v = await andreVe(pageA, `?m=${ids.msgCamila}`);
  check("A6 sem a chave, André volta a não ver", !v.contas.some((t) => t.includes(HOTMAIL)) && !v.texto.includes(`${M} hotmail chegou`), JSON.stringify(v.contas));

}

async function blocoCamilaIsolada(pageC) {
  await pageC.goto(BASE + "/email", { waitUntil: "domcontentloaded" });
  await pageC.getByRole("button", { name: "Configurações do e-mail" }).waitFor({ timeout: 30000 });
  const contas = await contasNoSeletor(pageC);
  check("C1 Camila vê só o próprio Hotmail", contas.length === 1 && contas[0].includes(HOTMAIL), JSON.stringify(contas));
  await pageC.getByRole("button", { name: "Configurações do e-mail" }).click();
  check("C2 Camila (gerente) não tem a aba Acesso", (await pageC.getByRole("tab", { name: "Acesso" }).count()) === 0);
}

// ------------------------------------------------------------ limpeza
async function limpar() {
  let msgs = 0;
  let arquivos = 0;
  const contas = [ids.gmail, ids.outlook].filter(Boolean);
  for (const end of [GMAIL, HOTMAIL]) {
    const c = await contaPorEndereco(end);
    if (c && !contas.includes(c.id)) contas.push(c.id);
  }
  const { data: linhas } = await admin
    .from("email_messages")
    .select("id, attachments")
    .eq("tenant_id", TENANT)
    .or([`subject.ilike.%${M}%`, ...contas.map((c) => `account_id.eq.${c}`)].join(","));
  const caminhos = [];
  for (const l of linhas ?? []) for (const a of l.attachments || []) if (a.storage_path) caminhos.push(a.storage_path);
  for (const c of contas) {
    const { data: pastas } = await admin.storage.from("email-attachments").list(`contas/${c}`, { limit: 1000 });
    for (const p of pastas ?? []) {
      const { data: dentro } = await admin.storage.from("email-attachments").list(`contas/${c}/${p.name}`, { limit: 1000 });
      for (const f of dentro ?? []) caminhos.push(`contas/${c}/${p.name}/${f.name}`);
    }
  }
  const unicos = [...new Set(caminhos)];
  for (let i = 0; i < unicos.length; i += 100) {
    const { data } = await admin.storage.from("email-attachments").remove(unicos.slice(i, i + 100));
    arquivos += (data ?? []).length;
  }
  if ((linhas ?? []).length) {
    const { error } = await admin.from("email_messages").delete().in("id", linhas.map((l) => l.id));
    if (!error) msgs = linhas.length;
  }
  if (contas.length) {
    await admin.from("email_account_access").delete().in("account_id", contas);
    await admin.from("email_accounts").delete().in("id", contas);
  }
  for (const g of [CAMILA, ANDRE]) {
    if (!g.id) continue;
    await admin.from("email_account_access").delete().eq("user_id", g.id);
    await admin.from("profiles").delete().eq("id", g.id);
    await admin.auth.admin.deleteUser(g.id);
  }
  const { count: resta } = await admin
    .from("email_messages")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", TENANT)
    .ilike("subject", `%${M}%`);
  const { count: contasResta } = await admin.from("email_accounts").select("id", { count: "exact", head: true }).in("address", [GMAIL, HOTMAIL]);
  console.log(`limpeza: ${msgs} mensagens, ${arquivos} arquivos; restam ${resta ?? "?"} mensagens e ${contasResta ?? "?"} contas`);
}

// ------------------------------------------------------------ principal
(async () => {
  const falsos = [];
  let next = null;
  let browser = null;
  const errosTela = [];
  try {
    const resend = await abrirResend(P.resend);
    falsos.push(resend);
    const ms = await abrirMicrosoft(P.ms);
    falsos.push(ms);
    const imap = await abrirImap(P.imap, { [GMAIL]: GMAIL_SENHA }, [
      await mime({ de: "Cliente Gmail <cliente.gm.e2e@example.com>", para: GMAIL, assunto: `${M} gmail chegou`, anexos: [ARQ.pdf] }),
    ]);
    falsos.push(imap);
    const smtp = await abrirSmtp(P.smtp, { [GMAIL]: GMAIL_SENHA });
    falsos.push(smtp);

    await criarGerente(CAMILA);
    await criarGerente(ANDRE);
    check("S1 gerentes de teste criados (Camila e André)", !!CAMILA.id && !!ANDRE.id);

    next = await subirNext(RAIZ, PORTA_NEXT, {
      RESEND_API_URL: resend.estado.base,
      GMAIL_IMAP_HOST: "127.0.0.1",
      GMAIL_IMAP_PORT: String(P.imap),
      GMAIL_IMAP_SECURE: "0",
      GMAIL_SMTP_HOST: "127.0.0.1",
      GMAIL_SMTP_PORT: String(P.smtp),
      GMAIL_SMTP_SECURE: "0",
      MS_LOGIN_URL: `${ms.estado.base}/login`,
      MS_GRAPH_URL: `${ms.estado.base}/graph`,
      MS_CLIENT_ID: "cliente-falso-e2e",
      MS_CLIENT_SECRET: crypto.randomBytes(12).toString("hex"),
      EMAIL_CRED_KEY: env.EMAIL_CRED_KEY || crypto.randomBytes(32).toString("hex"),
    });
    BASE = next.base;
    check("S2 next start no ar", !!BASE, BASE);

    browser = await chromium.launch({ channel: "msedge", headless: true });
    const ctxM = await browser.newContext({ acceptDownloads: true });
    const pageM = await ctxM.newPage();
    pageM.setDefaultTimeout(30000);
    pageM.on("dialog", (d) => d.accept());
    pageM.on("pageerror", (e) => errosTela.push(`master: ${e.message}`));
    await login(pageM, EMAIL_MASTER, SENHA_MASTER);
    await abrir(pageM, "?pasta=inbox");

    const ctxC = await browser.newContext();
    const pageC = await ctxC.newPage();
    pageC.setDefaultTimeout(30000);
    pageC.on("dialog", (d) => d.accept());
    pageC.on("pageerror", (e) => errosTela.push(`camila: ${e.message}`));
    await login(pageC, CAMILA.email, SENHA_GER);

    const ctxA = await browser.newContext();
    const pageA = await ctxA.newPage();
    pageA.setDefaultTimeout(30000);
    pageA.on("pageerror", (e) => errosTela.push(`andre: ${e.message}`));
    await login(pageA, ANDRE.email, SENHA_GER);

    for (const [nome, fn] of [
      ["gmail", () => blocoGmail(pageM, smtp, imap)],
      ["outlook", () => blocoOutlook(pageC, ms)],
      ["camila", () => blocoCamilaIsolada(pageC)],
      ["acesso", () => blocoAcesso(pageM, pageA)],
    ]) {
      const antes = resultados.length;
      try {
        await fn();
      } catch (e) {
        check(`bloco ${nome} rodou até o fim`, false, e instanceof Error ? e.message.split("\n")[0] : String(e));
        console.log("urls:", [pageM, pageC, pageA].map((p) => p.url()));
        await pageC.screenshot({ path: path.join(process.env.E2E_FOTOS || require("os").tmpdir(), `contas-${nome}.png`) }).catch(() => {});
      }
      if (resultados.slice(antes).some((r) => !r.ok) && errosTela.length) console.log("erros da tela:", errosTela.slice(-5));
    }
  } catch (e) {
    check("preparação", false, e instanceof Error ? e.message : String(e));
    if (next) console.log(next.log.slice(-20).join(""));
  } finally {
    try {
      await limpar();
    } catch (e) {
      console.log("aviso limpeza:", e instanceof Error ? e.message : e);
    }
    if (browser) await browser.close().catch(() => {});
    if (next) next.parar();
    for (const f of falsos) await f.fechar().catch(() => {});
    const ok = resultados.filter((r) => r.ok).length;
    console.log(`\nRESULTADO: ${ok}/${resultados.length} PASS`);
    process.exit(ok === resultados.length && resultados.length > 0 ? 0 : 1);
  }
})();
