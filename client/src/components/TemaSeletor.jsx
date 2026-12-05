import { useState } from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';

// The choice is applied before React loads by the inline script in index.html (same key).
const CHAVE = 'kimera-tema';
const OPCOES = [
  { valor: 'light', rotulo: 'Claro', icone: Sun },
  { valor: 'dark', rotulo: 'Escuro', icone: Moon },
  { valor: 'auto', rotulo: 'Auto', icone: Monitor },
];

function lerTema() {
  try { return localStorage.getItem(CHAVE) || 'auto'; } catch { return 'auto'; }
}

export function aplicarTema(tema) {
  const raiz = document.documentElement;
  if (tema === 'light' || tema === 'dark') raiz.dataset.theme = tema;
  else delete raiz.dataset.theme;
}

export default function TemaSeletor() {
  const [tema, setTema] = useState(lerTema);

  function escolher(valor) {
    setTema(valor);
    aplicarTema(valor);
    try { localStorage.setItem(CHAVE, valor); } catch { /* private window: keep for this session only */ }
  }

  return (
    <div className="tema-seletor" role="radiogroup" aria-label="Tema">
      {OPCOES.map(({ valor, rotulo, icone: Icone }) => (
        <button
          key={valor}
          type="button"
          role="radio"
          aria-checked={tema === valor}
          className={tema === valor ? 'active' : ''}
          onClick={() => escolher(valor)}
          title={`Tema ${rotulo.toLowerCase()}`}
        >
          <Icone size={12} aria-hidden="true" /><span className="tema-texto">{rotulo}</span>
        </button>
      ))}
    </div>
  );
}
