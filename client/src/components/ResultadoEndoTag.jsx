import { AlertOctagon } from 'lucide-react';
import { resultadoEndo, corResultado } from './endoLabels.js';

/** Outcome of a root-canal episode: color swatch (its chart group) + label; the target case also gets an icon. */
export default function ResultadoEndoTag({ resultado, curto }) {
  const r = resultadoEndo(resultado);
  if (!r) return null;
  return (
    <span className={`tag resultado-endo${r.alvo ? ' critical' : ''}`} title={r.label}>
      {r.alvo ? <AlertOctagon size={11} /> : <i style={{ background: corResultado(resultado) }} />}
      {curto ? r.curto : r.label}
    </span>
  );
}
