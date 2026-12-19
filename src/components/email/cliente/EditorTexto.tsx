"use client";

import { useEffect } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TextAlign } from "@tiptap/extension-text-align";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { Placeholder } from "@tiptap/extensions";

// Editor do corpo do e-mail (19/12/2026): fonte, tamanho, negrito, itálico,
// sublinhado, tachado, cor, alinhamento, listas, recuo, citação, link e
// limpar formatação. Sai HTML simples (o que Gmail/Outlook entendem).

const FONTES = [
  { nome: "Padrão", valor: "" },
  { nome: "Open Sans", valor: "Open Sans, Arial, sans-serif" },
  { nome: "Poppins", valor: "Poppins, Arial, sans-serif" },
  { nome: "Arial", valor: "Arial, sans-serif" },
  { nome: "Georgia", valor: "Georgia, serif" },
  { nome: "Courier", valor: "Courier New, monospace" },
];
const TAMANHOS = ["", "12px", "14px", "16px", "18px", "24px", "32px"];
const ESTADO_INICIAL = {
  negrito: false,
  italico: false,
  sublinhado: false,
  tachado: false,
  marcadores: false,
  numerada: false,
  citacao: false,
  link: false,
  esquerda: false,
  centro: false,
  direita: false,
  justificado: false,
  fonte: "",
  tamanho: "",
  cor: "#100d0d",
};

export function EditorTexto({
  inicial,
  aoMudar,
  aoPronto,
  rotulo = "Texto da mensagem",
}: {
  inicial: string;
  aoMudar: (html: string) => void;
  aoPronto?: (editor: Editor) => void;
  rotulo?: string;
}) {
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      }),
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      TextAlign.configure({ types: ["paragraph"] }),
      Placeholder.configure({ placeholder: "Escreva sua mensagem..." }),
    ],
    content: inicial,
    editorProps: { attributes: { "aria-label": rotulo, role: "textbox", "aria-multiline": "true" } },
    onUpdate: ({ editor: e }) => aoMudar(e.getHTML()),
  });

  useEffect(() => {
    if (editor && aoPronto) aoPronto(editor);
  }, [editor, aoPronto]);

  const estado = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            negrito: e.isActive("bold"),
            italico: e.isActive("italic"),
            sublinhado: e.isActive("underline"),
            tachado: e.isActive("strike"),
            marcadores: e.isActive("bulletList"),
            numerada: e.isActive("orderedList"),
            citacao: e.isActive("blockquote"),
            link: e.isActive("link"),
            esquerda: e.isActive({ textAlign: "left" }),
            centro: e.isActive({ textAlign: "center" }),
            direita: e.isActive({ textAlign: "right" }),
            justificado: e.isActive({ textAlign: "justify" }),
            fonte: (e.getAttributes("textStyle").fontFamily as string) || "",
            tamanho: (e.getAttributes("textStyle").fontSize as string) || "",
            cor: (e.getAttributes("textStyle").color as string) || "#100d0d",
          }
        : null,
  });

  // O useEditorState guarda o 1º retrato (ainda sem editor) até a primeira
  // transação: sem este padrão a barra e o texto nunca apareciam.
  if (!editor) return <div className="npm-editor" style={{ minHeight: 220 }} />;
  const est = estado ?? ESTADO_INICIAL;
  const c = () => editor.chain().focus();
  const bt = (titulo: string, ativo: boolean | undefined, acao: () => void, conteudo: React.ReactNode) => (
    <button type="button" title={titulo} aria-label={titulo} aria-pressed={ativo ?? undefined} onClick={acao}>
      {conteudo}
    </button>
  );

  function link() {
    const atual = editor!.getAttributes("link").href as string | undefined;
    const url = window.prompt("Endereço do link (deixe vazio para tirar):", atual ?? "https://");
    if (url === null) return;
    if (!url.trim()) c().unsetLink().run();
    else if (/^(https?:|mailto:)/i.test(url.trim())) c().setLink({ href: url.trim() }).run();
  }

  return (
    <div className="npm-editor">
      <div className="npm-ferramentas" role="toolbar" aria-label="Formatação do texto">
        <select
          aria-label="Fonte"
          value={est.fonte}
          onChange={(e) => (e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run())}
        >
          {FONTES.map((f) => (
            <option key={f.nome} value={f.valor}>
              {f.nome}
            </option>
          ))}
        </select>
        <select
          aria-label="Tamanho da letra"
          value={est.tamanho}
          onChange={(e) => (e.target.value ? c().setFontSize(e.target.value).run() : c().unsetFontSize().run())}
        >
          {TAMANHOS.map((t) => (
            <option key={t} value={t}>
              {t ? t.replace("px", "") : "Tamanho"}
            </option>
          ))}
        </select>
        {bt("Negrito", est.negrito, () => c().toggleBold().run(), <b>B</b>)}
        {bt("Itálico", est.italico, () => c().toggleItalic().run(), <i>I</i>)}
        {bt("Sublinhado", est.sublinhado, () => c().toggleUnderline().run(), <u>U</u>)}
        {bt("Tachado", est.tachado, () => c().toggleStrike().run(), <s>S</s>)}
        <input
          type="color"
          aria-label="Cor da letra"
          title="Cor da letra"
          value={/^#[0-9a-f]{6}$/i.test(est.cor) ? est.cor : "#100d0d"}
          onChange={(e) => c().setColor(e.target.value).run()}
        />
        {bt("Alinhar à esquerda", est.esquerda, () => c().setTextAlign("left").run(), "⯇")}
        {bt("Centralizar", est.centro, () => c().setTextAlign("center").run(), "≡")}
        {bt("Alinhar à direita", est.direita, () => c().setTextAlign("right").run(), "⯈")}
        {bt("Justificar", est.justificado, () => c().setTextAlign("justify").run(), "☰")}
        {bt("Lista com marcadores", est.marcadores, () => c().toggleBulletList().run(), "•")}
        {bt("Lista numerada", est.numerada, () => c().toggleOrderedList().run(), "1.")}
        {bt("Aumentar recuo", undefined, () => c().sinkListItem("listItem").run(), "→")}
        {bt("Diminuir recuo", undefined, () => c().liftListItem("listItem").run(), "←")}
        {bt("Citação", est.citacao, () => c().toggleBlockquote().run(), "❝")}
        {bt("Link", est.link, link, "🔗")}
        {bt("Limpar formatação", undefined, () => c().unsetAllMarks().clearNodes().unsetTextAlign().run(), "⌫")}
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
