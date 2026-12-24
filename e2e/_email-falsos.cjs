/* Servidores falsos para o E2E do cliente de e-mail (19/12/2026).
 * Nada sai da máquina: Resend, Microsoft (login + Graph), IMAP e SMTP do
 * Gmail ficam em 127.0.0.1. Os anexos que o portal manda por link
 * (URL assinada do Storage do TESTE) são baixados aqui para conferir bytes.
 * Também sobe o próprio `next start` com as variáveis apontando para cá. */
const http = require("http");
const crypto = require("crypto");
const path = require("path");
const { spawn } = require("child_process");

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

function corpoDe(req) {
  return new Promise((resolve) => {
    const partes = [];
    req.on("data", (c) => partes.push(c));
    req.on("end", () => resolve(Buffer.concat(partes)));
  });
}

function json(res, status, obj) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(obj));
}

function ouvir(srv, porta) {
  return new Promise((resolve, reject) => {
    srv.once("error", reject);
    srv.listen(porta, "127.0.0.1", () => resolve(srv));
  });
}

// ------------------------------------------------------------------ Resend
// POST /emails: guarda o pedido, baixa cada anexo (path) e devolve um id.
// GET /emails/receiving/:id e /attachments: e-mails "recebidos" que o teste
// registrou com resend.receber(id, email, anexos).
async function abrirResend(porta) {
  const estado = { envios: [], falhar: false, recebidos: new Map(), base: `http://127.0.0.1:${porta}` };
  const srv = http.createServer(async (req, res) => {
    const corpo = await corpoDe(req);
    const url = new URL(req.url, estado.base);
    try {
      if (req.method === "POST" && url.pathname === "/emails") {
        const j = JSON.parse(corpo.toString("utf8"));
        const anexos = [];
        for (const a of j.attachments || []) {
          // 24/12/2026: anexo dentro da mensagem (content em base64), como manda o enviarEmail do site
          if (a.content && !a.path) {
            const dados = Buffer.from(a.content, "base64");
            anexos.push({ nome: a.filename, status: 200, tamanho: dados.length, sha: sha(dados) });
            continue;
          }
          const r = await fetch(a.path);
          const dados = Buffer.from(await r.arrayBuffer());
          anexos.push({ nome: a.filename, status: r.status, tamanho: dados.length, sha: sha(dados) });
        }
        estado.envios.push({ json: j, anexos, auth: !!req.headers.authorization });
        if (estado.falhar) return json(res, 500, { name: "falha_simulada", message: "Resend fora do ar (simulado)" });
        return json(res, 200, { id: `falso_${Date.now()}_${estado.envios.length}` });
      }
      let m = url.pathname.match(/^\/emails\/receiving\/([^/]+)$/);
      if (req.method === "GET" && m) {
        const r = estado.recebidos.get(m[1]);
        if (!r) return json(res, 404, { message: "not found" });
        return json(res, 200, { id: m[1], ...r.email, attachments: r.anexos.map((a, i) => ({ id: `a${i}`, filename: a.nome })) });
      }
      m = url.pathname.match(/^\/emails\/receiving\/([^/]+)\/attachments$/);
      if (req.method === "GET" && m) {
        const r = estado.recebidos.get(m[1]);
        if (!r) return json(res, 404, { message: "not found" });
        return json(res, 200, {
          data: r.anexos.map((a, i) => ({
            id: `a${i}`,
            filename: a.nome,
            content_type: a.tipo,
            size: a.dados.length,
            download_url: `${estado.base}/baixar/${m[1]}/${i}`,
          })),
        });
      }
      m = url.pathname.match(/^\/baixar\/([^/]+)\/(\d+)$/);
      if (req.method === "GET" && m) {
        const a = estado.recebidos.get(m[1])?.anexos[Number(m[2])];
        if (!a) return json(res, 404, {});
        res.writeHead(200, { "content-type": a.tipo });
        return res.end(a.dados);
      }
      json(res, 404, { message: "rota falsa desconhecida" });
    } catch (e) {
      json(res, 500, { message: String(e && e.message) });
    }
  });
  await ouvir(srv, porta);
  return {
    estado,
    receber(id, email, anexos = []) {
      estado.recebidos.set(id, { email, anexos });
    },
    fechar: () => new Promise((r) => srv.close(r)),
  };
}

// --------------------------------------------------------------- Microsoft
// /login/authorize devolve na hora para o redirect_uri com code; /login/token
// troca por tokens; /graph imita a Graph (me, delta, anexos, envio).
async function abrirMicrosoft(porta) {
  const base = `http://127.0.0.1:${porta}`;
  const estado = {
    base,
    identidade: { mail: "camila.e2e@hotmail.com", displayName: "Camila E2E" },
    tokens: new Map(), // access -> identidade
    caixa: new Map(), // mail -> [mensagens Graph]
    envios: [], // { quem, modo, mensagem, anexos:[{nome,tamanho,sha}] }
    rascunhos: new Map(),
    sessoes: new Map(),
  };
  const quem = (req) => estado.tokens.get((req.headers.authorization || "").replace(/^Bearer /, ""));
  const srv = http.createServer(async (req, res) => {
    const corpo = await corpoDe(req);
    const url = new URL(req.url, base);
    const p = url.pathname;
    try {
      if (p === "/login/authorize") {
        const volta = new URL(url.searchParams.get("redirect_uri"));
        volta.searchParams.set("code", `cod_${crypto.randomBytes(6).toString("hex")}`);
        volta.searchParams.set("state", url.searchParams.get("state") || "");
        estado.ultimoAuthorize = Object.fromEntries(url.searchParams);
        res.writeHead(302, { location: volta.toString() });
        return res.end();
      }
      if (p === "/login/token" && req.method === "POST") {
        const f = new URLSearchParams(corpo.toString("utf8"));
        if (!f.get("client_id") || !f.get("client_secret")) return json(res, 400, { error_description: "sem cliente" });
        const access = `acc_${crypto.randomBytes(8).toString("hex")}`;
        estado.tokens.set(access, { ...estado.identidade });
        return json(res, 200, { access_token: access, refresh_token: `ref_${access}`, expires_in: 3600 });
      }
      const sub = p.match(/^\/subir\/([^/]+)$/);
      if (sub) {
        // upload em partes: a URL já leva a autorização (não deve vir token)
        const s = estado.sessoes.get(sub[1]);
        if (!s) return json(res, 404, {});
        s.comToken.push(!!req.headers.authorization);
        s.partes.push({ faixa: req.headers["content-range"], dados: corpo });
        const total = s.partes.reduce((n, x) => n + x.dados.length, 0);
        if (total >= s.tamanho) {
          const tudo = Buffer.concat(s.partes.map((x) => x.dados));
          estado.rascunhos.get(s.rascunho).anexos.push({
            nome: s.nome, tamanho: tudo.length, sha: sha(tudo), partes: s.partes.length, comToken: s.comToken.some(Boolean),
          });
          return json(res, 201, {});
        }
        return json(res, 200, { nextExpectedRanges: [`${total}-`] });
      }
      if (!p.startsWith("/graph/")) return json(res, 404, {});
      const eu = quem(req);
      if (!eu) return json(res, 401, { error: { code: "InvalidAuthenticationToken" } });
      const g = p.slice("/graph".length);
      if (g === "/me") return json(res, 200, { mail: eu.mail, userPrincipalName: eu.mail, displayName: eu.displayName });
      if (g === "/me/mailFolders/inbox/messages/delta") {
        const lista = estado.caixa.get(eu.mail) || [];
        estado.caixa.set(eu.mail, []); // entregues: o próximo delta vem vazio
        return json(res, 200, {
          value: lista.map(({ anexos, ...m }) => m),
          "@odata.deltaLink": `${base}/graph/me/mailFolders/inbox/messages/delta?token=${Date.now()}`,
        });
      }
      let m = g.match(/^\/me\/messages\/([^/]+)\/attachments$/);
      if (m && req.method === "GET") {
        const id = decodeURIComponent(m[1]);
        const achada = (estado.entregues || []).find((x) => x.id === id);
        return json(res, 200, {
          value: (achada?.anexos || []).map((a) => ({
            "@odata.type": "#microsoft.graph.fileAttachment",
            name: a.nome,
            contentType: a.tipo,
            size: a.dados.length,
            contentBytes: a.dados.toString("base64"),
          })),
        });
      }
      if (g === "/me/sendMail" && req.method === "POST") {
        const j = JSON.parse(corpo.toString("utf8"));
        const anexos = (j.message.attachments || []).map((a) => {
          const d = Buffer.from(a.contentBytes, "base64");
          return { nome: a.name, tamanho: d.length, sha: sha(d) };
        });
        estado.envios.push({ quem: eu.mail, modo: "direto", mensagem: j.message, anexos });
        res.writeHead(202);
        return res.end();
      }
      if (g === "/me/messages" && req.method === "POST") {
        const id = `rasc_${crypto.randomBytes(5).toString("hex")}`;
        estado.rascunhos.set(id, { quem: eu.mail, mensagem: JSON.parse(corpo.toString("utf8")), anexos: [] });
        return json(res, 201, { id });
      }
      m = g.match(/^\/me\/messages\/([^/]+)\/attachments$/);
      if (m && req.method === "POST") {
        const r = estado.rascunhos.get(decodeURIComponent(m[1]));
        const a = JSON.parse(corpo.toString("utf8"));
        const d = Buffer.from(a.contentBytes, "base64");
        r.anexos.push({ nome: a.name, tamanho: d.length, sha: sha(d) });
        return json(res, 201, { id: "anexo" });
      }
      m = g.match(/^\/me\/messages\/([^/]+)\/attachments\/createUploadSession$/);
      if (m && req.method === "POST") {
        const j = JSON.parse(corpo.toString("utf8"));
        const sid = crypto.randomBytes(5).toString("hex");
        estado.sessoes.set(sid, { rascunho: decodeURIComponent(m[1]), nome: j.AttachmentItem.name, tamanho: j.AttachmentItem.size, partes: [], comToken: [] });
        return json(res, 201, { uploadUrl: `${base}/subir/${sid}` });
      }
      m = g.match(/^\/me\/messages\/([^/]+)\/send$/);
      if (m && req.method === "POST") {
        const r = estado.rascunhos.get(decodeURIComponent(m[1]));
        estado.envios.push({ quem: r.quem, modo: "em-partes", mensagem: r.mensagem, anexos: r.anexos });
        res.writeHead(202);
        return res.end();
      }
      json(res, 404, { error: { code: "rota falsa", message: g } });
    } catch (e) {
      json(res, 500, { error: { message: String(e && e.message) } });
    }
  });
  await ouvir(srv, porta);
  return {
    estado,
    // coloca uma mensagem na caixa de entrada falsa de `mail`
    chegar(mail, msg) {
      const lista = estado.caixa.get(mail) || [];
      lista.push(msg);
      estado.caixa.set(mail, lista);
      estado.entregues = [...(estado.entregues || []), msg];
    },
    fechar: () => new Promise((r) => srv.close(r)),
  };
}

// --------------------------------------------------------------- Gmail IMAP
async function abrirImap(porta, usuarios, mensagens) {
  const hoodiecrow = require("hoodiecrow-imap");
  const users = {};
  for (const [u, senha] of Object.entries(usuarios)) users[u] = { password: senha };
  const srv = hoodiecrow({
    users,
    storage: {
      INBOX: { messages: mensagens.map((raw) => ({ raw, internaldate: new Date() })) },
      "": { separator: "/" },
    },
  });
  await new Promise((resolve) => srv.listen(porta, "127.0.0.1", resolve));
  return {
    srv,
    acrescentar(raw) {
      srv.appendMessage(srv.getMailbox("INBOX"), [], new Date(), raw);
    },
    fechar: () => new Promise((r) => srv.close(r)),
  };
}

// --------------------------------------------------------------- Gmail SMTP
async function abrirSmtp(porta, usuarios) {
  const { SMTPServer } = require("smtp-server");
  const { simpleParser } = require("mailparser");
  const recebidos = [];
  const srv = new SMTPServer({
    secure: false,
    disabledCommands: ["STARTTLS"],
    authMethods: ["PLAIN", "LOGIN"],
    allowInsecureAuth: true,
    onAuth(auth, _s, cb) {
      if (usuarios[auth.username] && usuarios[auth.username] === auth.password) return cb(null, { user: auth.username });
      cb(new Error("Invalid login: 535 senha errada"));
    },
    onData(stream, sessao, cb) {
      const partes = [];
      stream.on("data", (c) => partes.push(c));
      stream.on("end", async () => {
        const raw = Buffer.concat(partes);
        const m = await simpleParser(raw);
        recebidos.push({
          usuario: sessao.user,
          envelope: sessao.envelope.rcptTo.map((r) => r.address),
          assunto: m.subject,
          de: m.from?.value?.[0]?.address,
          para: (m.to?.value || []).map((v) => v.address),
          cc: (m.cc?.value || []).map((v) => v.address),
          anexos: (m.attachments || []).map((a) => ({ nome: a.filename, tamanho: a.content.length, sha: sha(a.content) })),
        });
        cb();
      });
    },
  });
  await new Promise((resolve) => srv.listen(porta, "127.0.0.1", resolve));
  return { recebidos, fechar: () => new Promise((r) => srv.close(r)) };
}

// ------------------------------------------------------------ next start
async function subirNext(raiz, porta, envExtra) {
  const bin = path.join(raiz, "node_modules", "next", "dist", "bin", "next");
  const filho = spawn(process.execPath, [bin, "start", "-p", String(porta), "-H", "127.0.0.1"], {
    cwd: raiz,
    env: { ...process.env, ...envExtra },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const log = [];
  filho.stdout.on("data", (d) => log.push(d.toString()));
  filho.stderr.on("data", (d) => log.push(d.toString()));
  const base = `http://127.0.0.1:${porta}`;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (filho.exitCode !== null) throw new Error(`next start saiu: ${log.join("").slice(-800)}`);
    try {
      const r = await fetch(base + "/login", { redirect: "manual" });
      if (r.status < 500) return { base, log, parar: () => filho.kill() };
    } catch {}
  }
  filho.kill();
  throw new Error("next start não respondeu em 60 s");
}

module.exports = { abrirResend, abrirMicrosoft, abrirImap, abrirSmtp, subirNext, sha };
