// Gerador de .zip mínimo (18/12/2026), sem dependência nova: método STORE
// (sem compressão), nomes em UTF-8 (bit 11) e CRC-32. Serve para o botão
// "Baixar todos" da Caixa de e-mail, que monta o arquivo no navegador.
// Limite do formato sem ZIP64: até 65.535 arquivos e 4 GB, muito acima do
// que um e-mail carrega.

export type ArquivoZip = { nome: string; dados: Uint8Array };

let tabelaCrc: Uint32Array | null = null;

function tabela(): Uint32Array {
  if (tabelaCrc) return tabelaCrc;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  tabelaCrc = t;
  return t;
}

export function crc32(dados: Uint8Array): number {
  const t = tabela();
  let c = 0xffffffff;
  for (let i = 0; i < dados.length; i++) c = t[(c ^ dados[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Nomes repetidos ganham " (2)", " (3)" antes da extensão: o zip aceitaria
// nomes iguais, mas o Windows só extrai um deles.
export function nomesUnicos(nomes: string[]): string[] {
  const usados = new Set<string>();
  return nomes.map((bruto) => {
    const limpo = (bruto || "anexo").split(/[\\/]/).pop() || "anexo";
    let nome = limpo;
    let n = 2;
    while (usados.has(nome.toLowerCase())) {
      const ponto = limpo.lastIndexOf(".");
      nome =
        ponto > 0 ? `${limpo.slice(0, ponto)} (${n})${limpo.slice(ponto)}` : `${limpo} (${n})`;
      n++;
    }
    usados.add(nome.toLowerCase());
    return nome;
  });
}

function dataDos(d: Date): { hora: number; dia: number } {
  const ano = Math.max(1980, d.getFullYear());
  return {
    hora: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    dia: ((ano - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function criarZip(arquivos: ArquivoZip[], quando: Date = new Date()) {
  const enc = new TextEncoder();
  const { hora, dia } = dataDos(quando);
  const nomes = nomesUnicos(arquivos.map((a) => a.nome));
  const partes: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let deslocamento = 0;

  arquivos.forEach((arq, i) => {
    const nome = enc.encode(nomes[i]);
    const crc = crc32(arq.dados);
    const tam = arq.dados.length;

    const local = new Uint8Array(30 + nome.length);
    const vl = new DataView(local.buffer);
    vl.setUint32(0, 0x04034b50, true);
    vl.setUint16(4, 20, true); // versão mínima
    vl.setUint16(6, 0x0800, true); // nome em UTF-8
    vl.setUint16(8, 0, true); // STORE
    vl.setUint16(10, hora, true);
    vl.setUint16(12, dia, true);
    vl.setUint32(14, crc, true);
    vl.setUint32(18, tam, true);
    vl.setUint32(22, tam, true);
    vl.setUint16(26, nome.length, true);
    vl.setUint16(28, 0, true);
    local.set(nome, 30);
    partes.push(local, arq.dados);

    const cab = new Uint8Array(46 + nome.length);
    const vc = new DataView(cab.buffer);
    vc.setUint32(0, 0x02014b50, true);
    vc.setUint16(4, 20, true);
    vc.setUint16(6, 20, true);
    vc.setUint16(8, 0x0800, true);
    vc.setUint16(10, 0, true);
    vc.setUint16(12, hora, true);
    vc.setUint16(14, dia, true);
    vc.setUint32(16, crc, true);
    vc.setUint32(20, tam, true);
    vc.setUint32(24, tam, true);
    vc.setUint16(28, nome.length, true);
    vc.setUint32(42, deslocamento, true);
    cab.set(nome, 46);
    central.push(cab);

    deslocamento += local.length + tam;
  });

  const tamCentral = central.reduce((s, c) => s + c.length, 0);
  const fim = new Uint8Array(22);
  const vf = new DataView(fim.buffer);
  vf.setUint32(0, 0x06054b50, true);
  vf.setUint16(8, arquivos.length, true);
  vf.setUint16(10, arquivos.length, true);
  vf.setUint32(12, tamCentral, true);
  vf.setUint32(16, deslocamento, true);

  const total = deslocamento + tamCentral + fim.length;
  const saida = new Uint8Array(total);
  let pos = 0;
  for (const p of [...partes, ...central, fim]) {
    saida.set(p, pos);
    pos += p.length;
  }
  return saida;
}
