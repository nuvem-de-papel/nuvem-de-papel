"use client";

import { useEffect, useState } from "react";
import {
  apagarDefinitivo,
  baixarAnexo,
  linksDosAnexos,
  marcarEstrela,
  marcarLido,
  marcarSpam,
  moverPara,
  naoSpam,
  restaurar,
  tentarDeNovo,
  type ResultadoAcao,
} from "@/app/email/actions";
import { tamanhoLegivel } from "@/lib/email-anexos";
import { tabelasParaParagrafos } from "@/lib/email-citacao";
import { criarZip } from "@/lib/zip";
import { Compositor, type InicioComposicao } from "./Compositor";
import { CorpoMensagem } from "./CorpoMensagem";
import type { Conta, MensagemAberta, Pasta } from "./tipos";

// Leitura de uma mensagem (19/12/2026): barra de ações conforme a pasta,
// corpo isolado, anexos (um a um ou todos em .zip), imprimir e resposta
// embutida (Responder, Responder a todos, Encaminhar).

function quando(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function citar(m: MensagemAberta) {
  const de = m.from_name ? `${m.from_name} &lt;${m.from_email}&gt;` : m.from_email;
  const corpo = m.html && m.html.trim() ? tabelasParaParagrafos(m.html) : `<p>${(m.text ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] as string).replace(/\n/g, "<br>")}</p>`;
  return `<p></p><p>Em ${quando(m.created_at)}, ${de} escreveu:</p><blockquote>${corpo}</blockquote>`;
}

function comPrefixo(p: string, assunto: string) {
  return new RegExp(`^${p}:`, "i").test(assunto.trim()) ? assunto : `${p}: ${assunto}`;
}

export function Leitor({
  m,
  pastas,
  contas,
  aoVoltar,
  aoFeito,
}: {
  m: MensagemAberta;
  pastas: Pasta[];
  contas: Conta[];
  aoVoltar: () => void;
  aoFeito: (aviso?: string, fechar?: boolean) => void;
}) {
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [estrela, setEstrela] = useState(m.starred);
  const [resposta, setResposta] = useState<{ titulo: string; inicio: InicioComposicao } | null>(null);
  const [confirmar, setConfirmar] = useState(false);

  const conta = contas.find((c) => c.id === m.account_id);
  const enviaveis = contas.filter((c) => c.active && (c.kind === "empresa" || c.conectada));
  const contaResposta = enviaveis.find((c) => c.id === m.account_id)?.id ?? enviaveis[0]?.id ?? m.account_id;
  const meu = (conta?.address ?? "").toLowerCase();
  const naSaida = m.direction === "outbound" && (m.status === "queued" || m.status === "failed");
  const lixo = m.folder === "trash";
  const spam = m.folder === "spam";
  const anexosGuardados = m.attachments.filter((a) => !!a.storage_path);

  useEffect(() => {
    setEstrela(m.starred);
    setResposta(null);
    setConfirmar(false);
    setErro("");
    if (m.direction === "inbound" && !m.read_at) void marcarLido([m.id]).then(() => aoFeito());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id]);

  async function fazer(acao: () => Promise<ResultadoAcao>, fechar = true) {
    setErro("");
    setOcupado(true);
    const r = await acao();
    setOcupado(false);
    if (!r.ok) setErro(r.erro);
    else aoFeito(r.aviso, fechar);
  }

  function responder(tipo: "um" | "todos" | "encaminhar") {
    // 24/12/2026: com Reply-To (formularios do site), responde para ele, como o Gmail
    const replyTo = (m.reply_to ?? []).filter(Boolean);
    const remetente = m.direction === "inbound" ? (replyTo.length ? replyTo : [m.from_email]) : m.to_emails;
    const para = tipo === "encaminhar" ? [] : remetente.map((e) => e.toLowerCase());
    const cc =
      tipo === "todos"
        ? [...m.to_emails, ...m.cc_emails].map((e) => e.toLowerCase()).filter((e) => e !== meu && !para.includes(e))
        : [];
    setResposta({
      titulo: tipo === "encaminhar" ? "Encaminhar" : tipo === "todos" ? "Responder a todos" : "Responder",
      inicio: {
        contaId: contaResposta,
        para,
        cc: Array.from(new Set(cc)),
        cco: [],
        assunto: comPrefixo(tipo === "encaminhar" ? "Enc" : "Re", m.subject || "(sem assunto)"),
        html: citar(m),
        respostaA: tipo === "encaminhar" ? undefined : m.id,
        encaminharDe: tipo === "encaminhar" ? { mensagemId: m.id, anexos: m.attachments } : undefined,
      },
    });
  }

  async function abrirAnexo(caminho: string) {
    const r = await baixarAnexo(m.id, caminho);
    if (r.ok && r.url) window.open(r.url, "_blank", "noopener");
    else setErro(r.erro ?? "Falha ao abrir o anexo.");
  }

  async function baixarTodos() {
    setErro("");
    setOcupado(true);
    try {
      const r = await linksDosAnexos(m.id);
      if (!r.ok) throw new Error(r.erro);
      const usados = new Set<string>();
      const arquivos = [];
      for (const a of r.arquivos) {
        const resp = await fetch(a.url);
        if (!resp.ok) throw new Error(`Falha ao baixar ${a.nome}.`);
        let nome = a.nome;
        for (let n = 2; usados.has(nome); n++) nome = a.nome.replace(/(\.[^.]*)?$/, `-${n}$1`);
        usados.add(nome);
        arquivos.push({ nome, dados: new Uint8Array(await resp.arrayBuffer()) });
      }
      const blob = new Blob([criarZip(arquivos)], { type: "application/zip" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${(m.subject || "anexos").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60) || "anexos"}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const destinos = [
    { id: "inbox", nome: "Entrada" },
    { id: "archive", nome: "Arquivo" },
    ...pastas.map((p) => ({ id: p.id, nome: p.name })),
  ].filter((d) => d.id !== (m.folder === "custom" ? m.folder_id : m.folder));

  return (
    <section className="npm-leitor" aria-label="Mensagem aberta">
      <div className="npm-barra npm-sem-impressao" role="toolbar" aria-label="Ações da mensagem">
        <button type="button" className="npm-bt" onClick={aoVoltar} aria-label="Voltar para a lista">
          ← Voltar
        </button>
        <span className="sep" />
        {lixo ? (
          <>
            <button type="button" className="npm-bt" disabled={ocupado} onClick={() => fazer(() => restaurar([m.id]))}>
              ↩ Restaurar
            </button>
            {!confirmar ? (
              <button type="button" className="npm-bt perigo" onClick={() => setConfirmar(true)}>
                Apagar de vez
              </button>
            ) : (
              <>
                <strong role="alert">Apagar de vez? Não tem volta.</strong>
                <button type="button" className="npm-bt perigo" disabled={ocupado} onClick={() => fazer(() => apagarDefinitivo([m.id]))}>
                  Sim, apagar
                </button>
                <button type="button" className="npm-bt" onClick={() => setConfirmar(false)}>
                  Cancelar
                </button>
              </>
            )}
          </>
        ) : (
          <>
            {naSaida && (
              <button type="button" className="npm-bt primario" disabled={ocupado} onClick={() => fazer(() => tentarDeNovo(m.id))}>
                ⟳ Tentar de novo
              </button>
            )}
            {spam ? (
              <button type="button" className="npm-bt" disabled={ocupado} onClick={() => fazer(() => naoSpam([m.id]))}>
                ✓ Não é spam
              </button>
            ) : (
              <>
                {m.folder !== "archive" && (
                  <button type="button" className="npm-bt" disabled={ocupado} onClick={() => fazer(() => moverPara([m.id], "archive"))}>
                    🗄 Arquivar
                  </button>
                )}
                {m.direction === "inbound" && (
                  <button type="button" className="npm-bt" disabled={ocupado} onClick={() => fazer(() => marcarSpam([m.id]))}>
                    ⚠ Spam
                  </button>
                )}
              </>
            )}
            <button type="button" className="npm-bt" disabled={ocupado} onClick={() => fazer(() => moverPara([m.id], "trash"))}>
              🗑 Lixo
            </button>
            {m.direction === "inbound" && (
              <button type="button" className="npm-bt" disabled={ocupado} onClick={() => fazer(() => marcarLido([m.id], false))}>
                ✉ Não lida
              </button>
            )}
            <select
              aria-label="Mover para"
              className="npm-bt borda"
              value=""
              disabled={ocupado}
              onChange={(e) => e.target.value && void fazer(() => moverPara([m.id], e.target.value))}
            >
              <option value="">Mover para…</option>
              {destinos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="npm-bt"
              aria-pressed={estrela}
              aria-label={estrela ? "Tirar estrela" : "Marcar com estrela"}
              onClick={() => {
                setEstrela(!estrela);
                void marcarEstrela(m.id, !estrela).then(() => aoFeito());
              }}
            >
              {estrela ? "★" : "☆"}
            </button>
          </>
        )}
        <button type="button" className="npm-bt" onClick={() => window.print()} aria-label="Imprimir">
          🖨 Imprimir
        </button>
        {ocupado && <span role="status" style={{ marginLeft: "auto" }}>Aguarde…</span>}
      </div>

      {erro && (
        <p className="npm-aviso erro npm-sem-impressao" role="alert">
          {erro}
        </p>
      )}

      <article className="npm-folha npm-imprimir">
        <h2>{m.subject || "(sem assunto)"}</h2>
        <div className="npm-remetente">
          <strong>{m.from_name || m.from_email}</strong> {m.from_name && <small>&lt;{m.from_email}&gt;</small>}
          <small style={{ marginLeft: "auto" }}>{quando(m.created_at)}</small>
        </div>
        <p className="npm-remetente" style={{ marginTop: 0 }}>
          <small>
            Para: {m.to_emails.join(", ") || "—"}
            {m.cc_emails.length > 0 && ` · Cc: ${m.cc_emails.join(", ")}`}
            {m.direction === "outbound" && m.bcc_emails.length > 0 && ` · Cco: ${m.bcc_emails.join(", ")}`}
          </small>
        </p>
        {naSaida && (
          <p className="npm-aviso erro" role="status">
            Ainda não saiu{m.error ? `: ${m.error}` : "."}
          </p>
        )}
        <div className="npm-corpo-msg">
          <CorpoMensagem html={m.html} texto={m.text} titulo={m.subject || "(sem assunto)"} />
        </div>
        {m.attachments.length > 0 && (
          <div className="npm-anexos" aria-label="Anexos">
            {m.attachments.map((a, i) =>
              a.storage_path ? (
                <button
                  key={i}
                  type="button"
                  className="npm-anexo"
                  onClick={() => void abrirAnexo(a.storage_path as string)}
                  aria-label={`Abrir anexo ${a.filename}`}
                >
                  📎 {a.filename} <small>{tamanhoLegivel(a.size ?? 0)}</small>
                </button>
              ) : (
                <span key={i} className="npm-anexo" title="Anexo não guardado">
                  📎 {a.filename}
                </span>
              )
            )}
            {anexosGuardados.length > 1 && (
              <button type="button" className="npm-bt borda npm-sem-impressao" disabled={ocupado} onClick={() => void baixarTodos()}>
                ⬇ Baixar todos (.zip)
              </button>
            )}
          </div>
        )}
      </article>

      {!lixo && (
        <div className="npm-sem-impressao" style={{ padding: "0 20px 24px" }}>
          {resposta ? (
            <div className="npm-folha" style={{ padding: 0 }}>
              <Compositor
                key={resposta.titulo}
                embutido
                titulo={resposta.titulo}
                inicio={resposta.inicio}
                contas={contas}
                aoFechar={() => {
                  setResposta(null);
                  aoFeito();
                }}
                aoEnviado={(aviso) => {
                  setResposta(null);
                  aoFeito(aviso ?? "Mensagem enviada.", false);
                }}
              />
            </div>
          ) : (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="npm-bt borda" onClick={() => responder("um")}>
                ↩ Responder
              </button>
              <button type="button" className="npm-bt borda" onClick={() => responder("todos")}>
                ↩↩ Responder a todos
              </button>
              <button type="button" className="npm-bt borda" onClick={() => responder("encaminhar")}>
                ↪ Encaminhar
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
