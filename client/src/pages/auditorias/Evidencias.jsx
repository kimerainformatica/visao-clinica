import { useCallback, useRef, useState } from 'react';
import { Camera, FileText, Loader2, X } from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';

// Evidence of an audit (server: services/auditoriaEvidencias.js): photos of a
// non-conforming item, or of the audit as a whole (proof it was done in the
// sector). Photos are reduced here, on the device, before going up: phones
// take 4–12 MB pictures and the sector's network is often weak.

const LADO_MAXIMO = 1600;
const LADO_MINIATURA = 360;

async function paraJpeg(bitmap, lado, qualidade) {
  const escala = Math.min(1, lado / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error('Não foi possível preparar a foto'))), 'image/jpeg', qualidade));
}

/** A photo becomes a reduced JPEG plus a thumbnail; a PDF goes as it is. */
export async function prepararArquivo(arquivo) {
  if (arquivo.type === 'application/pdf' || /\.pdf$/i.test(arquivo.name)) {
    if (arquivo.size > 10 * 1024 * 1024) throw new Error(`${arquivo.name}: o PDF deve ter até 10 MB`);
    return { arquivo };
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`${arquivo.name}: formato de foto não aceito. Use JPG ou PNG (no iPhone, a câmera do navegador já envia em JPG).`);
  }
  try {
    const foto = await paraJpeg(bitmap, LADO_MAXIMO, 0.82);
    const miniatura = await paraJpeg(bitmap, LADO_MINIATURA, 0.7);
    const nome = `${arquivo.name.replace(/\.[^.]+$/, '') || 'foto'}.jpg`;
    return { arquivo: new File([foto], nome, { type: 'image/jpeg' }), miniatura };
  } finally {
    bitmap.close?.();
  }
}

/** The audit's evidence list and its actions (send, caption, remove). */
export function useEvidencias(auditoriaId) {
  const toast = useToast();
  const [lista, setLista] = useState([]);
  const [enviando, setEnviando] = useState(null); // { chave, feitos, total }

  const enviar = useCallback(async (arquivos, chave = null) => {
    const fila = [...arquivos];
    if (!fila.length) return;
    let feitos = 0;
    for (const original of fila) {
      setEnviando({ chave, feitos, total: fila.length });
      try {
        const pronto = await prepararArquivo(original);
        const nova = await api.auditorias.evidencias.enviar(auditoriaId, { ...pronto, chave });
        setLista((l) => [...l, nova]);
        feitos++;
      } catch (e) {
        toast.error(e.semRede ? 'Sem conexão: as evidências só são anexadas com a rede. Tente de novo quando ela voltar.' : e.message);
        if (e.semRede) break;
      }
    }
    setEnviando(null);
    if (feitos) toast.success(feitos === 1 ? 'Evidência anexada.' : `${feitos} evidências anexadas.`);
  }, [auditoriaId, toast]);

  const legendar = useCallback(async (evidencia, legenda) => {
    try {
      const nova = await api.auditorias.evidencias.atualizar(auditoriaId, evidencia.id, { legenda });
      setLista((l) => l.map((e) => (e.id === nova.id ? nova : e)));
    } catch (e) {
      toast.error(e.message);
    }
  }, [auditoriaId, toast]);

  const remover = useCallback(async (evidencia) => {
    if (!window.confirm(`Remover a evidência "${evidencia.legenda || evidencia.nome_arquivo}"?`)) return;
    try {
      await api.auditorias.evidencias.remover(auditoriaId, evidencia.id);
      setLista((l) => l.filter((e) => e.id !== evidencia.id));
    } catch (e) {
      toast.error(e.message);
    }
  }, [auditoriaId, toast]);

  return { lista, setLista, enviar, legendar, remover, enviando };
}

/** "Anexar" button: on a phone it offers the camera; several files at once. */
export function BotaoEvidencia({ onArquivos, rotulo = 'Evidência', desabilitado, motivo, ocupado, destaque = false }) {
  const entrada = useRef(null);
  return (
    <>
      <input ref={entrada} type="file" accept="image/*,application/pdf" multiple hidden
        onChange={(e) => { onArquivos(e.target.files); e.target.value = ''; }} />
      <button type="button" className={`aud-ev-botao${destaque ? ' destaque' : ''}`} disabled={desabilitado || ocupado}
        title={desabilitado && motivo ? motivo : 'Anexar foto ou PDF (no celular, abre a câmera)'} onClick={() => entrada.current?.click()}>
        {ocupado ? <Loader2 size={13} className="girando" /> : <Camera size={13} />} {rotulo}
      </button>
    </>
  );
}

function Legenda({ evidencia, onSalvar }) {
  const [texto, setTexto] = useState(evidencia.legenda ?? '');
  return (
    <input className="aud-ev-legenda" value={texto} maxLength={300} placeholder="Legenda (o que a foto mostra)"
      aria-label={`Legenda de ${evidencia.nome_arquivo}`}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => { if (texto.trim() !== (evidencia.legenda ?? '')) onSalvar(evidencia, texto.trim()); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
}

/** Thumbnails of evidence; click opens the full file in a new tab. */
export function GaleriaEvidencias({ itens, editavel, onLegenda, onRemover }) {
  if (!itens.length) return null;
  return (
    <ul className="aud-ev-galeria">
      {itens.map((e) => (
        <li key={e.id}>
          <a href={api.auditorias.evidencias.url(e.id)} target="_blank" rel="noreferrer" title={`Abrir ${e.nome_arquivo}`}>
            {e.imagem
              ? <img src={api.auditorias.evidencias.url(e.id, true)} alt={e.legenda || e.nome_arquivo} loading="lazy" />
              : <span className="aud-ev-pdf"><FileText size={26} /><small>PDF</small></span>}
          </a>
          {editavel
            ? <Legenda evidencia={e} onSalvar={onLegenda} />
            : <span className="aud-ev-legenda-lida">{e.legenda || e.nome_arquivo}</span>}
          {editavel && (
            <button type="button" className="aud-ev-remover" aria-label={`Remover ${e.legenda || e.nome_arquivo}`} title="Remover" onClick={() => onRemover(e)}>
              <X size={13} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
