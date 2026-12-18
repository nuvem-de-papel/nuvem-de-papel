/* E2E dos botões do /email (18/12/2026): Anexar (Responder e Compor),
 * Baixar todos (.zip) e Apagar.
 * Requisitos: npm run build && npm run start (:3000) + .env.local do TESTE.
 * Uso: node e2e/email-botoes.cjs [BASE]
 * Modo Resend falso (envio com anexo de verdade, sem sair da máquina):
 *   suba o servidor com RESEND_API_KEY=re_falso e
 *   RESEND_API_URL=http://127.0.0.1:3199 e rode com E2E_RESEND_MOCK=1.
 *   Este teste abre o servidor falso na porta 3199 e confere o que chegou.
 * Sem o modo falso, o envio com anexo só confere o aviso de RESEND_API_KEY. */
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");
const { execSync } = require("child_process");
const http = require("http");
const os = require("os");
const zlib = require("zlib");
const fs = require("fs");
const path = require("path");

const BASE = process.argv[2] || process.env.E2E_BASE || "http://localhost:3000";
const MOCK = process.env.E2E_RESEND_MOCK === "1";
const PORTA_MOCK = 3199;
const { email: EMAIL_MASTER, password: SENHA_MASTER } = require("./_credenciais-e2e.cjs");
const TENANT = "00000000-0000-0000-0000-000000000001";
const EPOCH = Date.now();
const marcador = `E2E-BOTOES-${EPOCH}`;
const PASTA = `e2e-botoes-${EPOCH}`;
const REMETENTE = "remetente-botoes@example.com";

function lerEnv() {
  const env = {};
  for (const linha of fs.readFileSync(path.join(__dirname, "..", ".env.local"), "utf8").split(/\r?\n/)) {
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
  resultados.push({ ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"} - ${nome}${detalhe ? " | " + detalhe : ""}`);
}

// Leitor de .zip feito aqui (diretório central + CRC do zlib), independente
// de src/lib/zip.ts.
function lerZip(buf) {
  const fim = buf.length - 22;
  if (buf.readUInt32LE(fim) !== 0x06054b50) throw new Error("sem fim de diretório");
  const qtd = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const itens = [];
  for (let i = 0; i < qtd; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("diretório central inválido");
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

// Servidor falso da Resend: guarda cada POST /emails e devolve um id.
const recebidosMock = [];
function abrirMock() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const partes = [];
      req.on("data", (c) => partes.push(c));
      req.on("end", () => {
        let json = null;
        try {
          json = JSON.parse(Buffer.concat(partes).toString("utf8"));
        } catch {}
        recebidosMock.push({ url: req.url, auth: !!req.headers.authorization, json });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: `mock_${EPOCH}_${recebidosMock.length}` }));
      });
    });
    srv.listen(PORTA_MOCK, "127.0.0.1", () => resolve(srv));
  });
}

function compilarLibs() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "email-botoes-"));
  execSync(
    `npx tsc src/lib/zip.ts src/lib/email-anexos.ts --outDir "${tmp}" --module commonjs ` +
      `--strict --target es2020 --skipLibCheck`,
    { cwd: path.join(__dirname, ".."), stdio: "pipe" }
  );
  return { zip: require(path.join(tmp, "zip.js")), regras: require(path.join(tmp, "email-anexos.js")) };
}

async function login(page) {
  await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
  await page.fill("#email", EMAIL_MASTER);
  await page.fill("#senha", SENHA_MASTER);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
}

const ARQ1 = { nome: "nota fiscal ção.txt", dados: Buffer.from(`conteúdo E2E ${EPOCH}\n`, "utf8") };
const ARQ2 = { nome: "imagem.bin", dados: Buffer.from(Array.from({ length: 50000 }, (_, i) => (i * 31) % 256)) };
const idsCriados = [];
const caminhosStorage = [];

async function injetar(campos) {
  const { data, error } = await admin
    .from("email_messages")
    .insert({
      tenant_id: TENANT,
      status: "received",
      source: "system",
      from_email: REMETENTE,
      from_name: "Remetente Botões",
      to_emails: ["contato@nuvemdepapel.com.br"],
      html: "<p>Corpo E2E botões</p>",
      attachments: [],
      ...campos,
    })
    .select("id")
    .single();
  if (data) idsCriados.push(data.id);
  return { data, error };
}

async function arquivoNoStorage(caminho) {
  const { data } = await admin.storage.from("email-attachments").download(caminho);
  return data ? Buffer.from(await data.arrayBuffer()) : null;
}

async function abrirMensagem(page, texto) {
  const item = page.locator("button", { hasText: texto }).first();
  await item.waitFor({ timeout: 20000 });
  await item.click();
  await page.locator('iframe[title="Mensagem"]').waitFor({ timeout: 15000 });
}

async function baixarZip(page) {
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    page.getByRole("button", { name: "Baixar todos (.zip)" }).click(),
  ]);
  return { nome: dl.suggestedFilename(), buf: fs.readFileSync(await dl.path()) };
}

(async () => {
  let mock = null;
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    // ------------------------------------------------- regras puras (U) --
    const { zip, regras } = compilarLibs();
    const z = lerZip(Buffer.from(zip.criarZip([ARQ1, ARQ2, { nome: ARQ1.nome, dados: Buffer.from("x") }])));
    check(
      "U1 zip lido por leitor independente, CRC certo",
      z.length === 3 && z.every((i) => i.crcOk) && z[0].dados.equals(ARQ1.dados) && z[1].dados.equals(ARQ2.dados),
      z.map((i) => i.nome).join(" | ")
    );
    check("U2 nome repetido vira (2)", z[2].nome === "nota fiscal ção (2).txt", z[2].nome);
    check("U3 crc32 igual ao zlib", zip.crc32(ARQ2.dados) === zlib.crc32(ARQ2.dados));
    check("U4 anexo comum aceito", regras.validarAnexos([{ nome: "a.pdf", tamanho: 10 }]) === null);
    check("U5 executável recusado", /não permitido/.test(regras.validarAnexos([{ nome: "x.EXE", tamanho: 1 }]) || ""));
    check("U6 6 arquivos recusados", /máximo 5/.test(regras.validarAnexos(Array(6).fill({ nome: "a.pdf", tamanho: 1 })) || ""));
    check(
      "U7 mais de 3 MB recusado",
      /limite é 3 MB/.test(regras.validarAnexos([{ nome: "a.pdf", tamanho: 3 * 1024 * 1024 + 1 }]) || "")
    );

    if (MOCK) mock = await abrirMock();

    // --------------------------------------- mensagem com 2 anexos (Z) --
    const anexos = [];
    for (const [i, a] of [ARQ1, ARQ2].entries()) {
      const caminho = `${PASTA}/${i + 1}-arquivo${i + 1}`;
      const up = await admin.storage.from("email-attachments").upload(caminho, a.dados, { upsert: true });
      if (!up.error) caminhosStorage.push(caminho);
      anexos.push({ filename: a.nome, content_type: null, size: a.dados.length, storage_path: caminho });
    }
    const comAnexo = await injetar({
      direction: "inbound",
      subject: `${marcador} com anexos`,
      external_message_id: `e2e-botoes-a-${EPOCH}`,
      attachments: anexos,
    });
    const semAnexo = await injetar({
      direction: "inbound",
      subject: `${marcador} sem anexo`,
      external_message_id: `e2e-botoes-b-${EPOCH}`,
    });
    check("Z0 mensagens de teste injetadas", !comAnexo.error && !semAnexo.error && caminhosStorage.length === 2);

    const page = await browser.newPage();
    page.on("dialog", (d) => d.dismiss());
    await login(page);
    await page.goto(BASE + "/email", { waitUntil: "domcontentloaded" });

    await abrirMensagem(page, `${marcador} sem anexo`);
    check(
      "Z1 sem anexo não mostra Baixar todos",
      (await page.getByRole("button", { name: "Baixar todos (.zip)" }).count()) === 0
    );

    await abrirMensagem(page, `${marcador} com anexos`);
    const baixado = await baixarZip(page);
    const itens = lerZip(baixado.buf);
    check(
      "Z2 .zip baixado com os 2 anexos iguais aos originais",
      itens.length === 2 &&
        itens.every((i) => i.crcOk) &&
        itens[0].nome === ARQ1.nome &&
        itens[0].dados.equals(ARQ1.dados) &&
        itens[1].dados.equals(ARQ2.dados),
      `${baixado.nome} | ${itens.map((i) => `${i.nome}:${i.dados.length}`).join(", ")}`
    );
    check("Z3 nome do .zip leva o assunto", /^anexos-E2E-BOTOES-\d+-com-anexos-\d{4}-\d{2}-\d{2}\.zip$/.test(baixado.nome), baixado.nome);
    check("Z4 aviso de sucesso na tela", await page.getByText("2 anexo(s) baixado(s) em .zip.").isVisible());

    // ------------------------------------------- anexar ao responder (A) --
    await page.getByRole("button", { name: "Responder", exact: true }).click();
    const entradaArq = page.locator('input[aria-label="Anexar arquivos"]');
    await entradaArq.setInputFiles([{ name: "virus.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") }]);
    check("A1 executável recusado na tela", await page.getByText("Tipo de arquivo não permitido: virus.exe.").isVisible());
    await entradaArq.setInputFiles([
      { name: "grande.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(3 * 1024 * 1024 + 10, 1) },
    ]);
    check("A2 mais de 3 MB recusado na tela", await page.getByText(/o limite é 3 MB/).isVisible());
    await entradaArq.setInputFiles([
      { name: ARQ1.nome, mimeType: "text/plain", buffer: ARQ1.dados },
      { name: "remover.txt", mimeType: "text/plain", buffer: Buffer.from("tirar") },
    ]);
    const escolhidos = page.locator('ul[aria-label="Anexos escolhidos"]');
    check("A3 dois anexos listados", (await escolhidos.locator("li", { hasText: "(" }).count()) === 2);
    await page.getByRole("button", { name: "Remover remover.txt" }).click();
    check("A4 remover tira o arquivo da lista", (await escolhidos.locator("li", { hasText: "remover.txt" }).count()) === 0);

    check("A0 Responder limpa o aviso do .zip", (await page.getByText("2 anexo(s) baixado(s) em .zip.").count()) === 0);
    await page.fill('textarea[aria-label="Texto da resposta"]', "Resposta com anexo E2E");
    await page.getByRole("button", { name: "Enviar resposta" }).click();
    const fb = page.getByRole("status").filter({ hasText: /Resposta enviada|RESEND_API_KEY|Falha/ }).first();
    await fb.waitFor({ timeout: 20000 });
    const textoFb = (await fb.textContent()) ?? "";
    if (MOCK) {
      check("A5 resposta com anexo aceita", textoFb === `Resposta enviada para ${REMETENTE}.`, textoFb);
      const env1 = recebidosMock.find((r) => r.json?.to?.[0] === REMETENTE);
      const at = env1?.json?.attachments ?? [];
      check(
        "A6 Resend recebeu 1 anexo com o conteúdo certo",
        at.length === 1 && at[0].filename === ARQ1.nome && Buffer.from(at[0].content, "base64").equals(ARQ1.dados),
        JSON.stringify(at.map((a) => a.filename))
      );
      const { data: saida } = await admin
        .from("email_messages")
        .select("id, status, resend_id, attachments, related_id")
        .eq("related_id", comAnexo.data.id)
        .maybeSingle();
      if (saida) idsCriados.push(saida.id);
      const guardado = saida?.attachments?.[0]?.storage_path
        ? await arquivoNoStorage(saida.attachments[0].storage_path)
        : null;
      if (saida?.attachments?.[0]?.storage_path) caminhosStorage.push(saida.attachments[0].storage_path);
      check(
        "A7 trilha: sent + cópia do anexo no Storage",
        saida?.status === "sent" && /^mock_/.test(saida?.resend_id ?? "") && !!guardado && guardado.equals(ARQ1.dados),
        JSON.stringify({ status: saida?.status, anexos: saida?.attachments?.length })
      );
    } else {
      check("A5b resposta com anexo sem credencial mostra o aviso", textoFb.includes("RESEND_API_KEY"), textoFb);
    }

    // ---------------------------------------------- anexar ao compor (C) --
    await page.goto(BASE + "/email", { waitUntil: "domcontentloaded" });
    await page.locator('button[aria-label="Aba compor"]').click();
    await page.fill('input[aria-label="Destinatário"]', "dest-botoes@example.com");
    await page.fill('input[aria-label="Assunto"]', `${marcador} compor`);
    await page.fill('textarea[aria-label="Mensagem"]', "<p>Compor com anexos E2E</p>");
    await page.locator('input[aria-label="Anexar arquivos"]').setInputFiles([
      { name: ARQ1.nome, mimeType: "text/plain", buffer: ARQ1.dados },
      { name: ARQ2.nome, mimeType: "application/octet-stream", buffer: ARQ2.dados },
    ]);
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    const fbC = page.getByRole("status").filter({ hasText: /Mensagem enviada|RESEND_API_KEY|Falha/ }).first();
    await fbC.waitFor({ timeout: 20000 });
    const textoC = (await fbC.textContent()) ?? "";
    if (MOCK) {
      check("C1 composição com 2 anexos enviada", textoC === "Mensagem enviada.", textoC);
      const env2 = recebidosMock.find((r) => r.json?.subject === `${marcador} compor`);
      const at = env2?.json?.attachments ?? [];
      check(
        "C2 Resend recebeu os 2 anexos certos",
        at.length === 2 &&
          at[0].filename === ARQ1.nome &&
          Buffer.from(at[0].content, "base64").equals(ARQ1.dados) &&
          Buffer.from(at[1].content, "base64").equals(ARQ2.dados) &&
          env2.auth,
        JSON.stringify(at.map((a) => a.filename))
      );
      check(
        "C3 lista de anexos limpa depois do envio",
        (await page.locator('ul[aria-label="Anexos escolhidos"]').count()) === 0
      );
      await page.goto(BASE + "/email", { waitUntil: "domcontentloaded" });
      await page.locator('button[aria-label="Aba enviados"]').click();
      await abrirMensagem(page, `${marcador} compor`);
      const zEnv = lerZip((await baixarZip(page)).buf);
      check(
        "C4 aba Enviados: anexos guardados e .zip certo",
        zEnv.length === 2 && zEnv[0].nome === ARQ1.nome && zEnv[1].dados.equals(ARQ2.dados) && zEnv.every((i) => i.crcOk),
        zEnv.map((i) => i.nome).join(" | ")
      );
      check(
        "C5 aba Enviados não tem botão Apagar",
        (await page.getByRole("button", { name: "Apagar", exact: true }).count()) === 0
      );
    } else {
      check("C1b composição com anexo sem credencial mostra o aviso", textoC.includes("RESEND_API_KEY"), textoC);
    }

    // ---------------------------------------------------------- apagar (D) --
    await page.goto(BASE + "/email", { waitUntil: "domcontentloaded" });
    await abrirMensagem(page, `${marcador} com anexos`);
    await page.getByRole("button", { name: "Apagar", exact: true }).click();
    const confirma = page.getByRole("group", { name: "Confirmar apagar" });
    check("D1 pede confirmação na tela", await confirma.isVisible());
    await page.getByRole("button", { name: "Cancelar" }).click();
    const { data: aindaLa } = await admin.from("email_messages").select("id").eq("id", comAnexo.data.id).maybeSingle();
    check("D2 Cancelar não apaga", !(await confirma.isVisible()) && !!aindaLa);

    await page.getByRole("button", { name: "Apagar", exact: true }).click();
    await page.getByRole("button", { name: "Sim, apagar" }).click();
    await page.getByText("Mensagem apagada do portal. A cópia na caixa da Hostinger continua.").waitFor({ timeout: 20000 });
    check(
      "D3 some da lista",
      (await page.locator("button", { hasText: `${marcador} com anexos` }).count()) === 0
    );
    const { data: depois } = await admin.from("email_messages").select("id").eq("id", comAnexo.data.id).maybeSingle();
    check("D4 linha apagada no banco", !depois);
    const { data: restantes } = await admin.storage.from("email-attachments").list(PASTA);
    check("D5 anexos apagados do Storage", (restantes ?? []).length === 0, `restam=${(restantes ?? []).length}`);
    const { data: trilha } = await admin
      .from("audit_log")
      .select("action, before")
      .eq("entity_id", comAnexo.data.id)
      .eq("action", "email.apagado")
      .maybeSingle();
    check("D6 audit_log email.apagado", !!trilha && trilha.before?.anexos === 2, JSON.stringify(trilha?.before ?? null));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("button", { hasText: `${marcador} sem anexo` }).first().waitFor({ timeout: 20000 });
    check(
      "D7 depois de recarregar continua fora e a outra fica",
      (await page.locator("button", { hasText: `${marcador} com anexos` }).count()) === 0
    );
  } catch (e) {
    check("execução sem exceções", false, e instanceof Error ? e.message : String(e));
  } finally {
    await browser.close();
    if (mock) mock.close();
    try {
      const { data: saidas } = await admin
        .from("email_messages")
        .select("id, attachments")
        .ilike("subject", `%${marcador}%`);
      for (const s of saidas ?? []) {
        idsCriados.push(s.id);
        for (const a of s.attachments ?? []) if (a.storage_path) caminhosStorage.push(a.storage_path);
      }
      if (caminhosStorage.length) await admin.storage.from("email-attachments").remove(caminhosStorage);
      if (idsCriados.length) await admin.from("email_messages").delete().in("id", idsCriados);
    } catch (e) {
      console.log("aviso cleanup:", e instanceof Error ? e.message : e);
    }
  }

  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\nE2E botões do /email: ${resultados.length - falhas}/${resultados.length} checks`);
  process.exit(falhas === 0 ? 0 : 1);
})();
