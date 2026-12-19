"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  descartarRascunho,
  descartarUpload,
  enviarMensagem,
  prepararUploads,
  salvarRascunho,
  type Composicao,
} from "@/app/email/actions";
import { MAX_ANEXOS, MAX_BYTES_ANEXOS, tamanhoLegivel, validarAnexos } from "@/lib/email-anexos";
import { CampoDestinos } from "./CampoDestinos";
import { EditorTexto } from "./EditorTexto";
import { subirArquivo } from "./uploadDireto";
import type { Anexo, Conta } from "./tipos";

// Escrever / Responder / Encaminhar (19/12/2026). Anexo sobe direto para o
// Storage com barra de progresso; o rascunho se salva sozinho 3 s depois
// de cada mudança; Ctrl+Enter envia.

export type InicioComposicao = {
  contaId: string;
  para: string[];
  cc: string[];
  cco: string[];
  assunto: string;
  html: string;
  respostaA?: string;
  rascunhoId?: string;
  guardados?: { caminho: string; nome: string; tamanho: number }[];
  encaminharDe?: { mensagemId: string; anexos: Anexo[] };
};

type ItemAnexo = {
  chave: string;
  nome: string;
  tamanho: number;
  caminho?: string;
  origem?: number; // índice do anexo da mensagem original (Encaminhar)
  progresso: number;
  erro?: string;
};

let seq = 0;

export function Compositor({
  inicio,
  contas,
  embutido,
  titulo,
  aoFechar,
  aoEnviado,
}: {
  inicio: InicioComposicao;
  contas: Conta[];
  embutido?: boolean;
  titulo: string;
  aoFechar: () => void;
  aoEnviado: (aviso?: string) => void;
}) {
  const podeEnviar = contas.filter((c) => c.active && (c.kind === "empresa" || c.conectada));
  const [contaId, setContaId] = useState(inicio.contaId);
  const [para, setPara] = useState(inicio.para);
  const [cc, setCc] = useState(inicio.cc);
  const [cco, setCco] = useState(inicio.cco);
  const [mostrarCopias, setMostrarCopias] = useState(inicio.cc.length + inicio.cco.length > 0);
  const [assunto, setAssunto] = useState(inicio.assunto);
  const [html, setHtml] = useState(inicio.html);
  const [itens, setItens] = useState<ItemAnexo[]>(() => [
    ...(inicio.encaminharDe?.anexos ?? [])
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => !!a.storage_path)
      .map(({ a, i }) => ({ chave: `o${i}`, nome: a.filename, tamanho: a.size ?? 0, origem: i, progresso: 1 })),
    ...(inicio.guardados ?? []).map((g) => ({ chave: `g${++seq}`, ...g, progresso: 1 })),
  ]);
  const [rascunhoId, setRascunhoId] = useState(inicio.rascunhoId);
  const [estado, setEstado] = useState<"" | "salvando" | "salvo" | "enviando">("");
  const [erro, setErro] = useState("");
  const [mudou, setMudou] = useState(false);
  const salvando = useRef<Promise<unknown> | null>(null);
  // O envio pode esperar um salvamento em andamento: o id do rascunho e os
  // anexos que ele devolve ficam aqui na hora (o estado só muda no render).
  const rascunhoRef = useRef(inicio.rascunhoId);
  const itensRef = useRef<ItemAnexo[] | null>(null);
  const versao = useRef(0);
  const arquivoRef = useRef<HTMLInputElement>(null);

  const subindo = itens.some((i) => i.progresso < 1 && !i.erro);
  const total = itens.filter((i) => !i.erro).reduce((s, i) => s + i.tamanho, 0);

  const montar = useCallback(
    (lista: ItemAnexo[], id: string | undefined): Composicao => {
      const origens = lista.filter((i) => i.origem !== undefined).map((i) => i.origem as number);
      return {
        contaId,
        para,
        cc,
        cco,
        assunto,
        html,
        anexos: lista.filter((i) => i.caminho && !i.erro).map((i) => ({ caminho: i.caminho as string, nome: i.nome })),
        encaminharDe: inicio.encaminharDe && origens.length ? { mensagemId: inicio.encaminharDe.mensagemId, indices: origens } : undefined,
        respostaA: inicio.respostaA,
        rascunhoId: id,
      };
    },
    [contaId, para, cc, cco, assunto, html, inicio.encaminharDe, inicio.respostaA]
  );

  // Rascunho automático
  useEffect(() => {
    if (!mudou || subindo || estado === "enviando") return;
    const t = setTimeout(async () => {
      setEstado("salvando");
      const v = versao.current;
      const p = salvarRascunho(montar(itens, rascunhoRef.current));
      salvando.current = p;
      const r = await p;
      salvando.current = null;
      if (r.ok) {
        rascunhoRef.current = r.id;
        setRascunhoId(r.id);
        // anexos do Encaminhar já foram copiados: passam a ser anexos comuns
        const guardados: ItemAnexo[] = r.anexos.map((a) => ({ chave: a.caminho, ...a, progresso: 1 }));
        itensRef.current = guardados;
        setItens((atual) => [...guardados, ...atual.filter((i) => i.progresso < 1 || i.erro)]);
        setEstado("salvo");
        // mudou de novo durante o salvamento: fica marcado para salvar outra vez
        if (versao.current === v) setMudou(false);
      } else {
        setEstado("");
      }
    }, 3000);
    return () => clearTimeout(t);
  }, [mudou, subindo, estado, itens, rascunhoId, montar]);

  function marcar<T>(f: (v: T) => void) {
    return (v: T) => {
      f(v);
      versao.current++;
      setMudou(true);
    };
  }

  async function anexar(arquivos: File[]) {
    setErro("");
    if (!arquivos.length) return;
    const atuais = itens.filter((i) => !i.erro);
    const problema = validarAnexos([
      ...atuais.map((i) => ({ nome: i.nome, tamanho: i.tamanho })),
      ...arquivos.map((f) => ({ nome: f.name, tamanho: f.size })),
    ]);
    if (problema) {
      setErro(problema);
      return;
    }
    const prep = await prepararUploads(arquivos.map((f) => ({ nome: f.name, tamanho: f.size })));
    if (!prep.ok) {
      setErro(prep.erro);
      return;
    }
    const novos = arquivos.map((f, n) => ({
      chave: `u${++seq}`,
      nome: f.name,
      tamanho: f.size,
      caminho: prep.envios[n].caminho,
      progresso: 0,
    }));
    setItens((a) => [...a, ...novos]);
    await Promise.all(
      arquivos.map((f, n) =>
        subirArquivo(prep.envios[n].url, f, (fr) =>
          setItens((a) => a.map((i) => (i.chave === novos[n].chave ? { ...i, progresso: Math.min(fr, 0.999) } : i)))
        ).then(
          () => setItens((a) => a.map((i) => (i.chave === novos[n].chave ? { ...i, progresso: 1 } : i))),
          (e: Error) => setItens((a) => a.map((i) => (i.chave === novos[n].chave ? { ...i, erro: e.message } : i)))
        )
      )
    );
    versao.current++;
    setMudou(true);
  }

  function tirar(item: ItemAnexo) {
    setItens((a) => a.filter((i) => i.chave !== item.chave));
    if (item.caminho && !item.erro && !rascunhoRef.current) void descartarUpload(item.caminho);
    versao.current++;
    setMudou(true);
  }

  async function enviar() {
    setErro("");
    if (subindo) return;
    if (!para.length && !cc.length && !cco.length) {
      setErro("Informe pelo menos um destinatário.");
      return;
    }
    setEstado("enviando");
    let lista = itens;
    if (salvando.current) {
      itensRef.current = null;
      await salvando.current;
      if (itensRef.current) lista = [...itensRef.current, ...itens.filter((i) => !i.caminho || i.erro)];
    }
    const r = await enviarMensagem(montar(lista, rascunhoRef.current));
    if (!r.ok) {
      setEstado("");
      setErro(r.erro);
      return;
    }
    aoEnviado(r.aviso);
  }

  async function descartar() {
    if (salvando.current) await salvando.current;
    if (rascunhoRef.current) await descartarRascunho(rascunhoRef.current);
    else for (const i of itens) if (i.caminho && !i.erro) void descartarUpload(i.caminho);
    aoFechar();
  }

  const corpo = (
    <form
      className="npm-compor"
      aria-label={titulo}
      onSubmit={(e) => {
        e.preventDefault();
        void enviar();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          void enviar();
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void anexar(Array.from(e.dataTransfer.files));
      }}
    >
      {podeEnviar.length > 1 && (
        <div className="npm-compor-linha">
          <label htmlFor="npm-de">De</label>
          <select id="npm-de" value={contaId} onChange={(e) => marcar(setContaId)(e.target.value)}>
            {podeEnviar.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name ? `${c.display_name} <${c.address}>` : c.address}
              </option>
            ))}
          </select>
        </div>
      )}
      <CampoDestinos rotulo="Para" valores={para} aoMudar={marcar(setPara)} autoFocus={!embutido && !para.length} />
      {!mostrarCopias ? (
        <div className="npm-compor-linha">
          <button type="button" className="npm-bt" onClick={() => setMostrarCopias(true)}>
            Cc / Cco
          </button>
        </div>
      ) : (
        <>
          <CampoDestinos rotulo="Cc" valores={cc} aoMudar={marcar(setCc)} />
          <CampoDestinos rotulo="Cco" valores={cco} aoMudar={marcar(setCco)} />
        </>
      )}
      <div className="npm-compor-linha">
        <label htmlFor={`npm-assunto-${embutido ? "r" : "n"}`}>Assunto</label>
        <input
          id={`npm-assunto-${embutido ? "r" : "n"}`}
          value={assunto}
          maxLength={300}
          onChange={(e) => marcar(setAssunto)(e.target.value)}
        />
      </div>
      <EditorTexto inicial={inicio.html} aoMudar={marcar(setHtml)} />
      {itens.length > 0 && (
        <ul className="npm-anexos" aria-label="Anexos" style={{ listStyle: "none", margin: 0, padding: "8px 14px" }}>
          {itens.map((i) => (
            <li key={i.chave} className="npm-anexo" style={i.erro ? { borderColor: "#b42318" } : undefined}>
              <span title={i.nome}>📎 {i.nome}</span>
              <small>{i.erro ? "falhou" : tamanhoLegivel(i.tamanho)}</small>
              {i.progresso < 1 && !i.erro && (
                <span className="npm-progresso" role="progressbar" aria-label={`Enviando ${i.nome}`} aria-valuenow={Math.round(i.progresso * 100)}>
                  <i style={{ width: `${Math.round(i.progresso * 100)}%` }} />
                </span>
              )}
              <button type="button" className="npm-bt" aria-label={`Tirar o anexo ${i.nome}`} onClick={() => tirar(i)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {erro && (
        <p className="npm-aviso erro" role="alert">
          {erro}
        </p>
      )}
      <div className="npm-compor-pe">
        <button type="submit" className="npm-bt primario" disabled={subindo || estado === "enviando"}>
          {estado === "enviando" ? "Enviando..." : "Enviar"}
        </button>
        <button type="button" className="npm-bt borda" onClick={() => arquivoRef.current?.click()} aria-label="Anexar arquivos">
          📎 Anexar
        </button>
        <input
          ref={arquivoRef}
          type="file"
          multiple
          hidden
          data-teste="anexar"
          onChange={(e) => {
            void anexar(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <small aria-live="polite">
          {tamanhoLegivel(total)} de {tamanhoLegivel(MAX_BYTES_ANEXOS)} · até {MAX_ANEXOS} arquivos
          {subindo ? " · enviando anexos..." : ""}
        </small>
        <small aria-live="polite" style={{ marginLeft: "auto" }}>
          {estado === "salvando" ? "Salvando rascunho..." : estado === "salvo" ? "Rascunho salvo" : ""}
        </small>
        <button type="button" className="npm-bt perigo" onClick={() => void descartar()} aria-label="Descartar">
          🗑 Descartar
        </button>
      </div>
    </form>
  );

  if (embutido) return corpo;
  return (
    <div className="npm-fundo" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="npm-janela" style={{ width: "min(900px, 96vw)" }}>
        <header>
          <h2 style={{ fontSize: 17 }}>{titulo}</h2>
          <button type="button" className="npm-bt" aria-label="Fechar (fica no Rascunhos)" onClick={aoFechar}>
            ✕
          </button>
        </header>
        {corpo}
      </div>
    </div>
  );
}
