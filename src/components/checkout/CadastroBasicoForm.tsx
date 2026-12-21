"use client";

import { useState, useTransition } from "react";
import { cadastrarBasicoParaCompra, entrarParaCompra, type OrigemCadastro } from "@/app/checkout/cadastro-actions";
import { useCart } from "@/components/carrinho/CartProvider";
import { SelosConfianca } from "@/components/loja/SelosConfianca";

function brl(v: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}

/**
 * Form de cadastro básico para compra (visitante vira cliente).
 * Aparece no /checkout quando não há sessão ativa. O modo "entrar" existe
 * porque o /login é da equipe e recusa cliente sem profile.
 * origem "conta" (19/12/2026): /conta/criar, sem compra - sem a coluna do
 * carrinho e volta para /conta.
 */
export function CadastroBasicoForm({ origem = "compra" }: { origem?: OrigemCadastro } = {}) {
  const semCompra = origem === "conta";
  const { itens, totalValor } = useCart();
  const [modo, setModo] = useState<"criar" | "entrar">("criar");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [telefone, setTelefone] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);

    startTransition(async () => {
      const resultado =
        modo === "entrar"
          ? await entrarParaCompra({ email, senha, origem })
          : await cadastrarBasicoParaCompra({ nome, email, telefone, senha, origem });
      if (!resultado.ok) {
        if (resultado.jaCadastrado) {
          setModo("entrar");
          setSenha("");
        }
        setErro(resultado.erro);
        return;
      }
      window.location.href = resultado.destino;
    });
  };

  // semCompra (/conta/criar): cartao de vidro igual ao /login, sobre o fundo
  // rotativo. No checkout fica o cartao branco de sempre.
  const inputStyle: React.CSSProperties = semCompra
    ? {
        width: "100%",
        padding: "12px 14px",
        borderRadius: 10,
        border: "1.5px solid #FC99D3",
        background: "rgba(255,255,255,0.75)",
        fontSize: 15,
        fontFamily: "inherit",
        outline: "none",
      }
    : {
        width: "100%",
        padding: "14px 18px",
        borderRadius: 12,
        border: "1px solid var(--ink-faint)",
        fontSize: 15,
        fontFamily: "inherit",
      };

  const labelStyle: React.CSSProperties = semCompra
    ? { display: "block", fontSize: 13, fontWeight: 700, color: "#000", marginBottom: 6 }
    : {
        display: "block",
        fontSize: 13,
        fontWeight: 700,
        textTransform: "uppercase",
        color: "var(--ink-soft)",
        marginBottom: 8,
      };

  const formGroupStyle: React.CSSProperties = {
    marginBottom: semCompra ? 16 : 20,
  };

  const entrando = modo === "entrar";
  const submitDisabled = isPending || !email || !senha || (!entrando && (!nome || !telefone));

  const trocarModo = () => {
    setErro(null);
    setModo(entrando ? "criar" : "entrar");
  };

  const descricao = entrando
    ? "Entre com o e-mail e a senha do seu cadastro para continuar."
    : semCompra
      ? "Crie sua conta para comprar, acompanhar seus pedidos e participar do Clube."
      : "Crie uma conta rápida para continuar. Você poderá acompanhar seu pedido e comprar mais vezes.";

  const formulario = (
    <form onSubmit={handleSubmit}>
      {!entrando && (
      <div style={formGroupStyle}>
        <label htmlFor="nome" style={labelStyle}>
          Nome completo
        </label>
        <input
          type="text"
          id="nome"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder="Seu nome"
          disabled={isPending}
          style={inputStyle}
          autoComplete="name"
          required
        />
      </div>
      )}

      <div style={formGroupStyle}>
        <label htmlFor="email" style={labelStyle}>
          E-mail
        </label>
        <input
          type="email"
          id="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="seu@email.com"
          disabled={isPending}
          style={inputStyle}
          autoComplete="email"
          required
        />
      </div>

      {!entrando && (
      <div style={formGroupStyle}>
        <label htmlFor="telefone" style={labelStyle}>
          Telefone
        </label>
        <input
          type="tel"
          id="telefone"
          value={telefone}
          onChange={(e) => setTelefone(e.target.value)}
          placeholder="(00) 00000-0000"
          disabled={isPending}
          style={inputStyle}
          autoComplete="tel"
          required
        />
      </div>
      )}

      <div style={formGroupStyle}>
        <label htmlFor="senha" style={labelStyle}>
          Senha
        </label>
        <input
          type="password"
          id="senha"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          placeholder={entrando ? "Sua senha" : "Mínimo 6 caracteres"}
          disabled={isPending}
          style={inputStyle}
          autoComplete={entrando ? "current-password" : "new-password"}
          minLength={entrando ? undefined : 6}
          required
        />
        {!entrando && (
          <div style={{ fontSize: 12, color: semCompra ? "#1f1f1f" : "var(--ink-soft)", marginTop: 6 }}>
            Você usará esta senha para acessar sua conta depois.
          </div>
        )}
      </div>

      {erro && (
        <div
          style={{
            background: "#FEE",
            color: "#C00",
            padding: "12px 16px",
            borderRadius: 10,
            fontSize: 14,
            marginBottom: 20,
          }}
        >
          {erro}
        </div>
      )}

      <button
        type="submit"
        disabled={submitDisabled}
        className={semCompra ? "login-vidro-botao" : undefined}
        style={
          semCompra
            ? {
                width: "100%",
                padding: "14px",
                color: "#000",
                borderRadius: 999,
                fontSize: 15,
                fontWeight: 700,
                cursor: submitDisabled ? "not-allowed" : "pointer",
                opacity: submitDisabled ? 0.6 : 1,
              }
            : {
                width: "100%",
                padding: "16px",
                background: submitDisabled ? "var(--ink-faint)" : "var(--pink-600)",
                color: submitDisabled ? "var(--ink-soft)" : "#FFF",
                border: "none",
                borderRadius: 999,
                fontSize: 16,
                fontWeight: 700,
                cursor: submitDisabled ? "not-allowed" : "pointer",
                transition: "background 0.2s",
              }
        }
      >
        {isPending
          ? entrando
            ? "Entrando..."
            : "Criando conta..."
          : entrando
            ? semCompra
              ? "Entrar"
              : "Entrar e continuar"
            : semCompra
              ? "Criar minha conta"
              : "Criar conta e continuar"}
      </button>

      <div
        style={{
          marginTop: 20,
          padding: "16px",
          background: semCompra ? "rgba(255,255,255,0.55)" : "var(--blue-50)",
          borderRadius: 10,
          fontSize: 13,
          color: semCompra ? "#000" : "var(--ink)",
          textAlign: semCompra ? "center" : undefined,
        }}
      >
        <strong>{entrando ? "Ainda não tem cadastro?" : "Já tem cadastro?"}</strong>{" "}
        <button
          type="button"
          onClick={trocarModo}
          disabled={isPending}
          style={{
            background: "none",
            border: "none",
            padding: 0,
            font: "inherit",
            color: semCompra ? "#000" : "var(--blue-600)",
            textDecoration: "underline",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {entrando ? "Criar conta" : "Entrar aqui"}
        </button>
      </div>
    </form>
  );

  if (semCompra) {
    return (
      <main
        style={{
          minHeight: "calc(100vh - 110px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "40px 24px",
        }}
      >
        <div className="login-vidro" style={{ maxWidth: 460 }}>
          <a href="/" aria-label="Nuvem de Papel - início" className="login-vidro-topo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo/nuvem-de-papel.png" alt="Nuvem de Papel" style={{ height: 64, width: "auto" }} />
          </a>
          <div style={{ padding: "8px 32px 32px" }}>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: "#000", textAlign: "center", margin: "0 0 6px" }}>
              {entrando ? "Entrar na minha conta" : "Criar minha conta"}
            </h1>
            <p style={{ color: "#1f1f1f", fontSize: 14, textAlign: "center", lineHeight: 1.45, margin: "0 0 22px" }}>
              {descricao}
            </p>
            {formulario}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: semCompra ? 640 : 1080, margin: "0 auto", padding: "48px 32px 72px" }}>
      <h1 className="display" style={{ fontSize: 30, marginBottom: 18 }}>
        {semCompra ? (entrando ? "Entrar na minha conta" : "Criar minha conta") : "Finalize sua compra"}
      </h1>
      {!semCompra && <SelosConfianca variante="faixa" />}
      <div
        className={semCompra ? undefined : "checkout-grade"}
        style={{ display: "grid", gridTemplateColumns: semCompra ? "1fr" : "1.4fr 1fr", gap: 24, alignItems: "start" }}
      >
      <div
        style={{
          background: "#FFF",
          borderRadius: 18,
          padding: "32px 28px",
          boxShadow: "0 2px 12px rgba(0,0,0,0.08)",
        }}
      >
        <h2 style={{ fontSize: 18, marginBottom: 8 }}>{semCompra ? "Dados cadastrais" : "1 - Dados cadastrais"}</h2>
        <p style={{ color: "var(--ink-soft)", marginBottom: 28, fontSize: 15 }}>
          {descricao}
        </p>

        {formulario}
      </div>
      {!semCompra && (
      <aside
        className="checkout-col2"
        style={{ background: "#FFF", borderRadius: 18, padding: "28px 24px", boxShadow: "0 2px 12px rgba(0,0,0,0.08)", position: "sticky", top: 88 }}
      >
        <h2 style={{ fontSize: 18, marginBottom: 8 }}>2 - Pagamento</h2>
        <p style={{ fontSize: 13.5, color: "var(--ink-soft)", marginBottom: 14 }}>
          Assim que você se identificar, a entrega e o pagamento (Pix, cartão ou boleto) abrem nesta mesma tela.
        </p>
        {itens.map((i) => (
          <div key={i.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 14, padding: "7px 0", borderBottom: "1px solid var(--border)" }}>
            <span>
              {i.qty}× {i.name}
            </span>
            <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{brl(i.price * i.qty)}</span>
          </div>
        ))}
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14, alignItems: "baseline" }}>
          <span style={{ fontWeight: 700 }}>Subtotal</span>
          <span className="display" style={{ fontSize: 22 }}>{brl(totalValor)}</span>
        </div>
        <p style={{ fontSize: 12, color: "var(--ink-soft)", marginTop: 6 }}>Frete calculado pelo CEP na próxima etapa.</p>
      </aside>
      )}
      </div>
    </main>
  );
}
