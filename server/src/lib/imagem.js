// What a file really is, from its first bytes (the name and the browser's
// type are not trusted): JPEG, PNG or PDF, plus the size of an image.

/** Width and height of a PNG or JPEG, or null if it is neither. */
export function dimensoesDaImagem(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { tipo: 'image/png', largura: buf.readUInt32BE(16), altura: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marca = buf[i + 1];
      const tamanho = buf.readUInt16BE(i + 2);
      if (marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca)) {
        return { tipo: 'image/jpeg', altura: buf.readUInt16BE(i + 5), largura: buf.readUInt16BE(i + 7) };
      }
      i += 2 + tamanho;
    }
  }
  return null;
}

export const ehPdf = (buf) => buf.length > 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-';

/** { tipo, largura, altura } of an accepted file (JPEG, PNG, PDF), or null. */
export function tipoDoArquivo(buf) {
  if (!buf?.length) return null;
  const img = dimensoesDaImagem(buf);
  if (img?.largura && img?.altura) return img;
  if (ehPdf(buf)) return { tipo: 'application/pdf', largura: null, altura: null };
  return null;
}
