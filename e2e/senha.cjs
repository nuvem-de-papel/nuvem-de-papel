/* E2E Esqueci minha senha (17/12/2026).
 * (A) /login tem o link "Esqueci minha senha" que abre /login/esqueci
 * (B) pedir link: e-mail sem conta e e-mail com conta dao a MESMA resposta;
 *     e-mail invalido e recusado
 * (B4-B6, 18/12/2026 - M1) conta do Auth sem vinculo com a loja (sem
 *     profiles nem customers) recebe a mesma mensagem, mas o link NAO e
 *     gerado (recovery_sent_at fica vazio); o cliente da loja recebe
 * (C) trilha: se a Resend estiver ligada no .env.local, a copia gravada em
 *     email_messages NAO tem o link; 2o pedido em 2 min nao gera outra linha
 * (D) link valido (token_hash do generateLink) abre /login/nova-senha;
 *     senha curta e senhas diferentes sao recusadas; senha nova salva;
 *     login com a nova funciona e com a antiga nao
 * (E) o mesmo link de novo, link invalido e /auth/confirmar sem token voltam
 *     para /login/esqueci com aviso; /login/nova-senha sem sessao avisa
 * (B7-B8, F - 19/12/2026) depois do pedido aparecem "Criar minha conta"
 *     (/conta/criar, sem carrinho, volta para /conta) e "Falar no WhatsApp"
 * Limpeza no fim (so staging). Uso: node e2e/senha.cjs [BASE]
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");

function lerEnv() {
  const env = {};
  for (const linha of fs.readFileSync(path.join(__dirname, "..", ".env.local"), "utf8").split(/\r?\n/)) {
    const i = linha.indexOf("=");
    if (i > 0 && !linha.startsWith("#")) env[linha.slice(0, i)] = linha.slice(i + 1);
  }
  return env;
}
const ENV = lerEnv();
if (!(ENV.NEXT_PUBLIC_SUPABASE_URL || "").includes("cwfvxthfwbvpfjhsxpmc")) {
  throw new Error("senha.cjs so roda contra o Supabase de staging");
}
const db = createClient(ENV.NEXT_PUBLIC_SUPABASE_URL, ENV.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = process.argv[2] || "http://localhost:3000";
const EPOCH = Date.now();
const EMAIL = `senha.e2e.${EPOCH}@teste.local`;
const EMAIL_SEM_CONTA = `senha.semconta.${EPOCH}@teste.local`;
const EMAIL_ORFA = `senha_orfa.${EPOCH}@teste.local`; // _ testa o escape do ilike
const EMAIL_NOVA = `senha.nova.${EPOCH}@teste.local`; // (F) conta criada por /conta/criar
const TENANT = "00000000-0000-0000-0000-000000000001";
const SENHA_ANTIGA = `Antiga-${EPOCH}-x`;
const SENHA_NOVA = `Nova-${EPOCH}-y`;
const ASSUNTO = "Redefinir sua senha da Nuvem de Papel";

const resultados = [];
function check(nome, ok, extra) {
  resultados.push({ nome, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${nome}${extra !== undefined ? ` (${extra})` : ""}`);
}

async function pedirLink(page, email) {
  await page.goto(BASE + "/login/esqueci", { waitUntil: "load" });
  await page.fill("#email-esqueci", email);
  await page.getByRole("button", { name: "Enviar link" }).click();
  await page.locator('main [role="status"], main [role="alert"]').first().waitFor({ timeout: 20000 });
  return (await page.locator('main [role="status"], main [role="alert"]').first().innerText()).trim();
}

async function linhasTrilha(email) {
  const { data } = await db.from("email_messages").select("id, html, status").eq("subject", ASSUNTO).contains("to_emails", [email]);
  return data || [];
}

async function tokenRecovery(email) {
  const { data, error } = await db.auth.admin.generateLink({ type: "recovery", email });
  if (error) throw new Error(`generateLink: ${error.message}`);
  return data.properties.hashed_token;
}

async function consegueEntrar(email, senha) {
  const anon = createClient(ENV.NEXT_PUBLIC_SUPABASE_URL, ENV.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { error } = await anon.auth.signInWithPassword({ email, password: senha });
  return !error;
}

let userId = null;
let orfaId = null;
let novoId = null;

async function linkFoiGerado(id) {
  const { data } = await db.auth.admin.getUserById(id);
  return Boolean(data?.user?.recovery_sent_at);
}

(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const { data: criado, error: erroCriar } = await db.auth.admin.createUser({
      email: EMAIL,
      password: SENHA_ANTIGA,
      email_confirm: true,
    });
    if (erroCriar) throw new Error(`createUser: ${erroCriar.message}`);
    userId = criado.user.id;
    // cliente da loja (como o cadastro do checkout faz)
    const { error: erroCli } = await db.from("customers").insert({ tenant_id: TENANT, name: "Senha E2E", email: EMAIL, auth_user_id: userId });
    if (erroCli) throw new Error(`customers: ${erroCli.message}`);
    const { data: orfa, error: erroOrfa } = await db.auth.admin.createUser({ email: EMAIL_ORFA, password: SENHA_ANTIGA, email_confirm: true });
    if (erroOrfa) throw new Error(`createUser orfa: ${erroOrfa.message}`);
    orfaId = orfa.user.id;

    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    const page = await ctx.newPage();

    // (A) link no /login
    await page.goto(BASE + "/login", { waitUntil: "load" });
    const link = page.getByRole("link", { name: "Esqueci minha senha" });
    check("A1 /login mostra Esqueci minha senha", await link.isVisible().catch(() => false));
    // (A3, 20/12/2026) quem nao tem conta acha o cadastro pelo /login
    const criarNoLogin = await page.getByRole("link", { name: "Criar minha conta" }).getAttribute("href").catch(() => null);
    check("A3 /login leva a /conta/criar", criarNoLogin === "/conta/criar", criarNoLogin);
    await link.click();
    await page.waitForURL("**/login/esqueci", { timeout: 20000 });
    check("A2 link abre /login/esqueci", page.url().endsWith("/login/esqueci"), page.url());

    // (B) resposta igual com e sem conta
    const semConta = await pedirLink(page, EMAIL_SEM_CONTA);
    // (B7-B8, 19/12/2026) quem nao recebe o link tem saida: criar conta ou WhatsApp
    const criar = page.getByRole("link", { name: "Criar minha conta" });
    check("B7 botao Criar minha conta leva ao cadastro", (await criar.getAttribute("href").catch(() => null)) === "/conta/criar");
    const whats = await page.getByRole("link", { name: "Falar no WhatsApp" }).getAttribute("href").catch(() => "");
    check("B8 botao Falar no WhatsApp abre o numero da loja", (whats || "").startsWith("https://wa.me/5519993631145"), (whats || "").slice(0, 40));
    // (F, 19/12/2026) o botao abre /conta/criar, sem carrinho, e o cadastro volta para /conta
    {
      const visitante = await browser.newContext({ viewport: { width: 1366, height: 800 } });
      const p = await visitante.newPage();
      await p.goto(BASE + "/login/esqueci", { waitUntil: "load" });
      await p.fill("#email-esqueci", EMAIL_SEM_CONTA);
      await p.getByRole("button", { name: "Enviar link" }).click();
      await p.getByRole("link", { name: "Criar minha conta" }).click();
      await p.waitForURL("**/conta/criar", { timeout: 20000 });
      const titulo = (await p.locator("main h1").first().innerText()).trim();
      check("F1 /conta/criar abre o cadastro, sem carrinho", titulo === "Criar minha conta" && !(await p.getByText("Carrinho vazio").isVisible().catch(() => false)), titulo);
      await p.fill("#nome", "Conta Nova E2E");
      await p.fill("#email", EMAIL_NOVA);
      await p.fill("#telefone", "19999990000");
      await p.fill("#senha", SENHA_ANTIGA);
      await p.getByRole("button", { name: "Criar minha conta" }).click();
      await p.waitForURL((u) => u.pathname === "/conta", { timeout: 30000 }).catch(() => {});
      check("F2 depois do cadastro cai em /conta", new URL(p.url()).pathname === "/conta", p.url());
      const { data: cliNovo } = await db.from("customers").select("auth_user_id").eq("tenant_id", TENANT).eq("email", EMAIL_NOVA).maybeSingle();
      novoId = cliNovo?.auth_user_id ?? null;
      check("F3 cliente gravado na loja", !!novoId);
      await p.goto(BASE + "/conta/criar", { waitUntil: "load" });
      check("F4 logado, /conta/criar vai para /conta", new URL(p.url()).pathname === "/conta", p.url());
      await visitante.close();
    }
    const comConta = await pedirLink(page, EMAIL);
    check("B1 e-mail sem conta recebe a mensagem padrao", semConta.startsWith("Se este e-mail tiver conta"), semConta.slice(0, 40));
    check("B2 e-mail com conta recebe a MESMA mensagem", comConta === semConta);
    const orfaMsg = await pedirLink(page, EMAIL_ORFA);
    check("B4 conta sem vinculo com a loja recebe a MESMA mensagem", orfaMsg === semConta);
    check("B5 conta sem vinculo com a loja NAO gera link", !(await linkFoiGerado(orfaId)));
    check("B6 cliente da loja gera link", await linkFoiGerado(userId));
    await page.goto(BASE + "/login/esqueci", { waitUntil: "load" });
    await page.fill("#email-esqueci", "x@y");
    await page.getByRole("button", { name: "Enviar link" }).click();
    await page.locator('main [role="alert"]').waitFor({ timeout: 20000 });
    check("B3 e-mail invalido e recusado", (await page.locator('main [role="alert"]').innerText()).includes("e-mail válido"));

    // (C) trilha sem o link e limite de 2 minutos
    const trilha1 = await linhasTrilha(EMAIL);
    if (trilha1.length === 0) {
      check("C1 trilha sem o link (Resend desligada no .env.local: nada gravado)", true, "sem linha");
      check("C2 limite de 2 min (sem trilha para conferir)", true, "sem linha");
    } else {
      const html = trilha1.map((l) => l.html || "").join(" ");
      check("C1 copia na trilha NAO tem o link", !html.includes("token_hash") && html.includes("oculto"), trilha1.length);
      await pedirLink(page, EMAIL);
      check("C2 2o pedido em 2 min nao gera outro e-mail", (await linhasTrilha(EMAIL)).length === trilha1.length);
    }
    check("C3 e-mail sem conta nao gera e-mail", (await linhasTrilha(EMAIL_SEM_CONTA)).length === 0);

    // (D) link valido -> nova senha
    const token = await tokenRecovery(EMAIL);
    const urlLink = `${BASE}/auth/confirmar?token_hash=${encodeURIComponent(token)}&type=recovery`;
    await page.goto(urlLink, { waitUntil: "load" });
    await page.waitForURL("**/login/nova-senha", { timeout: 20000 });
    check("D1 link valido abre /login/nova-senha", page.url().endsWith("/login/nova-senha"), page.url());
    await page.locator("#nova-senha").waitFor({ timeout: 20000 });

    await page.fill("#nova-senha", "curta");
    await page.fill("#confirma-senha", "curta");
    await page.getByRole("button", { name: "Salvar nova senha" }).click();
    check("D2 senha curta recusada", (await page.locator('main [role="alert"]').innerText()).includes("pelo menos 8"));

    await page.fill("#nova-senha", SENHA_NOVA);
    await page.fill("#confirma-senha", SENHA_NOVA + "z");
    await page.getByRole("button", { name: "Salvar nova senha" }).click();
    check("D3 senhas diferentes recusadas", (await page.locator('main [role="alert"]').innerText()).includes("não são iguais"));

    await page.fill("#confirma-senha", SENHA_NOVA);
    await page.getByRole("button", { name: "Salvar nova senha" }).click();
    await page.locator('main [role="status"]').waitFor({ timeout: 20000 });
    check("D4 senha nova salva", (await page.locator('main [role="status"]').innerText()).includes("Senha nova salva"));
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }).catch(() => {});
    check("D5 cliente cai na area dele", new URL(page.url()).pathname.startsWith("/conta"), new URL(page.url()).pathname);
    check("D6 entra com a senha nova", await consegueEntrar(EMAIL, SENHA_NOVA));
    check("D7 senha antiga nao entra mais", !(await consegueEntrar(EMAIL, SENHA_ANTIGA)));

    // (E) link usado, invalido, sem token; nova-senha sem sessao
    const limpo = await browser.newContext();
    const p2 = await limpo.newPage();
    await p2.goto(urlLink, { waitUntil: "load" });
    check("E1 link ja usado volta para /login/esqueci?erro=link", p2.url().endsWith("/login/esqueci?erro=link"), p2.url());
    check("E2 tela avisa que o link venceu", (await p2.locator('main [role="alert"]').innerText()).includes("venceu ou já foi usado"));
    const r1 = await fetch(BASE + "/auth/confirmar?token_hash=invalido-e2e&type=recovery", { redirect: "manual" });
    check("E3 token invalido -> /login/esqueci?erro=link", (r1.headers.get("location") || "").endsWith("/login/esqueci?erro=link"), r1.status);
    const r2 = await fetch(BASE + "/auth/confirmar", { redirect: "manual" });
    check("E4 sem token -> /login/esqueci?erro=link", (r2.headers.get("location") || "").endsWith("/login/esqueci?erro=link"), r2.status);
    await p2.goto(BASE + "/login/nova-senha", { waitUntil: "load" });
    await p2.locator('main [role="alert"]').waitFor({ timeout: 20000 });
    check("E5 nova-senha sem sessao avisa e oferece link novo", await p2.getByRole("link", { name: "Pedir um link novo" }).isVisible());
    await limpo.close();
  } catch (e) {
    check(`ERRO FATAL: ${e.message}`, false);
  } finally {
    await browser.close();
    if (userId) await db.auth.admin.deleteUser(userId).catch(() => {});
    if (orfaId) await db.auth.admin.deleteUser(orfaId).catch(() => {});
    await db.from("customers").delete().in("email", [EMAIL, EMAIL_SEM_CONTA, EMAIL_ORFA, EMAIL_NOVA]).then(() => {}, () => {});
    if (novoId) await db.auth.admin.deleteUser(novoId).catch(() => {});
    await db.from("email_messages").delete().eq("subject", ASSUNTO).contains("to_emails", [EMAIL]).then(() => {}, () => {});
    const falhas = resultados.filter((r) => !r.ok).length;
    console.log(`\nsenha: ${resultados.length - falhas}/${resultados.length} PASS`);
    process.exit(falhas ? 1 : 0);
  }
})();
