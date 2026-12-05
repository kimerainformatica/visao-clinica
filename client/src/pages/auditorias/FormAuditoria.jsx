import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Camera, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Eye, Lock, LockOpen, Printer, Trash2, Loader2, WifiOff,
} from 'lucide-react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { formatarDataHora } from '../../components/labels.js';
import { Conformidade, StatusAuditoria, InfoDocumento } from './comum.jsx';
import {
  pendenteVazio, mesclarPendentes, aplicarPendente, contarAlteracoes, ehFalhaDeRede,
  lerPendente, gravarPendente, lerCopia, gravarCopia,
} from './offline.js';
import { useEvidencias, BotaoEvidencia, GaleriaEvidencias } from './Evidencias.jsx';

const ATRASO_SALVAR_MS = 900;
const INTERVALO_RECONEXAO_MS = 10000;

/**
 * Progress of one matriz row counted on the device, so it stays right while
 * offline (the server's summary only refreshes after a save gets through).
 */
function contarLinha(modelo, respostas, linhaId) {
  const porValor = Object.fromEntries(modelo.opcoes.map((o) => [o.valor, o.conforme]));
  const c = { total: 0, respondidos: 0, naoConformes: 0, condutasPendentes: 0 };
  for (const g of modelo.grupos) {
    let temNc = false;
    for (const col of g.colunas) {
      c.total++;
      const v = respostas[`${linhaId}.${g.id}.${col.id}`]?.valor;
      if (!v) continue;
      c.respondidos++;
      if (porValor[v] === false) { c.naoConformes++; temNc = true; }
    }
    if (g.conduta && temNc && !respostas[`${linhaId}.${g.id}.conduta`]?.valor) c.condutasPendentes++;
  }
  return c;
}

const classeOpcao = (o) => (o.conforme === true ? 'ok' : o.conforme === false ? 'nok' : 'na');

/** C / NC / NA buttons for one point (the scale of every template). */
function Resposta({ opcoes, valor, onChange, desabilitado, rotulo }) {
  return (
    <div className="resp-grupo" role="radiogroup" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button
          key={o.valor}
          type="button"
          role="radio"
          aria-checked={valor === o.valor}
          title={o.rotulo}
          disabled={desabilitado}
          className={`resp-btn ${classeOpcao(o)}${valor === o.valor ? ' sel' : ''}`}
          onClick={() => onChange(valor === o.valor ? null : o.valor)}
        >
          {o.sigla}
        </button>
      ))}
    </div>
  );
}

function Campo({ campo, valor, onChange, desabilitado }) {
  const comum = { id: `campo-${campo.id}`, value: valor ?? '', disabled: desabilitado, onChange: (e) => onChange(e.target.value) };
  let entrada;
  if (campo.tipo === 'data') entrada = <input type="date" {...comum} />;
  else if (campo.tipo === 'mes') entrada = <input type="month" {...comum} />;
  else if (campo.tipo === 'hora') entrada = <input type="time" {...comum} />;
  else if (campo.tipo === 'texto_longo') entrada = <textarea rows={4} {...comum} />;
  else if (campo.tipo === 'opcao') {
    entrada = (
      <div className="segmented" role="group" aria-label={campo.rotulo}>
        {campo.opcoes.map((o) => (
          <button key={o.valor} type="button" disabled={desabilitado} className={valor === o.valor ? 'active' : ''} onClick={() => onChange(o.valor)}>{o.rotulo}</button>
        ))}
      </div>
    );
  } else entrada = <input type="text" maxLength={200} {...comum} />;
  return (
    <div className="form-row">
      <label htmlFor={`campo-${campo.id}`} className={campo.obrigatorio ? 'field-required' : ''}>{campo.rotulo}</label>
      {entrada}
    </div>
  );
}

/**
 * Evidence of one item: the button shows for a non-conforming item (or one that
 * already has evidence), the photos below it.
 */
function EvidenciasDoItem({ chave, nc, ev, desabilitado }) {
  const itens = ev.lista.filter((e) => e.chave === chave);
  const podeAnexar = !desabilitado && (nc || itens.length > 0);
  if (!podeAnexar && !itens.length) return null;
  const ocupado = ev.enviando?.chave === chave;
  return (
    <div className="aud-ev-item">
      {podeAnexar && (
        <BotaoEvidencia rotulo={itens.length ? 'Mais evidência' : 'Anexar evidência'} destaque={nc && !itens.length}
          onArquivos={(f) => ev.enviar(f, chave)} desabilitado={!ev.podeAnexar} motivo={ev.motivo} ocupado={ocupado} />
      )}
      {ocupado && <small className="muted">Enviando {ev.enviando.feitos + 1} de {ev.enviando.total}…</small>}
      <GaleriaEvidencias itens={itens} editavel={!desabilitado && ev.podeAnexar} onLegenda={ev.legendar} onRemover={ev.remover} />
    </div>
  );
}

function Checklist({ modelo, respostas, resumo, definir, desabilitado, ev }) {
  return modelo.secoes.map((s) => {
    const rs = resumo.secoes.find((x) => x.id === s.id);
    const positiva = modelo.opcoes.find((o) => o.conforme === true);
    const vazios = s.itens.filter((i) => !respostas[i.id]?.valor);
    return (
      <section key={s.id} className="card aud-secao">
        <div className="aud-secao-topo">
          <h3>{s.titulo}</h3>
          <span className="muted" style={{ fontSize: 12 }}>{s.itens.length - vazios.length}/{s.itens.length}</span>
          <span style={{ marginLeft: 'auto' }}>Consolidado <Conformidade valor={rs?.conformidade ?? null} /></span>
        </div>
        {!desabilitado && vazios.length > 0 && (
          <button type="button" className="ghost aud-marcar-todos" onClick={() => vazios.forEach((i) => definir(i.id, { valor: positiva.valor }))}>
            Marcar os {vazios.length} sem resposta como “{positiva.rotulo}”
          </button>
        )}
        <ol className="aud-itens">
          {s.itens.map((i) => {
            const r = respostas[i.id] ?? {};
            const nc = modelo.opcoes.find((o) => o.valor === r.valor)?.conforme === false;
            return (
              <li key={i.id} className={`aud-item${nc ? ' nc' : ''}${r.valor ? '' : ' vazio'}`}>
                <span className="aud-item-texto">{i.texto}</span>
                <Resposta opcoes={modelo.opcoes} valor={r.valor ?? null} desabilitado={desabilitado} rotulo={i.texto}
                  onChange={(v) => definir(i.id, { ...r, valor: v })} />
                {modelo.observacaoPorItem && (desabilitado ? (r.obs ? <p className="aud-obs-lida">{r.obs}</p> : null) : (
                  <input className="aud-obs" placeholder={nc ? 'Observação (o que está fora do padrão?)' : 'Observação'} maxLength={500}
                    value={r.obs ?? ''} onChange={(e) => definir(i.id, { ...r, obs: e.target.value })} aria-label={`Observação: ${i.texto}`} />
                ))}
                <EvidenciasDoItem chave={i.id} nc={nc} ev={ev} desabilitado={desabilitado} />
              </li>
            );
          })}
        </ol>
      </section>
    );
  });
}

/** Biossegurança: one consultório at a time, with the list of all of them on the side. */
function Matriz({ modelo, respostas, resumo, definir, definirVarios, desabilitado, ev }) {
  const [linhaId, setLinhaId] = useState(modelo.linhas.itens[0].id);
  const indice = modelo.linhas.itens.findIndex((l) => l.id === linhaId);
  const linha = modelo.linhas.itens[indice];
  const rl = resumo.linhas.find((l) => l.id === linhaId);
  const cl = contarLinha(modelo, respostas, linhaId);
  const porValor = Object.fromEntries(modelo.opcoes.map((o) => [o.valor, o.conforme]));

  function preencherLinha(valor) {
    const novos = {};
    for (const g of modelo.grupos) {
      for (const c of g.colunas) {
        const chave = `${linhaId}.${g.id}.${c.id}`;
        if (!respostas[chave]?.valor) novos[chave] = { valor };
      }
    }
    definirVarios(novos);
  }

  return (
    <div className="aud-matriz">
      <nav className="card aud-linhas" aria-label={modelo.linhas.rotulo}>
        {modelo.linhas.itens.map((l) => {
          const r = contarLinha(modelo, respostas, l.id);
          const estado = !r.respondidos ? 'vazio' : r.condutasPendentes ? 'pendente' : r.naoConformes ? 'nc' : r.respondidos === r.total ? 'ok' : 'parcial';
          return (
            <button key={l.id} type="button" className={`aud-linha ${estado}${l.id === linhaId ? ' sel' : ''}`} onClick={() => setLinhaId(l.id)}>
              <b>{l.id}</b>
              <small>{r.respondidos}/{r.total}</small>
              {r.naoConformes > 0 && <em>{r.naoConformes} NC</em>}
            </button>
          );
        })}
      </nav>

      <div className="card aud-linha-painel">
        <div className="aud-secao-topo">
          <h3>{linha.rotulo}</h3>
          <span className="muted" style={{ fontSize: 12 }}>{cl.respondidos}/{cl.total}</span>
          <span style={{ marginLeft: 'auto' }}>Consolidado <Conformidade valor={rl?.conformidade ?? null} /></span>
        </div>
        {!desabilitado && (
          <div className="aud-linha-acoes">
            <button type="button" className="secondary" onClick={() => preencherLinha('c')}>Restante conforme</button>
            <button type="button" className="secondary" onClick={() => preencherLinha('na')}>Restante não se aplica</button>
          </div>
        )}

        {modelo.grupos.map((g) => {
          const temNc = g.colunas.some((c) => porValor[respostas[`${linhaId}.${g.id}.${c.id}`]?.valor] === false);
          const chaveConduta = `${linhaId}.${g.id}.conduta`;
          const conduta = respostas[chaveConduta]?.valor ?? null;
          return (
            <div key={g.id} className={`aud-grupo${temNc ? ' nc' : ''}`}>
              <div className="aud-grupo-titulo">{g.titulo}</div>
              {g.colunas.map((c) => {
                const chave = `${linhaId}.${g.id}.${c.id}`;
                return (
                  <div key={c.id} className="aud-grupo-linha">
                    <span>{c.rotulo}</span>
                    <Resposta opcoes={modelo.opcoes} valor={respostas[chave]?.valor ?? null} desabilitado={desabilitado}
                      rotulo={`${g.titulo}: ${c.rotulo}`} onChange={(v) => definir(chave, { valor: v })} />
                    <EvidenciasDoItem chave={chave} nc={porValor[respostas[chave]?.valor] === false} ev={ev} desabilitado={desabilitado} />
                  </div>
                );
              })}
              {g.conduta && (temNc || conduta) && (
                <div className={`aud-conduta${temNc && !conduta ? ' falta' : ''}`}>
                  <span>Conduta</span>
                  <div className="segmented segmented-sm" role="group" aria-label={`Conduta: ${g.titulo}`}>
                    {modelo.conduta.opcoes.map((o) => (
                      <button key={o.valor} type="button" disabled={desabilitado} className={conduta === o.valor ? 'active' : ''}
                        onClick={() => definir(chaveConduta, { valor: conduta === o.valor ? null : o.valor })}>
                        {o.valor} · {o.rotulo}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        <div className="aud-linha-nav">
          <button type="button" className="secondary" disabled={indice === 0} onClick={() => setLinhaId(modelo.linhas.itens[indice - 1].id)}>
            <ChevronLeft size={14} /> Anterior
          </button>
          <button type="button" className="secondary" disabled={indice === modelo.linhas.itens.length - 1} onClick={() => setLinhaId(modelo.linhas.itens[indice + 1].id)}>
            Próximo <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function FormAuditoria({ admin }) {
  const { id } = useParams();
  const toast = useToast();
  const navigate = useNavigate();
  const [aud, setAud] = useState(null);
  const [erro, setErro] = useState(null);
  const [form, setForm] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [salvoEm, setSalvoEm] = useState(null);
  const [acao, setAcao] = useState(null);
  const [semRede, setSemRede] = useState(false);
  const [guardadas, setGuardadas] = useState(0);
  const sujo = useRef(false);
  const emEnvio = useRef(false);
  const semRedeRef = useRef(false);
  // Changes not yet accepted by the server; mirrored in this device's storage.
  const pendente = useRef(pendenteVazio());
  const armazenou = useRef(true);
  const formRef = useRef(null);
  formRef.current = form;
  const evidencias = useEvidencias(id);

  const atualizarPendente = useCallback((p) => {
    pendente.current = p;
    armazenou.current = gravarPendente(id, p);
    setGuardadas(contarAlteracoes(p));
  }, [id]);

  const marcarSemRede = useCallback((valor) => {
    if (semRedeRef.current === valor) return;
    semRedeRef.current = valor;
    setSemRede(valor);
  }, []);

  useEffect(() => {
    let ativo = true;
    pendente.current = pendenteVazio();
    function abrir(a, daCopia) {
      let f = { campos: a.campos, respostas: a.respostas };
      const guardado = lerPendente(id);
      if (guardado) {
        if (a.podeEditar) {
          atualizarPendente(guardado);
          f = aplicarPendente(f, guardado);
          sujo.current = true;
          if (!daCopia) toast.info('Havia marcações guardadas neste aparelho: elas foram recuperadas e estão sendo enviadas.');
        } else {
          atualizarPendente(pendenteVazio());
          toast.info(a.status === 'rascunho'
            ? 'As marcações guardadas neste aparelho foram descartadas: seu usuário só consulta esta auditoria.'
            : 'As marcações guardadas neste aparelho foram descartadas: a auditoria já foi concluída.');
        }
      }
      setAud(a);
      setForm(f);
      evidencias.setLista(a.evidencias ?? []);
    }
    api.auditorias.obter(id)
      .then((a) => { if (!ativo) return; gravarCopia(id, a); abrir(a, false); })
      .catch((e) => {
        if (!ativo) return;
        const copia = ehFalhaDeRede(e) ? lerCopia(id) : null;
        if (copia) { marcarSemRede(true); abrir(copia, true); } else setErro(e.message);
      });
    return () => { ativo = false; };
  }, [id]);

  // Sends the whole form. The server answers with the recomputed summary; the
  // form keeps the local state so typing during a save is never overwritten.
  // Without network the changes stay stored on the device and go later.
  const salvar = useCallback(async () => {
    if (!sujo.current || !formRef.current || emEnvio.current) return;
    sujo.current = false;
    emEnvio.current = true;
    const enviando = pendente.current;
    pendente.current = pendenteVazio();
    setSalvando(true);
    try {
      // Only what changed here goes: the server applies it over what is stored,
      // so two people on the same audit keep each other's answers.
      const a = await api.auditorias.salvar(id, { alteracoes: enviando });
      setAud(a);
      // Answers given meanwhile on another device show up; what was typed during the save stays on top.
      setForm(aplicarPendente({ campos: a.campos, respostas: a.respostas }, pendente.current));
      gravarCopia(id, a);
      setSalvoEm(new Date());
      atualizarPendente(pendente.current);
      if (semRedeRef.current) {
        marcarSemRede(false);
        toast.success('Conexão de volta: as marcações feitas sem rede foram enviadas.');
      }
      // A mark made while this save was on its way found the save busy and was
      // skipped: send it now instead of waiting for the next change.
      if (sujo.current) setTimeout(salvar, ATRASO_SALVAR_MS);
    } catch (e) {
      // Changes made while this request was out are newer: they win.
      atualizarPendente(mesclarPendentes(enviando, pendente.current));
      sujo.current = true;
      if (ehFalhaDeRede(e)) marcarSemRede(true);
      else toast.error(e.message);
    } finally {
      emEnvio.current = false;
      setSalvando(false);
    }
  }, [id, toast, atualizarPendente, marcarSemRede]);

  useEffect(() => {
    if (!sujo.current) return undefined;
    const t = setTimeout(salvar, ATRASO_SALVAR_MS);
    return () => clearTimeout(t);
  }, [form, salvar]);

  // Offline: try again when the device says the network is back, and every few
  // seconds anyway (the browser's signal is not reliable on every phone).
  const reconectar = useCallback(async () => {
    if (sujo.current) return salvar();
    try {
      const a = await api.auditorias.obter(id);
      gravarCopia(id, a);
      if (!sujo.current) { setAud(a); setForm({ campos: a.campos, respostas: a.respostas }); }
      marcarSemRede(false);
    } catch { /* still offline */ }
    return undefined;
  }, [id, salvar, marcarSemRede]);

  useEffect(() => {
    if (!semRede) return undefined;
    const t = setInterval(reconectar, INTERVALO_RECONEXAO_MS);
    window.addEventListener('online', reconectar);
    return () => { clearInterval(t); window.removeEventListener('online', reconectar); };
  }, [semRede, reconectar]);

  // Leaving the page with changes still pending: try to send them on the way
  // out; if that fails they are already stored on the device.
  useEffect(() => () => { if (sujo.current) salvar(); }, [salvar]);
  useEffect(() => {
    const aviso = (e) => { if (sujo.current && !armazenou.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, []);

  const mudar = (alteracao, fn) => {
    sujo.current = true;
    atualizarPendente(mesclarPendentes(pendente.current, alteracao));
    setForm((f) => fn(f));
  };
  const definirCampo = (campo, valor) => mudar({ campos: { [campo]: valor } }, (f) => ({ ...f, campos: { ...f.campos, [campo]: valor } }));
  const definir = (chave, resposta) => mudar({ respostas: { [chave]: resposta } }, (f) => ({ ...f, respostas: { ...f.respostas, [chave]: resposta } }));
  const definirVarios = (novos) => mudar({ respostas: novos }, (f) => ({ ...f, respostas: { ...f.respostas, ...novos } }));

  async function executar(nome, fn) {
    setAcao(nome);
    try {
      if (sujo.current) await salvar();
      if (sujo.current) throw new Error('Sem conexão: as marcações estão guardadas no aparelho. Conclua quando a rede voltar.');
      await fn();
    } catch (e) {
      toast.error(e.detalhes?.length ? `Ainda falta: ${e.detalhes.join('; ')}` : e.message);
    } finally {
      setAcao(null);
    }
  }

  const concluir = () => executar('concluir', async () => {
    const a = await api.auditorias.concluir(id);
    setAud(a);
    setForm({ campos: a.campos, respostas: a.respostas });
    toast.success('Auditoria concluída.');
  });
  const reabrir = () => executar('reabrir', async () => {
    const a = await api.auditorias.reabrir(id);
    setAud(a);
    toast.info('Auditoria reaberta para edição.');
  });
  const remover = () => {
    if (!confirm('Excluir esta auditoria? Essa ação não pode ser desfeita.')) return;
    executar('remover', async () => {
      await api.auditorias.remover(id);
      sujo.current = false;
      atualizarPendente(pendenteVazio());
      gravarCopia(id, null);
      toast.success('Auditoria excluída.');
      navigate('/auditorias');
    });
  };

  if (erro) return <div className="card"><p className="error-text">{erro}</p><Link to="/auditorias">Voltar às auditorias</Link></div>;
  if (!aud || !form) return <div className="card"><span className="skeleton skeleton-line" style={{ width: '45%' }} /></div>;

  const { modelo, resumo } = aud;
  const desabilitado = !aud.podeEditar;
  const camposInicio = modelo.campos.filter((c) => c.posicao !== 'fim');
  const camposFim = modelo.campos.filter((c) => c.posicao === 'fim');
  const ev = { ...evidencias, podeAnexar: !semRede, motivo: 'Sem conexão: anexe as evidências quando a rede voltar' };
  const props = { modelo, respostas: form.respostas, resumo, definir, definirVarios, desabilitado, ev };
  const gerais = evidencias.lista.filter((e) => !e.chave);
  const enviandoGeral = evidencias.enviando && evidencias.enviando.chave === null;

  return (
    <div className="aud-form">
      <Link to="/auditorias" className="aud-voltar"><ArrowLeft size={14} /> Auditorias</Link>
      <div className="toolbar">
        <div>
          <h2 style={{ margin: 0 }}>{modelo.setor}</h2>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            {modelo.nucleo} · {modelo.titulo} · nº {aud.id}
          </div>
        </div>
        <div className="aud-form-acoes">
          <span className={`aud-salvo${semRede ? ' sem-rede' : ''}`} aria-live="polite">
            {semRede
              ? <><WifiOff size={13} /> {guardadas ? `${guardadas} no aparelho` : 'Sem rede'}</>
              : salvando ? <><Loader2 size={13} className="girando" /> Salvando…</>
                : salvoEm ? `Salvo às ${salvoEm.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
          </span>
          <StatusAuditoria status={aud.status} />
          <button className="secondary" onClick={() => window.print()}><Printer size={14} /> Imprimir</button>
          {aud.podeExcluir && <button className="secondary icon-btn" onClick={remover} disabled={!!acao} aria-label="Excluir" title="Excluir"><Trash2 size={14} /></button>}
        </div>
      </div>

      {semRede && (
        <div className="aud-sem-rede" role="status">
          <WifiOff size={18} />
          <div>
            <b>Sem conexão com o servidor. Pode continuar marcando.</b>
            <span>
              {guardadas
                ? `${guardadas} ${guardadas === 1 ? 'marcação está guardada' : 'marcações estão guardadas'} neste aparelho e ${guardadas === 1 ? 'será enviada' : 'serão enviadas'} sozinhas quando a rede voltar.`
                : 'As próximas marcações ficam guardadas neste aparelho até a rede voltar.'}
              {' '}O consolidado é atualizado depois do envio. Não feche a aba nem recarregue a página fora da rede.
            </span>
          </div>
        </div>
      )}

      {aud.versaoDiferente && (
        <div className="info-box">Esta auditoria foi aberta na versão {aud.modelo_versao} do documento; o modelo atual é a versão {modelo.documento.versao}.</div>
      )}

      <div className="aud-form-grade">
        <div className="aud-form-principal">
          <div className="card">
            <InfoDocumento documento={modelo.documento} />
            <div className={`aud-campos${camposInicio.length > 2 ? ' tres' : ''}`}>
              {camposInicio.map((c) => (
                <Campo key={c.id} campo={c} valor={form.campos[c.id]} desabilitado={desabilitado} onChange={(v) => definirCampo(c.id, v)} />
              ))}
            </div>
          </div>

          {modelo.tipo === 'matriz' ? <Matriz {...props} /> : <Checklist {...props} />}

          {camposFim.length > 0 && (
            <div className="card">
              {camposFim.map((c) => (
                <Campo key={c.id} campo={c} valor={form.campos[c.id]} desabilitado={desabilitado} onChange={(v) => definirCampo(c.id, v)} />
              ))}
            </div>
          )}

          <div className="card aud-ev-geral">
            <div className="aud-secao-topo">
              <h3><Camera size={15} /> Evidências da auditoria</h3>
              <span className="muted" style={{ fontSize: 12 }}>{evidencias.lista.length} anexada(s) no total</span>
            </div>
            <p className="muted">
              Fotos ou PDF que comprovam a auditoria feita no setor (ambiente, equipe, ficha assinada). As evidências de cada
              não conformidade se anexam no próprio item, ao marcar NC. Saem no relatório da auditoria como figuras.
            </p>
            {!desabilitado && (
              <BotaoEvidencia rotulo="Anexar comprovação" onArquivos={(f) => evidencias.enviar(f, null)}
                desabilitado={semRede} motivo={ev.motivo} ocupado={enviandoGeral} />
            )}
            {enviandoGeral && <small className="muted" style={{ marginLeft: 8 }}>Enviando {evidencias.enviando.feitos + 1} de {evidencias.enviando.total}…</small>}
            {semRede && !desabilitado && <p className="aud-ev-aviso"><WifiOff size={13} /> Sem conexão: as evidências só são anexadas com a rede.</p>}
            <GaleriaEvidencias itens={gerais} editavel={!desabilitado && !semRede} onLegenda={evidencias.legendar} onRemover={evidencias.remover} />
            {desabilitado && gerais.length === 0 && <p className="muted" style={{ margin: 0 }}>Nenhuma evidência geral anexada.</p>}
          </div>
        </div>

        <aside className="aud-form-lado">
          <div className="card aud-resumo">
            <div className="aud-resumo-nota">
              <small>Consolidado</small>
              <Conformidade valor={resumo.conformidade} grande />
            </div>
            <div className="aud-resumo-numeros">
              <div><b>{resumo.respondidos}</b><small>de {resumo.total} respondidos</small></div>
              <div><b className="ok">{resumo.conformes}</b><small>conformes</small></div>
              <div><b className="nok">{resumo.naoConformes}</b><small>não conformes</small></div>
              <div><b>{resumo.naoAplica}</b><small>não se aplica</small></div>
            </div>
            {modelo.tipo === 'checklist' && (
              <ul className="aud-resumo-secoes">
                {resumo.secoes.map((s) => (
                  <li key={s.id}><span>{s.titulo}</span><Conformidade valor={s.conformidade} /></li>
                ))}
              </ul>
            )}

            {aud.status === 'rascunho' && !aud.podeEditar ? (
              <p className="muted" style={{ fontSize: 12.5 }}><Eye size={13} style={{ verticalAlign: -2 }} /> Em preenchimento pelo auditor. Você consulta esta auditoria como revisor(a) ou diretor(a).</p>
            ) : aud.status === 'rascunho' ? (
              <>
                {aud.pendencias.length > 0 ? (
                  <div className="aud-pendencias">
                    <b><CircleAlert size={13} /> Para concluir</b>
                    <ul>{aud.pendencias.map((p) => <li key={p}>{p}</li>)}</ul>
                  </div>
                ) : <p className="aud-pronta"><CheckCircle2 size={14} /> Tudo respondido.</p>}
                <button className="aud-concluir" onClick={concluir} disabled={!!acao || aud.pendencias.length > 0 || salvando || semRede}
                  title={semRede ? 'Conclua quando a rede voltar' : undefined}>
                  <Lock size={14} /> {acao === 'concluir' ? 'Concluindo…' : semRede ? 'Concluir (precisa de rede)' : 'Concluir auditoria'}
                </button>
              </>
            ) : (
              <>
                <p className="aud-pronta"><CheckCircle2 size={14} /> Concluída em {formatarDataHora(aud.concluida_em)}{aud.concluida_por_nome ? ` por ${aud.concluida_por_nome}` : ''}.</p>
                {admin && <button className="secondary" onClick={reabrir} disabled={!!acao}><LockOpen size={14} /> Reabrir para edição</button>}
              </>
            )}
          </div>

          {resumo.naoConformidades.length > 0 && (
            <div className="card aud-ncs">
              <div className="card-title" style={{ fontSize: 13.5 }}>Não conformidades ({resumo.naoConformidades.length})</div>
              <ul>
                {resumo.naoConformidades.map((n) => (
                  <li key={n.chave}>
                    <span>{n.linha ? `${n.linha} · ` : ''}{n.secao}</span>
                    <b>{n.texto}</b>
                    {n.obs && <em>{n.obs}</em>}
                    {(() => {
                      const qtd = evidencias.lista.filter((e) => e.chave === n.chave).length;
                      return <small className={`aud-ev-contagem${qtd ? '' : ' falta'}`}><Camera size={11} /> {qtd ? `${qtd} evidência(s)` : 'sem evidência'}</small>;
                    })()}
                    {n.linha && <small className={n.conduta ? '' : 'falta'}>{n.conduta ? `Conduta ${n.conduta} · ${modelo.conduta.opcoes.find((o) => o.valor === n.conduta)?.rotulo}` : 'Sem conduta'}</small>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
