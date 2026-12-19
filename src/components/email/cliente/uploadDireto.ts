// Sobe um arquivo direto para o Storage do Supabase pelo link de envio
// assinado (criado no servidor por prepararUploads). Não passa pela Vercel,
// então o limite é o do e-mail (25 MB), não os 4,5 MB da função.
// Mesmo formato do storage-js (uploadToSignedUrl), mas com XHR para ter
// a barra de progresso.

export function subirArquivo(
  url: string,
  arquivo: File,
  aoProgredir: (fracao: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    const chave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (chave) xhr.setRequestHeader("apikey", chave);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) aoProgredir(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        aoProgredir(1);
        resolve();
      } else {
        reject(new Error(`Falha ao subir ${arquivo.name} (${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error(`Falha de rede ao subir ${arquivo.name}.`));
    const corpo = new FormData();
    corpo.append("cacheControl", "3600");
    corpo.append("", arquivo);
    xhr.send(corpo);
  });
}
