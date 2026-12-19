/* E2E do cliente de e-mail /email (19/12/2026), conta da empresa.
 * Sobe sozinho: Resend falso (127.0.0.1:3199) + `next start` (:3101).
 * Requisito: `npm run build` feito antes e .env.local do TESTE.
 * Nada sai da máquina: o envio vai para a Resend falsa, que baixa cada
 * anexo do Storage do TESTE e confere os bytes (SHA-256).
 * Uso: node e2e/email-cliente.cjs */
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { abrirResend, subirNext, sha } = require("./_email-falsos.cjs");
const { email: EMAIL_MASTER, password: SENHA_MASTER } = require("./_credenciais-e2e.cjs");

const RAIZ = path.join(__dirname, "..");
const PORTA_NEXT = Number(process.env.E2E_PORTA || 3101);
const PORTA_RESEND = 3199;
const TENANT = "00000000-0000-0000-0000-000000000001";
const EPOCH = Date.now();
const M = `E2E-CLI-${EPOCH}`; // marcador nos assuntos
const CLIENTE = `cliente.e2e.${EPOCH}@example.com`;

function lerEnv() {
  const env = {};
  for (const linha of fs.readFileSync(path.join(RAIZ, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = linha.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}
const env = lerEnv();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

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

function lerZip(buf) {
  const fim = buf.length - 22;
  if (buf.readUInt32LE(fim) !== 0x06054b50) throw new Error("sem fim de diretório");
  const qtd = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const itens = [];
  for (let i = 0; i < qtd; i++) {
    const crc = buf.readUInt32LE(p + 16);
    const tam = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28);
    const el = buf.readUInt16LE(p + 30);
    const cl = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const nome = buf.subarray(p + 46, p + 46 + nl).toString("utf8");
    const lnl = buf.readUInt16LE(off + 26);
    const lel = buf.readUInt16LE(off + 28);
    const dados = buf.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + tam);
    itens.push({ nome, dados, crcOk: zlib.crc32(dados) === crc });
    p += 46 + nl + el + cl;
  }
  return itens;
}

// Webhook assinado (svix), igual ao da Resend.
async function webhook(base, body) {
  const payload = JSON.stringify(body);
  const id = `msg_${EPOCH}_${Math.floor(Math.random() * 1e6)}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const s = env.RESEND_WEBHOOK_SECRET;
  const chave = Buffer.from(s.startsWith("whsec_") ? s.slice(6) : s, "base64");
  const mac = crypto.createHmac("sha256", chave).update(`${id}.${ts}.${payload}`).digest("base64");
  const r = await fetch(base + "/api/webhooks/resend", {
    method: "POST",
    headers: { "content-type": "application/json", "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${mac}` },
    body: payload,
  });
  let corpo = null;
  try {
    corpo = await r.json();
  } catch {}
  return { status: r.status, corpo };
}

// Arquivos de teste (bytes conhecidos).
function bytes(n, semente) {
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i++) b[i] = (i * semente + (i >> 8)) % 256;
  return b;
}
const ARQ = {
  texto: { name: "leia-me ção.txt", mimeType: "text/plain", buffer: Buffer.from(`Olá ${M}\n`, "utf8") },
  video: { name: "video-teste.mp4", mimeType: "video/mp4", buffer: bytes(12 * 1024 * 1024, 7) },
  pdf: { name: "orcamento.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), bytes(300000, 13)]) },
  doc: {
    name: "contrato.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.concat([Buffer.from("PK\x03\x04"), bytes(150000, 29)]),
  },
};


// ------------------------------------------------------------ tela
let BASE = "";
async function login(page) {
  await page.goto(BASE + "/login", { waitUntil: "networkidle" });
  await page.fill("#email", EMAIL_MASTER);
  await page.fill("#senha", SENHA_MASTER);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
}

async function abrir(page, consulta = "") {
  await page.goto(BASE + "/email" + consulta, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "✎ Enviar e-mail" }).waitFor({ timeout: 30000 });
}

async function semProgresso(local) {
  return esperar(async () => (await local.getByRole("progressbar").count()) === 0, 90000, 300);
}

// Escreve e envia pela janela "Nova mensagem".
async function compor(page, { para = [], cc = [], cco = [], assunto, texto, arquivos = [] }) {
  await page.getByRole("button", { name: "✎ Enviar e-mail" }).click();
  const jan = page.getByRole("dialog", { name: "Nova mensagem" });
  await jan.waitFor();
  for (const e of para) {
    await jan.locator("#npm-dest-para").fill(e);
    await jan.locator("#npm-dest-para").press("Enter");
  }
  if (cc.length || cco.length) await jan.getByRole("button", { name: "Cc / Cco" }).click();
  for (const e of cc) {
    await jan.locator("#npm-dest-cc").fill(e);
    await jan.locator("#npm-dest-cc").press("Enter");
  }
  for (const e of cco) {
    await jan.locator("#npm-dest-cco").fill(e);
    await jan.locator("#npm-dest-cco").press("Enter");
  }
  await jan.locator("#npm-assunto-n").fill(assunto);
  await jan.locator(".ProseMirror").click();
  await page.keyboard.type(texto);
  if (arquivos.length) {
    await jan.locator('[data-teste="anexar"]').setInputFiles(arquivos);
    await jan.getByRole("button", { name: `Tirar o anexo ${arquivos[arquivos.length - 1].name}` }).waitFor({ timeout: 30000 });
    await semProgresso(jan);
  }
  return jan;
}

async function enviarJanela(page, jan) {
  await jan.getByRole("button", { name: "Enviar", exact: true }).click();
  await jan.waitFor({ state: "detached", timeout: 90000 }).catch(() => {});
}

async function linhaPorAssunto(assunto) {
  const { data } = await admin
    .from("email_messages")
    .select("id, status, folder, folder_id, direction, to_emails, cc_emails, bcc_emails, attachments, read_at, error, starred")
    .eq("tenant_id", TENANT)
    .eq("subject", assunto)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data ?? [])[0] ?? null;
}

function envioPorAssunto(resend, assunto) {
  return [...resend.estado.envios].reverse().find((e) => e.json.subject === assunto) ?? null;
}

function anexosBatem(envio, arquivos) {
  if (!envio || envio.anexos.length !== arquivos.length) return false;
  return arquivos.every((a) => envio.anexos.some((x) => x.nome === a.name && x.status === 200 && x.sha === sha(a.buffer)));
}

// Mensagem que "chegou" (Resend falsa + webhook assinado).
async function chegar(resend, { assunto, de = CLIENTE, nome = "Cliente E2E", cc = [], html, anexos = [] }) {
  const id = `e2e-cli-${EPOCH}-${Math.floor(Math.random() * 1e9)}`;
  resend.receber(
    id,
    {
      from: `${nome} <${de}>`,
      to: ["contato@nuvemdepapel.com.br"],
      cc,
      subject: assunto,
      html: html ?? `<p>Corpo de ${assunto}</p>`,
      text: null,
      message_id: `<${id}@example.com>`,
    },
    anexos.map((a) => ({ nome: a.name, tipo: a.mimeType, dados: a.buffer }))
  );
  const r = await webhook(BASE, { type: "email.received", data: { email_id: id } });
  const linha = await esperar(() => linhaPorAssunto(assunto), 15000);
  return { r, linha, emailId: id };
}

// ------------------------------------------------------------ blocos
async function blocoEnvio(page, resend) {
  // E1: um anexo, com Para, Cc (cópia) e Cco (cópia oculta)
  const a1 = `${M} um anexo`;
  let jan = await compor(page, {
    para: [CLIENTE],
    cc: ["copia.e2e@example.com"],
    cco: ["oculta.e2e@example.com"],
    assunto: a1,
    texto: "Mensagem com um anexo.",
    arquivos: [ARQ.texto],
  });
  await enviarJanela(page, jan);
  let env1 = await esperar(() => envioPorAssunto(resend, a1));
  check("E1 enviar com 1 anexo chega na Resend", !!env1);
  check("E1 Para/Cc/Cco corretos", env1 && env1.json.to?.includes(CLIENTE) && env1.json.cc?.includes("copia.e2e@example.com") && env1.json.bcc?.includes("oculta.e2e@example.com"), JSON.stringify(env1 && { to: env1.json.to, cc: env1.json.cc, bcc: env1.json.bcc }));
  check("E1 anexo íntegro (SHA-256)", anexosBatem(env1, [ARQ.texto]), JSON.stringify(env1?.anexos));
  const l1 = await esperar(async () => {
    const l = await linhaPorAssunto(a1);
    return l && l.status === "sent" ? l : null;
  });
  check("E1 fica em Enviados com status sent", l1 && l1.folder === "sent", JSON.stringify(l1 && { s: l1.status, f: l1.folder }));
  await abrir(page, "?pasta=sent");
  check("E1 aparece na pasta Enviados", await page.getByRole("option").filter({ hasText: a1 }).first().isVisible().catch(() => false));

  // E2..E5: vídeo (12 MB), PDF, documento, e os três juntos
  const casos = [
    ["E2 vídeo 12 MB", [ARQ.video]],
    ["E3 PDF", [ARQ.pdf]],
    ["E4 documento", [ARQ.doc]],
    ["E5 três juntos", [ARQ.video, ARQ.pdf, ARQ.doc]],
  ];
  for (const [nome, arquivos] of casos) {
    const assunto = `${M} ${nome}`;
    jan = await compor(page, { para: [CLIENTE], assunto, texto: nome, arquivos });
    await enviarJanela(page, jan);
    const e = await esperar(() => envioPorAssunto(resend, assunto), 60000);
    check(`${nome}: anexos chegam íntegros`, anexosBatem(e, arquivos), JSON.stringify(e?.anexos?.map((x) => [x.nome, x.status, x.tamanho])));
  }

  // E6: executável recusado na hora de anexar
  await page.getByRole("button", { name: "✎ Enviar e-mail" }).click();
  jan = page.getByRole("dialog", { name: "Nova mensagem" });
  await jan.locator('[data-teste="anexar"]').setInputFiles([{ name: "virus.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") }]);
  const recusa = await esperar(async () => (await page.getByText(/Tipo de arquivo não permitido: virus.exe/).count()) > 0, 8000);
  check("E6 .exe recusado", !!recusa);
  check("E6 .exe não entra na lista", (await jan.getByRole("button", { name: "Tirar o anexo virus.exe" }).count()) === 0);
  await jan.getByRole("button", { name: "Descartar" }).click();
  await jan.waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
}

async function blocoSaida(page, resend) {
  // S1: Resend fora do ar → Caixa de saída → Tentar de novo
  const assunto = `${M} caixa de saida`;
  resend.estado.falhar = true;
  const jan = await compor(page, { para: [CLIENTE], assunto, texto: "Vai falhar primeiro.", arquivos: [ARQ.pdf] });
  await enviarJanela(page, jan);
  const falhou = await esperar(async () => {
    const l = await linhaPorAssunto(assunto);
    return l && l.status === "failed" ? l : null;
  });
  check("S1 falha no envio deixa status failed", !!falhou, JSON.stringify(await linhaPorAssunto(assunto)));
  check("S1 aviso 'Não saiu agora' na tela", await page.getByText(/Não saiu agora/).first().isVisible().catch(() => false));
  resend.estado.falhar = false;
  await abrir(page, "?pasta=outbox");
  const item = page.getByRole("option").filter({ hasText: assunto }).first();
  check("S2 aparece na Caixa de saída", await item.isVisible().catch(() => false));
  await item.click();
  await page.getByRole("button", { name: /Tentar de novo/ }).click();
  const saiu = await esperar(async () => {
    const l = await linhaPorAssunto(assunto);
    return l && l.status === "sent" ? l : null;
  });
  check("S3 Tentar de novo envia", !!saiu);
  check("S3 anexo íntegro no reenvio", anexosBatem(envioPorAssunto(resend, assunto), [ARQ.pdf]));
}

async function blocoRascunho(page) {
  const assunto = `${M} rascunho`;
  await page.getByRole("button", { name: "✎ Enviar e-mail" }).click();
  const jan = page.getByRole("dialog", { name: "Nova mensagem" });
  await jan.locator("#npm-dest-para").fill(CLIENTE);
  await jan.locator("#npm-dest-para").press("Enter");
  await jan.locator("#npm-assunto-n").fill(assunto);
  await jan.locator(".ProseMirror").click();
  await page.keyboard.type("Texto do rascunho.");
  const salvo = await esperar(async () => (await jan.getByText("Rascunho salvo").count()) > 0, 15000);
  check("R1 rascunho salvo sozinho", !!salvo);
  await jan.getByRole("button", { name: "Fechar (fica no Rascunhos)" }).click();
  const l = await esperar(async () => {
    const x = await linhaPorAssunto(assunto);
    return x && x.status === "draft" ? x : null;
  });
  check("R2 fica na pasta Rascunhos", l && l.folder === "drafts", JSON.stringify(l && { s: l.status, f: l.folder }));
  await abrir(page, "?pasta=drafts");
  const item = page.getByRole("option").filter({ hasText: assunto }).first();
  check("R2 listado em Rascunhos", await item.isVisible().catch(() => false));
  await item.click();
  const desc = page.getByRole("button", { name: "Descartar" }).first();
  await desc.waitFor({ timeout: 15000 });
  await desc.click();
  const sumiu = await esperar(async () => !(await linhaPorAssunto(assunto)), 15000);
  check("R3 Descartar apaga o rascunho", !!sumiu);
}

async function blocoRecebido(page, resend) {
  const assunto = `${M} recebido com anexos`;
  const { r, linha } = await chegar(resend, { assunto, cc: ["outro.e2e@example.com"], anexos: [ARQ.pdf, ARQ.texto] });
  check("C1 webhook assinado recebe (200)", r.status === 200 && r.corpo?.status === "recebido", JSON.stringify(r));
  check("C1 cai na Entrada da conta da empresa", linha && linha.folder === "inbox" && linha.direction === "inbound");
  check("C1 anexos guardados", linha && linha.attachments?.length === 2 && linha.attachments.every((a) => a.storage_path));
  await abrir(page, "?pasta=inbox");
  const item = page.getByRole("option").filter({ hasText: assunto }).first();
  check("C2 aparece na Entrada (não lida)", await item.isVisible().catch(() => false));
  await item.click();
  await page.getByRole("region", { name: "Mensagem aberta" }).waitFor({ timeout: 20000 });
  const lida = await esperar(async () => (await linhaPorAssunto(assunto))?.read_at, 10000);
  check("C3 abrir marca como lida", !!lida);
  check("C4 botão de cada anexo", (await page.getByRole("button", { name: `Abrir anexo ${ARQ.pdf.name}` }).count()) === 1);

  // C5: Baixar todos (.zip) montado no navegador
  const [down] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    page.getByRole("button", { name: /Baixar todos/ }).click(),
  ]);
  const arquivoZip = await down.path();
  const itens = lerZip(fs.readFileSync(arquivoZip));
  const okZip = [ARQ.pdf, ARQ.texto].every((a) => itens.some((i) => i.nome === a.name && i.crcOk && sha(i.dados) === sha(a.buffer)));
  check("C5 .zip com os 2 anexos íntegros", okZip, itens.map((i) => i.nome).join(", "));

  // C6: imprimir (window.print trocado por marcador)
  await page.evaluate(() => {
    window.__impresso = 0;
    window.print = () => {
      window.__impresso++;
    };
  });
  await page.getByRole("button", { name: /Imprimir/ }).click();
  check("C6 Imprimir chama a impressão", (await page.evaluate(() => window.__impresso)) === 1);

  // C7: Responder (embutido)
  await page.getByRole("button", { name: "↩ Responder", exact: true }).click();
  let form = page.getByRole("form", { name: "Responder" });
  await form.waitFor({ timeout: 15000 });
  await form.locator(".ProseMirror").click();
  await page.keyboard.type("Resposta E2E. ");
  await form.getByRole("button", { name: "Enviar", exact: true }).click();
  const re = await esperar(() => envioPorAssunto(resend, `Re: ${assunto}`), 30000);
  check("C7 Responder vai para o remetente", re && re.json.to?.includes(CLIENTE) && !(re.json.cc || []).length, JSON.stringify(re && { to: re.json.to, cc: re.json.cc }));
  check("C7 resposta leva In-Reply-To", re && JSON.stringify(re.json.headers || {}).includes(`@example.com`));

  // C8: Responder a todos (inclui o Cc)
  await abrir(page, `?pasta=inbox&m=${linha.id}`);
  await page.getByRole("button", { name: /Responder a todos/ }).click();
  form = page.getByRole("form", { name: "Responder a todos" });
  await form.waitFor({ timeout: 15000 });
  await form.locator("#npm-assunto-r").fill(`Re todos: ${assunto}`);
  await form.getByRole("button", { name: "Enviar", exact: true }).click();
  const todos = await esperar(() => envioPorAssunto(resend, `Re todos: ${assunto}`), 30000);
  check("C8 Responder a todos copia quem estava no Cc", todos && todos.json.to?.includes(CLIENTE) && todos.json.cc?.includes("outro.e2e@example.com"), JSON.stringify(todos && { to: todos.json.to, cc: todos.json.cc }));

  // C9: Encaminhar com os anexos originais
  await abrir(page, `?pasta=inbox&m=${linha.id}`);
  await page.getByRole("button", { name: /Encaminhar/ }).click();
  form = page.getByRole("form", { name: "Encaminhar" });
  await form.waitFor({ timeout: 15000 });
  await form.locator("#npm-dest-para").fill("parceiro.e2e@example.com");
  await form.locator("#npm-dest-para").press("Enter");
  await form.getByRole("button", { name: "Enviar", exact: true }).click();
  const enc = await esperar(() => envioPorAssunto(resend, `Enc: ${assunto}`), 30000);
  check("C9 Encaminhar leva os 2 anexos íntegros", anexosBatem(enc, [ARQ.pdf, ARQ.texto]), JSON.stringify(enc?.anexos?.map((x) => [x.nome, x.status])));
  return linha;
}

async function pastaPorNome(nome) {
  const { data } = await admin.from("email_folders").select("id, name, parent_id").eq("tenant_id", TENANT).eq("name", nome).maybeSingle();
  return data;
}

async function config(page, aba) {
  const dlg = page.getByRole("dialog", { name: "Configurações do e-mail" });
  if (!(await dlg.isVisible().catch(() => false))) await page.getByRole("button", { name: "Configurações do e-mail" }).click();
  await dlg.getByRole("tab", { name: aba }).click();
  return dlg;
}

async function blocoPastas(page, resend) {
  page.on("dialog", (d) => d.accept()); // confirmações (apagar pasta, esvaziar lixo)
  const PAI = `Clientes ${EPOCH}`;
  const FILHA = `Camila ${EPOCH}`;
  const NOVO = `Camila Silva ${EPOCH}`;
  await abrir(page, "?pasta=inbox");
  await page.getByRole("button", { name: "Criar pasta" }).click();
  let dlg = await config(page, "Pastas");
  await dlg.getByLabel("Nome da pasta nova").fill(PAI);
  await dlg.getByRole("button", { name: "Criar pasta" }).click();
  const pai = await esperar(() => pastaPorNome(PAI));
  check("P1 criar pasta", !!pai);
  await dlg.getByLabel("Nome da pasta nova").fill(FILHA);
  await dlg.getByLabel("Dentro de").selectOption(pai.id);
  await dlg.getByRole("button", { name: "Criar pasta" }).click();
  const filha = await esperar(async () => {
    const p = await pastaPorNome(FILHA);
    return p && p.parent_id === pai.id ? p : null;
  });
  check("P2 criar subpasta dentro da pasta do cliente", !!filha);
  await dlg.getByRole("row").filter({ hasText: FILHA }).getByRole("button", { name: "Renomear" }).click();
  await dlg.getByLabel(`Novo nome de ${FILHA}`).fill(NOVO);
  await dlg.getByRole("button", { name: "Salvar" }).click();
  const ren = await esperar(() => pastaPorNome(NOVO));
  check("P3 renomear pasta", ren && ren.id === filha.id);
  await dlg.getByLabel(`Mover a pasta ${NOVO}`).selectOption("");
  const raiz = await esperar(async () => {
    const p = await pastaPorNome(NOVO);
    return p && p.parent_id === null ? p : null;
  });
  check("P4 mover pasta para a raiz", !!raiz);
  await dlg.getByLabel(`Mover a pasta ${NOVO}`).selectOption(pai.id);
  const volta = await esperar(async () => {
    const p = await pastaPorNome(NOVO);
    return p && p.parent_id === pai.id ? p : null;
  });
  check("P5 mover pasta para dentro de outra", !!volta);
  await dlg.getByRole("button", { name: "Fechar" }).click();

  // Mover mensagens: pela seleção e arrastando
  const a1 = `${M} mover selecao`;
  const a2 = `${M} mover arrastando`;
  const m1 = (await chegar(resend, { assunto: a1 })).linha;
  const m2 = (await chegar(resend, { assunto: a2 })).linha;
  await abrir(page, "?pasta=inbox");
  await page.getByRole("checkbox", { name: `Selecionar: ${a1}` }).check();
  await page.getByRole("combobox", { name: "Mover selecionadas para" }).selectOption(pai.id);
  const mv1 = await esperar(async () => {
    const l = await linhaPorAssunto(a1);
    return l && l.folder === "custom" && l.folder_id === pai.id ? l : null;
  });
  check("M1 mover pela seleção", !!mv1);
  await abrir(page, "?pasta=inbox");
  const item2 = page.getByRole("option").filter({ hasText: a2 }).first();
  await item2.dragTo(page.getByRole("navigation", { name: "Pastas" }).getByRole("button", { name: new RegExp(NOVO) }));
  const mv2 = await esperar(async () => {
    const l = await linhaPorAssunto(a2);
    return l && l.folder_id === volta.id ? l : null;
  });
  check("M2 mover arrastando para a subpasta", !!mv2);
  await abrir(page, `?pasta=${volta.id}`);
  check("M3 subpasta lista a mensagem movida", await page.getByRole("option").filter({ hasText: a2 }).first().isVisible().catch(() => false));

  // Regra de cliente: remetente → pasta, aplicando no que já está na Entrada
  const REM = `regra.${EPOCH}@cliente-e2e.com.br`;
  const a3 = `${M} regra antiga`;
  await chegar(resend, { assunto: a3, de: REM });
  dlg = await config(page, "Regras");
  await dlg.getByLabel("Quando").selectOption("remetente");
  await dlg.getByLabel("For igual a").fill(REM);
  await dlg.getByLabel("Fazer").selectOption("pasta");
  await dlg.getByRole("combobox", { name: /^Pasta/ }).selectOption(pai.id);
  await dlg.getByRole("button", { name: "Criar regra" }).click();
  const antiga = await esperar(async () => {
    const l = await linhaPorAssunto(a3);
    return l && l.folder_id === pai.id ? l : null;
  });
  check("G1 regra aplicada no que já estava na Entrada", !!antiga);
  await dlg.getByRole("button", { name: "Fechar" }).click();
  const a4 = `${M} regra nova`;
  const nova = (await chegar(resend, { assunto: a4, de: REM })).linha;
  check("G2 e-mail novo do cliente cai direto na pasta", nova && nova.folder === "custom" && nova.folder_id === pai.id, JSON.stringify(nova && { f: nova.folder }));

  // Apagar pasta: as mensagens voltam para a Entrada
  dlg = await config(page, "Pastas");
  await dlg.getByRole("row").filter({ has: page.locator("td:first-child").getByText(PAI, { exact: true }) }).getByRole("button", { name: "Apagar" }).click();
  const apagada = await esperar(async () => !(await pastaPorNome(PAI)) && !(await pastaPorNome(NOVO)));
  const avisoP6 = apagada ? "" : await dlg.locator("[role=alert],[role=status]").allInnerTexts().catch(() => []);
  check("P6 apagar pasta (com a subpasta)", !!apagada, apagada ? "" : JSON.stringify({ avisoP6, pai: await pastaPorNome(PAI), filha: await pastaPorNome(NOVO) }));
  const voltaram = await esperar(async () => {
    const ls = await Promise.all([a1, a2, a3].map(linhaPorAssunto));
    return ls.every((l) => l && l.folder === "inbox" && !l.folder_id);
  });
  check("P7 mensagens da pasta apagada voltam para a Entrada", !!voltaram);
  await dlg.getByRole("button", { name: "Fechar" }).click();
  return { m1, m2 };
}

async function blocoSpamLixo(page, resend) {
  const SPAMMER = `promo.${EPOCH}@spam-e2e.com`;
  const a1 = `${M} spam`;
  const m = (await chegar(resend, { assunto: a1, de: SPAMMER })).linha;
  await abrir(page, `?pasta=inbox&m=${m.id}`);
  await page.getByRole("button", { name: "⚠ Spam", exact: true }).click();
  const noSpam = await esperar(async () => (await linhaPorAssunto(a1))?.folder === "spam");
  check("X1 marcar como Spam", !!noSpam);
  const a2 = `${M} spam de novo`;
  const m2 = (await chegar(resend, { assunto: a2, de: SPAMMER })).linha;
  check("X2 próximo e-mail do mesmo remetente vai para o Spam", m2 && m2.folder === "spam", JSON.stringify(m2 && m2.folder));
  await abrir(page, `?pasta=spam&m=${m2.id}`);
  await page.getByRole("button", { name: /Não é spam/ }).click();
  const deVolta = await esperar(async () => (await linhaPorAssunto(a2))?.folder === "inbox");
  check("X3 Não é spam devolve para a Entrada", !!deVolta);
  const a3 = `${M} depois de nao spam`;
  const m3 = (await chegar(resend, { assunto: a3, de: SPAMMER })).linha;
  check("X4 depois de 'Não é spam' o remetente volta para a Entrada", m3 && m3.folder === "inbox");

  // Lixo: mandar, restaurar, apagar de vez, esvaziar
  await abrir(page, `?pasta=inbox&m=${m3.id}`);
  await page.getByRole("button", { name: "🗑 Lixo", exact: true }).click();
  check("L1 mandar para o Lixo", !!(await esperar(async () => (await linhaPorAssunto(a3))?.folder === "trash")));
  await abrir(page, `?pasta=trash&m=${m3.id}`);
  await page.getByRole("button", { name: /Restaurar/ }).click();
  check("L2 Restaurar volta para a Entrada", !!(await esperar(async () => (await linhaPorAssunto(a3))?.folder === "inbox")));
  await abrir(page, `?pasta=inbox&m=${m3.id}`);
  await page.getByRole("button", { name: "🗑 Lixo", exact: true }).click();
  await esperar(async () => (await linhaPorAssunto(a3))?.folder === "trash");
  await abrir(page, `?pasta=trash&m=${m3.id}`);
  await page.getByRole("button", { name: "Apagar de vez" }).click();
  await page.getByRole("button", { name: "Sim, apagar" }).click();
  check("L3 Apagar de vez some do banco", !!(await esperar(async () => !(await linhaPorAssunto(a3)))));
  // seleção → Lixo → Esvaziar
  await abrir(page, "?pasta=inbox");
  await page.getByRole("checkbox", { name: `Selecionar: ${a2}` }).check();
  await page.getByRole("toolbar", { name: "Ações nas selecionadas" }).getByRole("button", { name: /Lixo/ }).click();
  await esperar(async () => (await linhaPorAssunto(a2))?.folder === "trash");
  await abrir(page, "?pasta=trash");
  await page.getByRole("button", { name: /Esvaziar/ }).click();
  check("L4 Esvaziar o Lixo", !!(await esperar(async () => !(await linhaPorAssunto(a2)))));
  await admin.from("email_rules").delete().eq("tenant_id", TENANT).ilike("pattern", `%${EPOCH}%`);
}

// ------------------------------------------------------------ limpeza
async function limpar() {
  const { data: msgs } = await admin.from("email_messages").select("id, attachments").eq("tenant_id", TENANT).ilike("subject", `%${M}%`);
  const caminhos = (msgs ?? []).flatMap((m) => (m.attachments ?? []).map((a) => a.storage_path).filter(Boolean));
  for (let i = 0; i < caminhos.length; i += 100) await admin.storage.from("email-attachments").remove(caminhos.slice(i, i + 100));
  if (msgs?.length) await admin.from("email_messages").delete().in("id", msgs.map((m) => m.id));
  await admin.from("email_rules").delete().eq("tenant_id", TENANT).ilike("pattern", `%${EPOCH}%`);
  await admin.from("email_folders").delete().eq("tenant_id", TENANT).ilike("name", `%${EPOCH}%`);
  await admin.from("webhook_events").delete().like("external_id", `e2e-cli-${EPOCH}%`);
  const { count } = await admin.from("email_messages").select("id", { count: "exact", head: true }).ilike("subject", `%${M}%`);
  console.log(`limpeza: ${msgs?.length ?? 0} mensagens, ${caminhos.length} arquivos; restam ${count ?? "?"}`);
}

// ------------------------------------------------------------ principal
(async () => {
  if (!env.RESEND_WEBHOOK_SECRET) throw new Error("Falta RESEND_WEBHOOK_SECRET no .env.local (TESTE).");
  const resend = await abrirResend(PORTA_RESEND);
  const next = await subirNext(RAIZ, PORTA_NEXT, {
    RESEND_API_KEY: "re_falso",
    RESEND_API_URL: `http://127.0.0.1:${PORTA_RESEND}`,
    EMAIL_CRED_KEY: process.env.E2E_EMAIL_CRED_KEY || crypto.randomBytes(32).toString("hex"),
  });
  BASE = next.base;
  console.log(`servidor de teste: ${BASE}`);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errosTela = [];
  page.on("pageerror", (e) => errosTela.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errosTela.push(`console: ${m.text()}`));
  const blocos = [
    ["envio", blocoEnvio],
    ["saida", blocoSaida],
    ["rascunho", blocoRascunho],
    ["recebido", blocoRecebido],
    ["pastas", blocoPastas],
    ["spam-lixo", blocoSpamLixo],
  ];
  const so = process.env.E2E_BLOCOS ? process.env.E2E_BLOCOS.split(",") : null;
  try {
    await login(page);
    for (const [nome, fn] of blocos) {
      if (so && !so.includes(nome)) continue;
      console.log(`--- bloco ${nome}`);
      try {
        await abrir(page, "?pasta=inbox");
        await fn(page, resend);
      } catch (e) {
        check(`bloco ${nome} sem erro`, false, (e && e.message ? e.message : String(e)).split("\n")[0]);
        if (errosTela.length) console.log(errosTela.slice(-5).join("\n").slice(0, 2000));
        await page.screenshot({ path: path.join(require("os").tmpdir(), `email-cliente-${nome}.png`) }).catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
    if (process.env.E2E_LOG) console.log(next.log.join("").slice(-4000));
    next.parar();
    await resend.fechar();
    await limpar().catch((e) => console.log("aviso limpeza:", e.message));
  }
  const falhas = resultados.filter((r) => !r.ok);
  console.log(`\nemail-cliente: ${resultados.length - falhas.length}/${resultados.length} PASS`);
  process.exit(falhas.length ? 1 : 0);
})().catch((e) => {
  console.error("ERRO:", e);
  process.exit(1);
});
