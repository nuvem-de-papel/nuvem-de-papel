"use client";

import { useState } from "react";
import { atualizarCaixa, type ResultadoAcao } from "@/app/email/actions";
import {
  apagarPasta,
  apagarRegra,
  conectarGmail,
  criarPasta,
  criarRegra,
  desconectarConta,
  liberarAcesso,
  moverPasta,
  renomearPasta,
  type NovaRegra,
} from "@/app/email/actions-contas";
import type { Acesso, Conta, Gestor, Pasta, Regra } from "./tipos";

// Configurações do /email (19/12/2026): Contas (Gmail com senha de app,
// Hotmail/Outlook pela Microsoft), Pastas, Regras (pasta de cliente) e
// Acesso (só o master libera a conta de um para outro).

export type Aba = "contas" | "pastas" | "regras" | "acesso";

const TIPOS = { remetente: "Remetente (e-mail exato)", dominio: "Domínio (@empresa.com)", assunto: "Assunto contém" };

function caminhoPasta(p: Pasta, todas: Pasta[]): string {
  const nomes = [p.name];
  let pai = todas.find((x) => x.id === p.parent_id);
  for (let i = 0; pai && i < 20; i++) {
    nomes.unshift(pai.name);
    pai = todas.find((x) => x.id === pai!.parent_id);
  }
  return nomes.join(" / ");
}

function descendentes(id: string, todas: Pasta[]): Set<string> {
  const s = new Set([id]);
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const p of todas) {
      if (p.parent_id && s.has(p.parent_id) && !s.has(p.id)) {
        s.add(p.id);
        mudou = true;
      }
    }
  }
  return s;
}

export function Configuracoes({
  aba: abaInicial,
  master,
  contas,
  contaId,
  pastas,
  regras,
  gestores,
  acessos,
  aoFechar,
  aoFeito,
}: {
  aba: Aba;
  master: boolean;
  contas: Conta[];
  contaId: string | null;
  pastas: Pasta[];
  regras: Regra[];
  gestores: Gestor[];
  acessos: Acesso[];
  aoFechar: () => void;
  aoFeito: (aviso?: string) => void;
}) {
  // sem conta ainda (ex.: gerente que vai conectar a 1ª): só Contas e Acesso
  const [aba, setAba] = useState<Aba>(contaId || abaInicial === "contas" || abaInicial === "acesso" ? abaInicial : "contas");
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const conta = contas.find((c) => c.id === contaId);

  async function fazer(acao: () => Promise<ResultadoAcao>, depois?: () => void) {
    setErro("");
    setOk("");
    setOcupado(true);
    const r = await acao();
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    setOk(r.aviso ?? "Feito.");
    depois?.();
    aoFeito();
  }

  // ---- formulários
  const [gEnd, setGEnd] = useState("");
  const [gSenha, setGSenha] = useState("");
  const [gNome, setGNome] = useState("");
  const [pNome, setPNome] = useState("");
  const [pPai, setPPai] = useState("");
  const [renomear, setRenomear] = useState<{ id: string; nome: string } | null>(null);
  const [regra, setRegra] = useState<Omit<NovaRegra, "contaId">>({
    tipo: "remetente",
    padrao: "",
    acao: "pasta",
    pastaId: "",
    aplicarAgora: true,
  });

  const abas: { id: Aba; nome: string }[] = [
    { id: "contas", nome: "Contas" },
    ...(contaId
      ? [
          { id: "pastas" as Aba, nome: "Pastas" },
          { id: "regras" as Aba, nome: "Regras" },
        ]
      : []),
    ...(master ? [{ id: "acesso" as Aba, nome: "Acesso" }] : []),
  ];

  return (
    <div className="npm-fundo" role="dialog" aria-modal="true" aria-label="Configurações do e-mail">
      <div className="npm-janela" style={{ width: "min(860px, 96vw)" }}>
        <header>
          <h2 style={{ fontSize: 17 }}>Configurações do e-mail</h2>
          <button type="button" className="npm-bt" aria-label="Fechar" onClick={aoFechar}>
            ✕
          </button>
        </header>
        <div className="npm-chips" role="tablist" aria-label="Seções" style={{ padding: "10px 18px 0" }}>
          {abas.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              className="npm-chip"
              aria-selected={aba === a.id}
              onClick={() => {
                setAba(a.id);
                setErro("");
                setOk("");
              }}
            >
              {a.nome}
            </button>
          ))}
        </div>
        <div className="npm-conteudo" role="tabpanel">
          {erro && (
            <p className="npm-aviso erro" role="alert">
              {erro}
            </p>
          )}
          {ok && (
            <p className="npm-aviso" role="status">
              {ok}
            </p>
          )}

          {aba === "contas" && (
            <>
              <table className="npm-tabela">
                <thead>
                  <tr>
                    <th>Conta</th>
                    <th>Tipo</th>
                    <th>Situação</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {contas.map((c) => (
                    <tr key={c.id}>
                      <td>
                        {c.display_name && <strong>{c.display_name}</strong>} <span>{c.address}</span>
                      </td>
                      <td>{c.kind === "empresa" ? "Loja (Resend)" : c.kind === "gmail" ? "Gmail" : "Hotmail/Outlook"}</td>
                      <td>
                        {c.kind === "empresa"
                          ? "Recebe pelo aviso da Resend"
                          : !c.conectada
                            ? "Desconectada"
                            : c.last_error
                              ? `Erro: ${c.last_error}`
                              : c.last_sync_at
                                ? `Atualizada ${new Date(c.last_sync_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`
                                : "Conectada, ainda sem atualizar"}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {c.kind !== "empresa" && c.conectada && (
                          <button type="button" className="npm-bt" disabled={ocupado} onClick={() => fazer(() => atualizarCaixa(c.id))}>
                            ⟳ Atualizar
                          </button>
                        )}
                        {c.kind !== "empresa" && c.conectada && (
                          <button
                            type="button"
                            className="npm-bt perigo"
                            disabled={ocupado}
                            onClick={() => window.confirm(`Desconectar ${c.address}? As mensagens já trazidas ficam.`) && fazer(() => desconectarConta(c.id))}
                          >
                            Desconectar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h3 style={{ fontSize: 15, marginTop: 18 }}>Conectar um Gmail</h3>
              <p style={{ fontSize: 13 }}>
                1. Na conta Google, ligue a verificação em duas etapas. 2. Crie uma senha de app em{" "}
                <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">
                  myaccount.google.com/apppasswords
                </a>
                . 3. Cole aqui os 16 caracteres. A senha normal do Gmail não funciona.
              </p>
              <form
                className="npm-campo"
                style={{ display: "grid", gap: 8, gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) auto", alignItems: "end" }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void fazer(
                    () => conectarGmail(gEnd, gSenha, gNome || undefined),
                    () => {
                      setGEnd("");
                      setGSenha("");
                      setGNome("");
                    }
                  );
                }}
              >
                <label>
                  E-mail do Gmail
                  <input type="email" required value={gEnd} onChange={(e) => setGEnd(e.target.value)} autoComplete="off" />
                </label>
                <label>
                  Senha de app
                  <input type="password" required value={gSenha} onChange={(e) => setGSenha(e.target.value)} autoComplete="new-password" />
                </label>
                <label>
                  Nome que aparece (opcional)
                  <input value={gNome} onChange={(e) => setGNome(e.target.value)} />
                </label>
                <button type="submit" className="npm-bt primario" disabled={ocupado}>
                  {ocupado ? "Testando…" : "Conectar Gmail"}
                </button>
              </form>

              <h3 style={{ fontSize: 15, marginTop: 18 }}>Conectar um Hotmail / Outlook</h3>
              <p style={{ fontSize: 13 }}>Abre a tela da Microsoft. Entre com a conta e aceite. A senha não passa pelo portal.</p>
              <a className="npm-bt primario" href="/api/email/outlook/conectar" style={{ display: "inline-block" }}>
                Conectar Hotmail / Outlook
              </a>
            </>
          )}

          {aba === "pastas" && contaId && (
            <>
              <p style={{ fontSize: 13 }}>
                Pastas da conta <strong>{conta?.address}</strong>.
              </p>
              <form
                className="npm-campo"
                style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void fazer(() => criarPasta(contaId, pNome, pPai || null), () => setPNome(""));
                }}
              >
                <label>
                  Nome da pasta nova
                  <input required maxLength={80} value={pNome} onChange={(e) => setPNome(e.target.value)} />
                </label>
                <label>
                  Dentro de
                  <select value={pPai} onChange={(e) => setPPai(e.target.value)}>
                    <option value="">(raiz)</option>
                    {pastas.map((p) => (
                      <option key={p.id} value={p.id}>
                        {caminhoPasta(p, pastas)}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="npm-bt primario" disabled={ocupado}>
                  Criar pasta
                </button>
              </form>
              <table className="npm-tabela" style={{ marginTop: 12 }}>
                <thead>
                  <tr>
                    <th>Pasta</th>
                    <th>Mover para dentro de</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {pastas.length === 0 && (
                    <tr>
                      <td colSpan={3}>Nenhuma pasta criada.</td>
                    </tr>
                  )}
                  {pastas.map((p) => {
                    const proibidos = descendentes(p.id, pastas);
                    return (
                      <tr key={p.id}>
                        <td>
                          {renomear?.id === p.id ? (
                            <form
                              style={{ display: "flex", gap: 6 }}
                              onSubmit={(e) => {
                                e.preventDefault();
                                void fazer(() => renomearPasta(p.id, renomear.nome), () => setRenomear(null));
                              }}
                            >
                              <input
                                aria-label={`Novo nome de ${p.name}`}
                                autoFocus
                                maxLength={80}
                                value={renomear.nome}
                                onChange={(e) => setRenomear({ id: p.id, nome: e.target.value })}
                              />
                              <button type="submit" className="npm-bt primario">
                                Salvar
                              </button>
                              <button type="button" className="npm-bt" onClick={() => setRenomear(null)}>
                                Cancelar
                              </button>
                            </form>
                          ) : (
                            caminhoPasta(p, pastas)
                          )}
                        </td>
                        <td>
                          <select
                            aria-label={`Mover a pasta ${p.name}`}
                            value={p.parent_id ?? ""}
                            disabled={ocupado}
                            onChange={(e) => void fazer(() => moverPasta(p.id, e.target.value || null))}
                          >
                            <option value="">(raiz)</option>
                            {pastas
                              .filter((x) => !proibidos.has(x.id))
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  {caminhoPasta(x, pastas)}
                                </option>
                              ))}
                          </select>
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <button type="button" className="npm-bt" onClick={() => setRenomear({ id: p.id, nome: p.name })}>
                            Renomear
                          </button>
                          <button
                            type="button"
                            className="npm-bt perigo"
                            disabled={ocupado}
                            onClick={() =>
                              window.confirm(`Apagar a pasta "${p.name}" e as que estão dentro dela? As mensagens voltam para a Entrada.`) &&
                              fazer(() => apagarPasta(p.id))
                            }
                          >
                            Apagar
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}

          {aba === "regras" && contaId && (
            <>
              <p style={{ fontSize: 13 }}>
                Regras da conta <strong>{conta?.address}</strong>. Valem para o que chega na Entrada. Ex.: tudo de{" "}
                <em>compras@cliente.com.br</em> vai para a pasta <em>Cliente X</em>.
              </p>
              <form
                className="npm-campo"
                style={{ display: "grid", gap: 8, gridTemplateColumns: "minmax(0,1fr) minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr)", alignItems: "end" }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void fazer(
                    () => criarRegra({ ...regra, contaId, pastaId: regra.acao === "pasta" ? regra.pastaId || null : null }),
                    () => setRegra((r) => ({ ...r, padrao: "" }))
                  );
                }}
              >
                <label>
                  Quando
                  <select value={regra.tipo} onChange={(e) => setRegra({ ...regra, tipo: e.target.value as NovaRegra["tipo"] })}>
                    {Object.entries(TIPOS).map(([v, n]) => (
                      <option key={v} value={v}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  For igual a
                  <input
                    required
                    maxLength={200}
                    value={regra.padrao}
                    placeholder={regra.tipo === "dominio" ? "empresa.com.br" : regra.tipo === "assunto" ? "pedido" : "cliente@empresa.com.br"}
                    onChange={(e) => setRegra({ ...regra, padrao: e.target.value })}
                  />
                </label>
                <label>
                  Fazer
                  <select value={regra.acao} onChange={(e) => setRegra({ ...regra, acao: e.target.value as NovaRegra["acao"] })}>
                    <option value="pasta">Mover para a pasta</option>
                    <option value="spam">Mandar para o Spam</option>
                  </select>
                </label>
                {regra.acao === "pasta" ? (
                  <label>
                    Pasta
                    <select required value={regra.pastaId ?? ""} onChange={(e) => setRegra({ ...regra, pastaId: e.target.value })}>
                      <option value="">Escolha…</option>
                      {pastas.map((p) => (
                        <option key={p.id} value={p.id}>
                          {caminhoPasta(p, pastas)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span />
                )}
                <label style={{ gridColumn: "1 / 3", display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    type="checkbox"
                    checked={!!regra.aplicarAgora}
                    onChange={(e) => setRegra({ ...regra, aplicarAgora: e.target.checked })}
                  />
                  Aplicar também no que já está na Entrada
                </label>
                <button type="submit" className="npm-bt primario" disabled={ocupado} style={{ gridColumn: "4" }}>
                  Criar regra
                </button>
              </form>
              {regra.acao === "pasta" && pastas.length === 0 && (
                <p style={{ fontSize: 13 }}>Crie a pasta do cliente antes, na aba Pastas.</p>
              )}
              <table className="npm-tabela" style={{ marginTop: 12 }}>
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>Faz</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {regras.length === 0 && (
                    <tr>
                      <td colSpan={3}>Nenhuma regra.</td>
                    </tr>
                  )}
                  {regras.map((r) => {
                    const p = pastas.find((x) => x.id === r.folder_id);
                    return (
                      <tr key={r.id}>
                        <td>
                          {TIPOS[r.match_type]}: <strong>{r.pattern}</strong>
                        </td>
                        <td>{r.action === "spam" ? "Spam" : `Pasta ${p ? caminhoPasta(p, pastas) : "?"}`}</td>
                        <td>
                          <button type="button" className="npm-bt perigo" disabled={ocupado} onClick={() => fazer(() => apagarRegra(r.id))}>
                            Apagar
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}

          {aba === "acesso" && master && (
            <>
              <p style={{ fontSize: 13 }}>
                Cada pessoa vê só as próprias contas. Marque para liberar a conta de alguém para outra pessoa da equipe.
              </p>
              <table className="npm-tabela">
                <thead>
                  <tr>
                    <th>Conta</th>
                    {gestores.map((g) => (
                      <th key={g.id}>{g.nome}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {contas.map((c) => (
                      <tr key={c.id}>
                        <td>
                          {c.address}
                          {c.kind === "empresa" && <span style={{ fontSize: 12 }}> (loja)</span>}
                        </td>
                        {gestores.map((g) => {
                          const dono = c.owner_user_id === g.id;
                          const tem = acessos.some((a) => a.account_id === c.id && a.user_id === g.id);
                          return (
                            <td key={g.id} style={{ textAlign: "center" }}>
                              {dono ? (
                                "dono"
                              ) : (
                                <input
                                  type="checkbox"
                                  aria-label={`${g.nome} vê ${c.address}`}
                                  checked={tem}
                                  disabled={ocupado}
                                  onChange={(e) => void fazer(() => liberarAcesso(c.id, g.id, e.target.checked))}
                                />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                </tbody>
              </table>
              <p style={{ fontSize: 12 }}>O master vê todas. A conta da loja também só aparece para quem estiver marcado.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
