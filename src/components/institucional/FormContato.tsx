"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { enviarContato } from "@/app/contato/actions";
import type { Grupo } from "@/lib/ajuda";
import { ASSUNTOS, CAMPO_ARMADILHA } from "@/lib/formulario-site";

// Formulario de Contato (24/12/2026). Ao escolher um assunto com perguntas na
// Central de ajuda, mostra essas perguntas antes do envio.
export function FormContato({ grupos }: { grupos: Grupo[] }) {
  const [assunto, setAssunto] = useState("");
  const [erro, setErro] = useState("");
  const [enviado, setEnviado] = useState(false);
  const [ocupado, iniciar] = useTransition();
  const inicio = useRef(0);
  // trava do 2o clique: o ref muda na hora, antes de o botao ficar desligado
  const enviando = useRef(false);
  const aviso = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inicio.current = Date.now();
  }, []);
  useEffect(() => {
    if (enviado || erro) aviso.current?.focus();
  }, [enviado, erro]);

  const escolhido = ASSUNTOS.find((a) => a.id === assunto);
  const grupo = escolhido?.grupoAjuda ? grupos.find((g) => g.id === escolhido.grupoAjuda) : undefined;

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando.current) return;
    const dados = new FormData(e.currentTarget);
    dados.set("inicio", String(inicio.current));
    setErro("");
    enviando.current = true;
    iniciar(async () => {
      try {
        const r = await enviarContato(dados);
        if (r.ok) setEnviado(true);
        else setErro(r.erro);
      } catch {
        setErro("Não conseguimos enviar agora. Tente de novo ou fale com a loja pelo WhatsApp.");
      } finally {
        enviando.current = false;
      }
    });
  }

  if (enviado) {
    return (
      <div className="form-site-ok" role="status" tabIndex={-1} ref={aviso}>
        <h2>Mensagem enviada</h2>
        <p>Obrigado! A equipe da Nuvem de Papel responde no seu e-mail em até 2 dias úteis.</p>
        <p>
          <Link href="/produtos">Ver os produtos</Link>
        </p>
      </div>
    );
  }

  return (
    <form className="form-site" onSubmit={enviar} aria-describedby="contato-obrig">
      <p id="contato-obrig" className="form-site-nota">Campos com * são obrigatórios.</p>
      <div className="form-site-linha">
        <label>
          Nome *
          <input name="nome" autoComplete="name" required minLength={3} maxLength={120} />
        </label>
        <label>
          E-mail *
          <input name="email" type="email" autoComplete="email" required maxLength={200} />
        </label>
      </div>
      <div className="form-site-linha">
        <label>
          Telefone ou WhatsApp
          <input name="telefone" type="tel" autoComplete="tel" inputMode="tel" maxLength={30} placeholder="(19) 99999-9999" />
        </label>
        <label>
          Assunto *
          <select name="assunto" required value={assunto} onChange={(e) => setAssunto(e.target.value)}>
            <option value="" disabled>
              Escolha o assunto
            </option>
            {ASSUNTOS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.rotulo}
              </option>
            ))}
          </select>
        </label>
      </div>

      {grupo && (
        <aside className="form-site-dicas" aria-labelledby="contato-dicas">
          <h3 id="contato-dicas">A resposta pode já estar aqui</h3>
          {grupo.itens.map((it) => (
            <details key={it.p} className="ajuda-item">
              <summary>{it.p}</summary>
              {it.r.map((t) => (
                <p key={t}>{t}</p>
              ))}
            </details>
          ))}
          <p>
            <Link href={`/ajuda#${grupo.id}`}>Ver tudo sobre {grupo.titulo} na Central de ajuda</Link>
          </p>
        </aside>
      )}

      {escolhido?.pedePedido && (
        <label>
          Número do pedido (se tiver)
          <input name="pedido" maxLength={40} />
        </label>
      )}
      <label>
        Mensagem *
        <textarea name="mensagem" required minLength={10} maxLength={4000} rows={6} />
      </label>
      <div className="form-site-armadilha" aria-hidden="true">
        <label>
          Não preencha este campo
          <input name={CAMPO_ARMADILHA} tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <p className="form-site-nota">Usamos os seus dados só para responder a esta mensagem.</p>
      {erro && (
        <div className="form-site-erro" role="alert" tabIndex={-1} ref={aviso}>
          {erro}
        </div>
      )}
      <button type="submit" className="form-site-enviar" disabled={ocupado}>
        {ocupado ? "Enviando..." : "Enviar mensagem"}
      </button>
    </form>
  );
}
