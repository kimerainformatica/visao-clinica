const BASE = '/api';

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: options.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
      ...options,
    });
  } catch {
    // The request never reached the server: no network or server off.
    const e = new Error('Sem conexão com o servidor. Verifique a rede.');
    e.semRede = true;
    throw e;
  }
  if (!res.ok) {
    let erro = `Erro ${res.status}`;
    let detalhes;
    let conselhoPendente = false;
    try {
      const data = await res.json();
      erro = data.erro || erro;
      detalhes = data.detalhes;
      conselhoPendente = res.status === 403 && data.conselhoPendente === true;
    } catch {}
    if (res.status === 401 && path !== '/auth/login') {
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }
    // The position now requires a council registration (changed while logged in): ask for it.
    if (conselhoPendente) window.dispatchEvent(new CustomEvent('auth:conselho'));
    const e = new Error(erro);
    e.status = res.status;
    e.detalhes = detalhes;
    throw e;
  }
  if (res.status === 204) return null;
  return res.json();
}

export function qs(params = {}) {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!entries.length) return '';
  return '?' + new URLSearchParams(entries).toString();
}

const json = (method, data) => ({ method, body: JSON.stringify(data) });

export const api = {
  unidade: () => request('/unidade'),
  auth: {
    me: () => request('/auth/me'),
    login: (usuario, senha) => request('/auth/login', json('POST', { usuario, senha })),
    logout: () => request('/auth/logout', { method: 'POST' }),
    trocarSenha: (senha_atual, senha_nova) => request('/auth/senha', json('PUT', { senha_atual, senha_nova })),
    informarConselho: (data) => request('/auth/conselho', json('PUT', data)),
  },
  usuarios: {
    listar: () => request('/usuarios'),
    cargos: () => request('/usuarios/cargos'),
    conselhos: () => request('/usuarios/conselhos'),
    criar: (data) => request('/usuarios', json('POST', data)),
    atualizar: (id, data) => request(`/usuarios/${id}`, json('PUT', data)),
    resetarSenha: (id, senha_nova) => request(`/usuarios/${id}/senha`, json('PUT', { senha_nova })),
    remover: (id) => request(`/usuarios/${id}`, { method: 'DELETE' }),
  },
  especialidades: {
    listar: () => request('/especialidades'),
    atualizar: (id, data) => request(`/especialidades/${id}`, json('PUT', data)),
    painel: (slug, params) => request(`/especialidades/${slug}/painel${qs(params)}`),
    opcoes: (slug) => request(`/especialidades/${slug}/opcoes`),
    definicoes: (slug) => request(`/especialidades/${slug}/definicoes`),
    pacientes: (slug, params) => request(`/especialidades/${slug}/pacientes${qs(params)}`),
    urlExportacaoPacientes: (slug, params) => `${BASE}/especialidades/${slug}/pacientes${qs({ ...params, formato: 'csv' })}`,
    paciente: (slug, id) => request(`/especialidades/${slug}/pacientes/${id}`),
    salvarAcompanhamento: (slug, id, data) => request(`/especialidades/${slug}/pacientes/${id}/acompanhamento`, json('PUT', data)),
    agenda: (slug, params) => request(`/especialidades/${slug}/agenda${qs(params)}`),
  },
  importacoes: {
    listar: (params) => request(`/importacoes${qs(params)}`),
    cobertura: () => request('/importacoes/cobertura'),
    obter: (id) => request(`/importacoes/${id}`),
    analisar: (arquivo) => {
      const fd = new FormData();
      fd.append('arquivo', arquivo);
      return request('/importacoes/analisar', { method: 'POST', body: fd });
    },
    confirmar: (token, exportado_em) => request('/importacoes/confirmar', json('POST', { token, exportado_em })),
  },
  analiseCritica: {
    opcoes: () => request('/analise-critica/opcoes'),
    sisreg: (inicio, fim) => request(`/analise-critica/sisreg${qs({ inicio, fim })}`),
    arquivo: (arquivo) => {
      const fd = new FormData();
      fd.append('arquivo', arquivo);
      return request('/analise-critica/arquivo', { method: 'POST', body: fd });
    },
  },
  procedimentos: {
    listar: (params) => request(`/procedimentos${qs(params)}`),
    atualizar: (codigo, data) => request(`/procedimentos/${codigo}`, json('PUT', data)),
  },
  verificacoes: {
    endoPainel: (params) => request(`/verificacoes/endo-dentistica/painel${qs(params)}`),
    endoEpisodios: (params) => request(`/verificacoes/endo-dentistica/episodios${qs(params)}`),
    urlExportacaoEndo: (params) => `${BASE}/verificacoes/endo-dentistica/episodios${qs({ ...params, formato: 'csv' })}`,
    endoPacientes: (params) => request(`/verificacoes/endo-dentistica/pacientes${qs(params)}`),
    urlExportacaoPacientesEndo: (params) => `${BASE}/verificacoes/endo-dentistica/pacientes${qs({ ...params, formato: 'csv' })}`,
    endoPaciente: (id, params) => request(`/verificacoes/endo-dentistica/pacientes/${id}${qs(params)}`),
  },
  faturamento: {
    arquivos: () => request('/faturamento/arquivos'),
    enviar: (arquivo) => {
      const fd = new FormData();
      fd.append('arquivo', arquivo);
      return request('/faturamento/arquivos', { method: 'POST', body: fd });
    },
    remover: (id) => request(`/faturamento/arquivos/${id}`, { method: 'DELETE' }),
    painel: (id, params) => request(`/faturamento/arquivos/${id}/painel${qs(params)}`),
    linhas: (id, params) => request(`/faturamento/arquivos/${id}/linhas${qs(params)}`),
    urlExportacao: (id, params) => `${BASE}/faturamento/arquivos/${id}/exportar${qs(params)}`,
    // Export-only file: read and kept in the server's memory, never stored in the database.
    avulso: {
      ler: (arquivo, unidade) => {
        const fd = new FormData();
        fd.append('unidade', unidade);
        fd.append('arquivo', arquivo);
        return request('/faturamento/avulso', { method: 'POST', body: fd });
      },
      descartar: (token) => request(`/faturamento/avulso/${token}`, { method: 'DELETE' }),
      urlExportacao: (token, params) => `${BASE}/faturamento/avulso/${token}/exportar${qs(params)}`,
    },
    bpa: {
      config: () => request('/faturamento/bpa/config'),
      salvarConfig: (config) => request('/faturamento/bpa/config', json('PUT', { config })),
      listar: () => request('/faturamento/bpa'),
      obter: (id) => request(`/faturamento/bpa/${id}`),
      corrigir: (arquivo) => {
        const fd = new FormData();
        fd.append('arquivo', arquivo);
        return request('/faturamento/bpa', { method: 'POST', body: fd });
      },
      corrigirNovamente: (id) => request(`/faturamento/bpa/${id}/corrigir-novamente`, { method: 'POST' }),
      remover: (id) => request(`/faturamento/bpa/${id}`, { method: 'DELETE' }),
      urlArquivo: (id, tipo) => `${BASE}/faturamento/bpa/${id}/arquivo${qs({ tipo })}`,
    },
  },
  auditorias: {
    modelos: () => request('/auditorias/modelos'),
    modelo: (codigo) => request(`/auditorias/modelos/${codigo}`),
    // usuarios = auditors (fill and write), revisores = review and sign the reports.
    definirResponsaveis: (codigo, usuarios, revisores) => request(`/auditorias/modelos/${codigo}/responsaveis`, json('PUT', { usuarios, revisores })),
    // Directors: approve every report.
    definirAprovadores: (usuarios) => request('/auditorias/aprovadores', json('PUT', { usuarios })),
    // Núcleo (SCIRAS or Qualidade) of each position: audits take their author's.
    cargosNucleos: () => request('/auditorias/cargos-nucleos'),
    definirNucleosDoCargo: (cargo, nucleos) => request(`/auditorias/cargos-nucleos/${encodeURIComponent(cargo)}`, json('PUT', { nucleos })),
    listar: (params) => request(`/auditorias${qs(params)}`),
    relatorio: (params) => request(`/auditorias/relatorios${qs(params)}`),
    // nucleo: the núcleo the author acts in (when their position has more than one).
    criar: (modelo, nucleo) => request('/auditorias', json('POST', { modelo, nucleo })),
    obter: (id) => request(`/auditorias/${id}`),
    salvar: (id, data) => request(`/auditorias/${id}`, json('PUT', data)),
    concluir: (id) => request(`/auditorias/${id}/concluir`, { method: 'POST' }),
    reabrir: (id) => request(`/auditorias/${id}/reabrir`, { method: 'POST' }),
    remover: (id) => request(`/auditorias/${id}`, { method: 'DELETE' }),
    // Evidence of an audit: photos/PDFs of a non-conforming item (chave) or of the whole audit (no chave).
    evidencias: {
      listar: (id) => request(`/auditorias/${id}/evidencias`),
      enviar: (id, { arquivo, miniatura, chave, legenda }) => {
        const fd = new FormData();
        if (chave) fd.append('chave', chave);
        if (legenda) fd.append('legenda', legenda);
        fd.append('arquivo', arquivo, arquivo.name);
        if (miniatura) fd.append('miniatura', miniatura, 'miniatura.jpg');
        return request(`/auditorias/${id}/evidencias`, { method: 'POST', body: fd });
      },
      atualizar: (id, evidencia, data) => request(`/auditorias/${id}/evidencias/${evidencia}`, json('PATCH', data)),
      remover: (id, evidencia) => request(`/auditorias/${id}/evidencias/${evidencia}`, { method: 'DELETE' }),
      url: (evidencia, miniatura = false) => `${BASE}/auditorias/evidencias/${evidencia}/${miniatura ? 'miniatura' : 'arquivo'}`,
    },
    // Report documents (Norma Zero) made from each template's editable report template.
    documentos: {
      listar: (params) => request(`/auditorias/documentos${qs(params)}`),
      criar: (data) => request('/auditorias/documentos', json('POST', data)),
      obter: (id) => request(`/auditorias/documentos/${id}`),
      // revisao: the draft's revision the screen loaded (refused if someone else saved since).
      salvar: (id, conteudo, revisao) => request(`/auditorias/documentos/${id}`, json('PUT', { conteudo, revisao })),
      atualizarDados: (id) => request(`/auditorias/documentos/${id}/atualizar-dados`, { method: 'POST' }),
      definirRevisor: (id, usuario) => request(`/auditorias/documentos/${id}/revisor`, json('PUT', { usuario })),
      // Electronic signature of the current stage (author, reviewer or director), with the password.
      assinar: (id, senha) => request(`/auditorias/documentos/${id}/assinar`, json('POST', { senha })),
      devolver: (id, motivo) => request(`/auditorias/documentos/${id}/devolver`, json('POST', { motivo })),
      reabrir: (id, motivo) => request(`/auditorias/documentos/${id}/reabrir`, json('POST', { motivo })),
      paraAssinar: () => request('/auditorias/documentos/para-assinar'),
      remover: (id) => request(`/auditorias/documentos/${id}`, { method: 'DELETE' }),
      urlDocx: (id) => `${BASE}/auditorias/documentos/${id}/docx`,
    },
    modelosRelatorio: {
      listar: () => request('/auditorias/relatorio-modelos'),
      obter: (codigo) => request(`/auditorias/relatorio-modelos/${codigo}`),
      salvar: (codigo, data) => request(`/auditorias/relatorio-modelos/${codigo}`, json('PUT', data)),
      previa: (codigo, data) => request(`/auditorias/relatorio-modelos/${codigo}/previa`, json('POST', data)),
    },
    timbrado: {
      info: () => request('/auditorias/timbrado?info'),
      url: (versao) => `${BASE}/auditorias/timbrado${versao ? `?v=${encodeURIComponent(versao)}` : ''}`,
      enviar: (arquivo) => {
        const fd = new FormData();
        fd.append('imagem', arquivo);
        return request('/auditorias/timbrado', { method: 'PUT', body: fd });
      },
      remover: () => request('/auditorias/timbrado', { method: 'DELETE' }),
    },
  },
  configuracoes: {
    obter: (escopo) => request(`/configuracoes${qs({ escopo })}`),
    atualizar: (escopo, data) => request(`/configuracoes${qs({ escopo })}`, json('PUT', data)),
  },
};
