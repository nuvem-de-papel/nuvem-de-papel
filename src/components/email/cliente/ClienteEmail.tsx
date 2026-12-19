"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { esvaziarLixo, marcarLido, moverPara } from "@/app/email/actions";
import { Compositor, type InicioComposicao } from "./Compositor";
import { Configuracoes, type Aba } from "./Configuracoes";
import { Leitor } from "./Leitor";
import { PASTAS_FIXAS, type Acesso, type Conta, type Contagens, type Gestor, type ItemLista, type MensagemAberta, type Pasta, type Regra } from "./tipos";

// Tela cheia do /email (19/12/2026), conforme o layout aprovado: topo com
// Voltar, marca, busca e conta; menu de pastas; lista; leitura. A URL guarda
// conta, pasta, busca, filtro e mensagem aberta.

const AVISOS: Record<string, string> = {
  conta_conectada: "Conta conectada. As mensagens chegam na próxima atualização (até 5 minutos) ou em Atualizar.",
  outlook_cancelado: "A conexão com a Microsoft foi cancelada.",
  outlook_invalido: "A volta da Microsoft não foi aceita (link vencido ou de outra pessoa). Tente de novo.",
  outlook_sem_endereco: "A Microsoft não informou o endereço da conta.",
  conta_de_outra_pessoa: "Esta conta já está ligada a outra pessoa. Peça ao administrador.",
  outlook_falhou: "Não foi possível conectar com a Microsoft. Tente de novo.",
  outlook_nao_configurado: "A conexão com Hotmail/Outlook ainda não foi configurada no servidor.",
};

const ICONES: Record<string, string> = {
  inbox: "📥",
  starred: "★",
  sent: "📤",
  outbox: "⏳",
  drafts: "📝",
  archive: "🗄",
  spam: "⚠",
  trash: "🗑",
  all: "📚",
};

function iniciais(nome: string) {
  const p = nome.replace(/[<>"]/g, "").trim().split(/[\s@._-]+/).filter(Boolean);
  return ((p[0]?.[0] ?? "?") + (p[1]?.[0] ?? "")).toUpperCase();
}

function dataCurta(iso: string) {
  const d = new Date(iso);
  const hoje = new Date();
  return d.toDateString() === hoje.toDateString()
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

function arvore(pastas: Pasta[]): { p: Pasta; nivel: number }[] {
  const saida: { p: Pasta; nivel: number }[] = [];
  const andar = (pai: string | null, nivel: number) => {
    for (const p of pastas.filter((x) => x.parent_id === pai)) {
      saida.push({ p, nivel });
      if (nivel < 20) andar(p.id, nivel + 1);
    }
  };
  andar(null, 0);
  return saida;
}

export function ClienteEmail(props: {
  eu: { id: string; nome: string; email: string | null; master: boolean };
  contas: Conta[];
  contaId: string | null;
  pasta: string;
  q: string;
  filtro: string;
  lista: ItemLista[];
  aberta: MensagemAberta | null;
  pastas: Pasta[];
  regras: Regra[];
  contagens: Contagens;
  gestores: Gestor[];
  acessos: Acesso[];
  aviso: string | null;
}) {
  const { eu, contas, contaId, pasta, q, filtro, lista, aberta, pastas, regras, contagens } = props;
  const router = useRouter();
  const [aviso, setAviso] = useState<string | null>(props.aviso ? (AVISOS[props.aviso] ?? null) : null);
  const [escrever, setEscrever] = useState<InicioComposicao | null>(null);
  const [config, setConfig] = useState<Aba | null>(null);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [busca, setBusca] = useState(q);
  const [erro, setErro] = useState("");

  useEffect(() => setMarcadas([]), [pasta, contaId]);
  useEffect(() => setBusca(q), [q]);

  const conta = contas.find((c) => c.id === contaId) ?? null;
  const enviaveis = contas.filter((c) => c.active && (c.kind === "empresa" || c.conectada));
  const rascunhoAberto = aberta && aberta.status === "draft" ? aberta : null;
  const leitura = aberta && aberta.status !== "draft" ? aberta : null;
  const nomePasta = PASTAS_FIXAS.find((p) => p.id === pasta)?.nome ?? pastas.find((p) => p.id === pasta)?.name ?? "Entrada";

  function ir(mudar: Partial<Record<"conta" | "pasta" | "q" | "filtro" | "m", string | null>>) {
    const atual: Record<string, string | null> = { conta: contaId, pasta, q, filtro, m: aberta?.id ?? null, ...mudar };
    if (mudar.conta !== undefined || mudar.pasta !== undefined) atual.m = mudar.m ?? null;
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(atual)) if (v && !(k === "pasta" && v === "inbox")) sp.set(k, v);
    router.push(`/email${sp.size ? `?${sp}` : ""}`);
  }

  function feito(msg?: string, fechar?: boolean) {
    if (msg) setAviso(msg);
    if (fechar) ir({ m: null });
    router.refresh();
  }

  function novo() {
    const destino = enviaveis.find((c) => c.id === contaId) ?? enviaveis[0];
    if (!destino) return setErro("Nenhuma conta pode enviar agora. Conecte uma em Contas.");
    setEscrever({ contaId: destino.id, para: [], cc: [], cco: [], assunto: "", html: "" });
  }

  async function emLote(destino: string) {
    if (!marcadas.length) return;
    setErro("");
    const r = destino === "lido" ? await marcarLido(marcadas) : await moverPara(marcadas, destino);
    if (!r.ok) return setErro(r.erro);
    setMarcadas([]);
    feito(r.aviso, aberta ? marcadas.includes(aberta.id) : false);
  }

  return (
    <div className="npm">
      <div className="npm-nuvens" aria-hidden />
      <header className="npm-topo npm-sem-impressao">
        <Link href="/crm" className="npm-voltar">
          ← Voltar ao painel
        </Link>
        <span className="npm-marca">
          <Image src="/logo/nuvem-de-papel.png" alt="" width={38} height={38} />
          <h1 style={{ fontSize: 18 }}>E-mail</h1>
        </span>
        <form
          className="npm-busca"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            ir({ q: busca.trim() || null, m: null });
          }}
        >
          <input
            type="search"
            aria-label="Buscar e-mails"
            placeholder="Buscar por assunto, pessoa, texto ou anexo"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </form>
        <div className="npm-eu">
          {contas.length > 0 && (
            <select aria-label="Conta de e-mail" value={contaId ?? ""} onChange={(e) => ir({ conta: e.target.value, pasta: "inbox" })}>
              {contas
                .filter((c) => c.active)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.address}
                    {c.kind !== "empresa" && !c.conectada ? " (desconectada)" : ""}
                  </option>
                ))}
            </select>
          )}
          <button type="button" className="npm-bt borda" onClick={() => setConfig("contas")} aria-label="Configurações do e-mail">
            ⚙
          </button>
          <span title={eu.email ?? ""} className="npm-avatar" aria-label={`Você: ${eu.nome}`}>
            {iniciais(eu.nome)}
          </span>
        </div>
      </header>

      <div className="npm-corpo">
        <nav className="npm-lado npm-sem-impressao" aria-label="Pastas">
          <button type="button" className="npm-escrever" onClick={novo}>
            ✎ Enviar e-mail
          </button>
          {PASTAS_FIXAS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="npm-pasta"
              aria-current={pasta === p.id ? "page" : undefined}
              onClick={() => ir({ pasta: p.id })}
              onDragOver={(e) => ["inbox", "archive", "spam", "trash"].includes(p.id) && e.preventDefault()}
              onDrop={(e) => {
                const ids = e.dataTransfer.getData("text/x-npm-ids").split(",").filter(Boolean);
                if (ids.length) void moverPara(ids, p.id).then((r) => (r.ok ? feito(r.aviso) : setErro(r.erro)));
              }}
            >
              <span aria-hidden>{ICONES[p.id]}</span> {p.nome}
              {(contagens[p.id] ?? 0) > 0 && <span className="npm-cont">{contagens[p.id]}</span>}
            </button>
          ))}
          <div className="npm-secao">
            <span>Pastas</span>
            <button type="button" aria-label="Criar pasta" title="Criar pasta" onClick={() => setConfig("pastas")}>
              +
            </button>
          </div>
          {arvore(pastas).map(({ p, nivel }) => (
            <button
              key={p.id}
              type="button"
              className="npm-pasta"
              style={{ paddingLeft: 12 + nivel * 14 }}
              aria-current={pasta === p.id ? "page" : undefined}
              onClick={() => ir({ pasta: p.id })}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const ids = e.dataTransfer.getData("text/x-npm-ids").split(",").filter(Boolean);
                if (ids.length) void moverPara(ids, p.id).then((r) => (r.ok ? feito(r.aviso) : setErro(r.erro)));
              }}
            >
              <span aria-hidden>📁</span> {p.name}
              {(contagens[p.id] ?? 0) > 0 && <span className="npm-cont">{contagens[p.id]}</span>}
            </button>
          ))}
          <div className="npm-lado-botoes">
            <button type="button" className="npm-pasta" onClick={() => setConfig("regras")}>
              ⚙ Regras de cliente
            </button>
            <button type="button" className="npm-pasta" onClick={() => setConfig("contas")}>
              ＋ Contas de e-mail
            </button>
            {eu.master && (
              <button type="button" className="npm-pasta" onClick={() => setConfig("acesso")}>
                🔑 Quem vê cada conta
              </button>
            )}
          </div>
          <div className="npm-cartao">
            Anexos até 25 MB por e-mail (20 arquivos). Arraste mensagens para uma pasta para mover.
          </div>
        </nav>

        <section className="npm-lista npm-sem-impressao" aria-label={`Lista: ${nomePasta}`}>
          <div className="npm-lista-topo">
            <h2>
              <span>
                {nomePasta}
                {q && <small style={{ fontWeight: 400, fontSize: 12 }}> · busca “{q}”</small>}
              </span>
              {pasta === "trash" && lista.length > 0 && contaId && (
                <button
                  type="button"
                  className="npm-bt perigo"
                  onClick={() =>
                    window.confirm("Esvaziar o Lixo? As mensagens somem de vez.") &&
                    void esvaziarLixo(contaId).then((r) => (r.ok ? feito(r.aviso ?? "Lixo esvaziado.", true) : setErro(r.erro)))
                  }
                >
                  Esvaziar
                </button>
              )}
            </h2>
            <div className="npm-chips">
              {[
                { id: "", nome: "Todas" },
                { id: "nao-lidas", nome: "Não lidas" },
                { id: "anexo", nome: "Com anexo" },
              ].map((c) => (
                <button key={c.id} type="button" className="npm-chip" aria-pressed={filtro === c.id} onClick={() => ir({ filtro: c.id || null, m: null })}>
                  {c.nome}
                </button>
              ))}
              {q && (
                <button type="button" className="npm-chip" onClick={() => ir({ q: null, m: null })}>
                  ✕ Limpar busca
                </button>
              )}
            </div>
            {marcadas.length > 0 && (
              <div className="npm-chips" role="toolbar" aria-label="Ações nas selecionadas">
                <strong style={{ fontSize: 12 }}>{marcadas.length} selecionada(s)</strong>
                {pasta !== "trash" && (
                  <button type="button" className="npm-chip" onClick={() => void emLote("trash")}>
                    🗑 Lixo
                  </button>
                )}
                {pasta !== "archive" && pasta !== "trash" && (
                  <button type="button" className="npm-chip" onClick={() => void emLote("archive")}>
                    🗄 Arquivar
                  </button>
                )}
                <button type="button" className="npm-chip" onClick={() => void emLote("lido")}>
                  ✓ Marcar lidas
                </button>
                <select aria-label="Mover selecionadas para" className="npm-chip" value="" onChange={(e) => e.target.value && void emLote(e.target.value)}>
                  <option value="">Mover para…</option>
                  <option value="inbox">Entrada</option>
                  <option value="archive">Arquivo</option>
                  {arvore(pastas).map(({ p }) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          {aviso && (
            <p className="npm-aviso" role="status">
              {aviso}{" "}
              <button type="button" className="npm-bt" aria-label="Fechar aviso" onClick={() => setAviso(null)}>
                ✕
              </button>
            </p>
          )}
          {erro && (
            <p className="npm-aviso erro" role="alert">
              {erro}{" "}
              <button type="button" className="npm-bt" aria-label="Fechar erro" onClick={() => setErro("")}>
                ✕
              </button>
            </p>
          )}
          {!conta ? (
            <p className="npm-vazio">Nenhuma conta de e-mail liberada para você. Peça ao administrador ou conecte a sua em Contas.</p>
          ) : lista.length === 0 ? (
            <p className="npm-vazio">{q || filtro ? "Nada encontrado." : "Nenhuma mensagem aqui."}</p>
          ) : (
            <ul className="npm-itens" role="listbox" aria-label={`Mensagens: ${nomePasta}`} aria-multiselectable="true">
              {lista.map((m) => {
                const quem =
                  m.direction === "outbound"
                    ? `Para: ${m.to_emails.join(", ") || "—"}`
                    : m.from_name || m.from_email;
                const naoLida = m.direction === "inbound" && !m.read_at;
                const marcada = marcadas.includes(m.id);
                return (
                  <li
                    key={m.id}
                    role="option"
                    aria-selected={aberta?.id === m.id}
                    className={`npm-item${naoLida ? " nao-lida" : ""}`}
                    draggable
                    onDragStart={(e) => {
                      const ids = marcada ? marcadas : [m.id];
                      e.dataTransfer.setData("text/x-npm-ids", ids.join(","));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onClick={() => ir({ m: m.id })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        ir({ m: m.id });
                      }
                    }}
                    tabIndex={0}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Selecionar: ${m.subject || "(sem assunto)"}`}
                      checked={marcada}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setMarcadas((a) => (e.target.checked ? [...a, m.id] : a.filter((x) => x !== m.id)))}
                    />
                    <span className="npm-avatar" aria-hidden>
                      {iniciais(m.direction === "outbound" ? (m.to_emails[0] ?? "?") : m.from_name || m.from_email)}
                    </span>
                    <span className="npm-item-meio">
                      <span className="npm-item-de" style={{ display: "block" }}>
                        {naoLida && <span className="sr-only">Não lida: </span>}
                        {quem}
                      </span>
                      <span className="npm-item-assunto" style={{ display: "block" }}>
                        {m.starred && <span aria-label="com estrela">★ </span>}
                        {m.subject || "(sem assunto)"}
                      </span>
                      <span className="npm-item-resumo" style={{ display: "block" }}>
                        {m.resumo}
                      </span>
                      {m.status === "draft" && <span className="npm-tag">Rascunho</span>}
                      {m.direction === "outbound" && m.status === "failed" && <span className="npm-tag erro">Não saiu</span>}
                      {m.direction === "outbound" && m.status === "queued" && <span className="npm-tag">Na fila</span>}
                    </span>
                    <span className="npm-item-data">
                      {dataCurta(m.created_at)}
                      {m.attachments.length > 0 && (
                        <span style={{ display: "block" }} aria-label={`${m.attachments.length} anexo(s)`}>
                          📎
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {leitura ? (
          <Leitor m={leitura} pastas={pastas} contas={contas} aoVoltar={() => ir({ m: null })} aoFeito={feito} />
        ) : (
          <section className="npm-leitor vazio npm-sem-impressao" aria-label="Leitura">
            <p className="npm-vazio">Escolha uma mensagem para ler.</p>
          </section>
        )}
      </div>

      {(escrever || rascunhoAberto) && (
        <Compositor
          key={rascunhoAberto?.id ?? "novo"}
          titulo={rascunhoAberto ? "Rascunho" : "Nova mensagem"}
          contas={contas}
          inicio={
            rascunhoAberto
              ? {
                  contaId: rascunhoAberto.account_id,
                  para: rascunhoAberto.to_emails ?? [],
                  cc: rascunhoAberto.cc_emails ?? [],
                  cco: rascunhoAberto.bcc_emails ?? [],
                  assunto: rascunhoAberto.subject ?? "",
                  html: rascunhoAberto.html ?? "",
                  rascunhoId: rascunhoAberto.id,
                  guardados: rascunhoAberto.attachments
                    .filter((a) => !!a.storage_path)
                    .map((a) => ({ caminho: a.storage_path as string, nome: a.filename, tamanho: a.size ?? 0 })),
                }
              : (escrever as InicioComposicao)
          }
          aoFechar={() => {
            setEscrever(null);
            if (rascunhoAberto) ir({ m: null });
            else router.refresh();
          }}
          aoEnviado={(msg) => {
            setEscrever(null);
            feito(msg ?? "Mensagem enviada.", !!rascunhoAberto);
          }}
        />
      )}

      {config && (
        <Configuracoes
          aba={config}
          master={eu.master}
          contas={contas}
          contaId={contaId}
          pastas={pastas}
          regras={regras}
          gestores={props.gestores}
          acessos={props.acessos}
          aoFechar={() => setConfig(null)}
          aoFeito={() => router.refresh()}
        />
      )}
    </div>
  );
}
