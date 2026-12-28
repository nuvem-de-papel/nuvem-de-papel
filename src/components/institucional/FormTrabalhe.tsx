"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { enviarCandidatura } from "@/app/trabalhe-conosco/actions";
import { AREAS, CAMPO_ARMADILHA, MAX_CURRICULO } from "@/lib/formulario-site";

// Trabalhe conosco (24/12/2026): dados, area de interesse e curriculo anexado.
export function FormTrabalhe() {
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

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando.current) return;
    const dados = new FormData(e.currentTarget);
    const arq = dados.get("curriculo");
    if (arq instanceof File && arq.size > MAX_CURRICULO) {
      setErro("O currículo pode ter até 3 MB.");
      return;
    }
    dados.set("inicio", String(inicio.current));
    setErro("");
    enviando.current = true;
    iniciar(async () => {
      try {
        const r = await enviarCandidatura(dados);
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
        <h2>Currículo enviado</h2>
        <p>Obrigado pelo interesse em trabalhar com a Nuvem de Papel!</p>
        <p>Se o seu perfil combinar com uma vaga, a equipe entra em contato pelo e-mail ou pelo telefone.</p>
      </div>
    );
  }

  return (
    <form className="form-site" onSubmit={enviar} aria-describedby="trabalhe-obrig">
      <p id="trabalhe-obrig" className="form-site-nota">Campos com * são obrigatórios.</p>
      <div className="form-site-linha">
        <label>
          Nome completo *
          <input name="nome" autoComplete="name" required minLength={3} maxLength={120} />
        </label>
        <label>
          E-mail *
          <input name="email" type="email" autoComplete="email" required maxLength={200} />
        </label>
      </div>
      <div className="form-site-linha">
        <label>
          Telefone ou WhatsApp *
          <input name="telefone" type="tel" autoComplete="tel" inputMode="tel" required maxLength={30} placeholder="(19) 99999-9999" />
        </label>
        <label>
          Cidade *
          <input name="cidade" autoComplete="address-level2" required maxLength={80} />
        </label>
      </div>
      <label>
        Área de interesse *
        <select name="area" required defaultValue="">
          <option value="" disabled>
            Escolha a área
          </option>
          {AREAS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </label>
      <label>
        Conte um pouco sobre você
        <textarea name="mensagem" maxLength={4000} rows={5} />
      </label>
      <label>
        Currículo (PDF ou Word, até 3 MB) *
        <input
          name="curriculo"
          type="file"
          required
          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        />
      </label>
      <label className="form-site-aceite">
        <input name="aceite" type="checkbox" value="sim" required />
        <span>
          Autorizo a Nuvem de Papel a guardar o meu currículo por até 12 meses, só para processos seletivos. *
        </span>
      </label>
      <div className="form-site-armadilha" aria-hidden="true">
        <label>
          Não preencha este campo
          <input name={CAMPO_ARMADILHA} tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {erro && (
        <div className="form-site-erro" role="alert" tabIndex={-1} ref={aviso}>
          {erro}
        </div>
      )}
      <button type="submit" className="form-site-enviar" disabled={ocupado}>
        {ocupado ? "Enviando..." : "Enviar currículo"}
      </button>
    </form>
  );
}
