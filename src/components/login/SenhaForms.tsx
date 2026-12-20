"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { pedirLinkRedefinicao } from "@/app/login/esqueci/actions";
import { linkWhatsChat } from "@/lib/whats-chat";

// Esqueci minha senha (17/12/2026): pedir o link (/login/esqueci) e criar a
// nova senha (/login/nova-senha). Mesmo cartao de vidro do /login.

const MIN_SENHA = 8;

const estiloRotulo: CSSProperties = {
  display: "block",
  fontSize: 13,
  fontWeight: 700,
  color: "#000",
  marginBottom: 6,
};

const estiloCampo: CSSProperties = {
  width: "100%",
  padding: "12px 14px",
  border: "1.5px solid #FC99D3",
  background: "rgba(255,255,255,0.75)",
  borderRadius: 10,
  fontSize: 15,
  fontFamily: "'Open Sans', sans-serif",
  marginBottom: 18,
  outline: "none",
};

const estiloErro: CSSProperties = {
  background: "#FDECEC",
  color: "#C62828",
  fontSize: 13,
  fontWeight: 600,
  padding: "10px 14px",
  borderRadius: 8,
  margin: "0 0 16px",
};

const estiloOk: CSSProperties = {
  background: "#E8F5E9",
  color: "#1B5E20",
  fontSize: 14,
  fontWeight: 600,
  padding: "12px 14px",
  borderRadius: 8,
  margin: "0 0 16px",
  lineHeight: 1.45,
};

const estiloLink: CSSProperties = { color: "#000", fontWeight: 700, textDecoration: "underline" };

function botaoEstilo(carregando: boolean): CSSProperties {
  return {
    width: "100%",
    color: "#000",
    padding: "14px",
    borderRadius: 999,
    fontWeight: 700,
    fontSize: 15,
    cursor: carregando ? "wait" : "pointer",
    opacity: carregando ? 0.7 : 1,
  };
}

function Cartao({ subtitulo, children }: { subtitulo: string; children: ReactNode }) {
  return (
    <main
      style={{
        minHeight: "calc(100vh - 64px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "transparent",
        padding: "40px 24px",
      }}
    >
      <div className="login-vidro">
        <a href="/" aria-label="Nuvem de Papel - início" className="login-vidro-topo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo/nuvem-de-papel.png" alt="Nuvem de Papel" style={{ height: 64, width: "auto" }} />
          <div style={{ color: "#000", fontSize: 13, fontWeight: 600 }}>{subtitulo}</div>
        </a>
        <div style={{ padding: "24px 32px 32px" }}>{children}</div>
      </div>
    </main>
  );
}

export function EsqueciSenhaForm() {
  const [email, setEmail] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviado, setEnviado] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("erro") === "link") {
      setErro("Este link venceu ou já foi usado. Peça um link novo abaixo.");
    }
  }, []);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      const r = await pedirLinkRedefinicao(email);
      if (r.ok) setEnviado(r.mensagem);
      else setErro(r.mensagem);
    } catch {
      setErro("Não foi possível enviar agora. Tente de novo em instantes.");
    }
    setCarregando(false);
  }

  return (
    <Cartao subtitulo="Esqueci minha senha">
      {enviado ? (
        <>
          <p role="status" style={estiloOk}>
            {enviado}
          </p>
          <p
            style={{
              fontSize: 14,
              color: "#000",
              margin: "0 0 12px",
              lineHeight: 1.45,
              fontWeight: 700,
              textTransform: "uppercase",
              textAlign: "center",
            }}
          >
            Não chegou? Talvez este e-mail ainda não tenha conta na loja.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 18 }}>
            <a
              href="/conta/criar"
              className="login-vidro-botao"
              style={{ ...botaoEstilo(false), display: "block", textAlign: "center", textDecoration: "none" }}
            >
              Criar minha conta
            </a>
            <a
              href={linkWhatsChat("recuperar o acesso à minha conta")}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                ...botaoEstilo(false),
                display: "block",
                textAlign: "center",
                textDecoration: "none",
                border: "1.5px solid #000",
                background: "transparent",
              }}
            >
              Falar no WhatsApp
            </a>
          </div>
          <p style={{ fontSize: 13, color: "#000", textAlign: "center", margin: 0 }}>
            <a href="/login" style={estiloLink}>
              Voltar para Entrar
            </a>
          </p>
        </>
      ) : (
        <form onSubmit={enviar}>
          <p style={{ fontSize: 14, color: "#000", margin: "0 0 16px", lineHeight: 1.45 }}>
            Digite o e-mail da sua conta. Vamos enviar um link para você criar uma nova senha.
          </p>
          <label htmlFor="email-esqueci" style={estiloRotulo}>
            E-mail
          </label>
          <input
            id="email-esqueci"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={estiloCampo}
          />
          {erro && (
            <p role="alert" style={estiloErro}>
              {erro}
            </p>
          )}
          <button type="submit" disabled={carregando} className="login-vidro-botao" style={botaoEstilo(carregando)}>
            {carregando ? "Enviando…" : "Enviar link"}
          </button>
          <p style={{ fontSize: 13, color: "#000", textAlign: "center", margin: "18px 0 0" }}>
            Lembrou a senha?{" "}
            <a href="/login" style={estiloLink}>
              Voltar para Entrar
            </a>
          </p>
        </form>
      )}
    </Cartao>
  );
}

export function NovaSenhaForm() {
  const [sessao, setSessao] = useState<"verificando" | "ok" | "sem">("verificando");
  const [senha, setSenha] = useState("");
  const [confirma, setConfirma] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data: { user } }) => setSessao(user ? "ok" : "sem"))
      .catch(() => setSessao("sem"));
  }, []);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (senha.length < MIN_SENHA) {
      setErro(`A senha precisa ter pelo menos ${MIN_SENHA} caracteres.`);
      return;
    }
    if (senha !== confirma) {
      setErro("As duas senhas não são iguais.");
      return;
    }
    setCarregando(true);
    const { error } = await createClient().auth.updateUser({ password: senha });
    if (error) {
      const codigo = (error as { code?: string }).code ?? "";
      if (codigo === "same_password") setErro("A nova senha precisa ser diferente da senha antiga.");
      else if (codigo === "weak_password") setErro("Senha fraca. Use letras e números, com pelo menos 8 caracteres.");
      else if (error.status === 401 || error.status === 403) setSessao("sem");
      else setErro("Não foi possível salvar a senha. Tente de novo.");
      setCarregando(false);
      return;
    }
    setPronto(true);
    // o /login leva quem ja esta logado para a area certa (cliente ou equipe)
    setTimeout(() => window.location.replace("/login"), 1500);
  }

  if (sessao === "verificando") {
    return (
      <Cartao subtitulo="Nova senha">
        <p style={{ fontSize: 14, color: "#000", textAlign: "center", margin: 0 }}>Carregando…</p>
      </Cartao>
    );
  }

  if (sessao === "sem") {
    return (
      <Cartao subtitulo="Nova senha">
        <p role="alert" style={estiloErro}>
          Este link venceu ou já foi usado.
        </p>
        <p style={{ fontSize: 13, color: "#000", textAlign: "center", margin: 0 }}>
          <a href="/login/esqueci" style={estiloLink}>
            Pedir um link novo
          </a>
        </p>
      </Cartao>
    );
  }

  return (
    <Cartao subtitulo="Nova senha">
      {pronto ? (
        <p role="status" style={estiloOk}>
          Senha nova salva. Entrando na sua conta…
        </p>
      ) : (
        <form onSubmit={salvar}>
          <label htmlFor="nova-senha" style={estiloRotulo}>
            Nova senha
          </label>
          <input
            id="nova-senha"
            type={mostrar ? "text" : "password"}
            required
            autoComplete="new-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            style={estiloCampo}
          />
          <label htmlFor="confirma-senha" style={estiloRotulo}>
            Repita a nova senha
          </label>
          <input
            id="confirma-senha"
            type={mostrar ? "text" : "password"}
            required
            autoComplete="new-password"
            value={confirma}
            onChange={(e) => setConfirma(e.target.value)}
            style={estiloCampo}
          />
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#000", margin: "-6px 0 16px" }}>
            <input type="checkbox" checked={mostrar} onChange={(e) => setMostrar(e.target.checked)} />
            Mostrar as senhas
          </label>
          <p style={{ fontSize: 12, color: "#000", margin: "0 0 16px" }}>Mínimo de {MIN_SENHA} caracteres.</p>
          {erro && (
            <p role="alert" style={estiloErro}>
              {erro}
            </p>
          )}
          <button type="submit" disabled={carregando} className="login-vidro-botao" style={botaoEstilo(carregando)}>
            {carregando ? "Salvando…" : "Salvar nova senha"}
          </button>
        </form>
      )}
    </Cartao>
  );
}
