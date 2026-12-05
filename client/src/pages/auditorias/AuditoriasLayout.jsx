import { Navigate, Route, Routes } from 'react-router-dom';
import PainelAuditorias from './PainelAuditorias.jsx';
import ModeloAuditoria from './ModeloAuditoria.jsx';
import Responsaveis from './Responsaveis.jsx';
import FormAuditoria from './FormAuditoria.jsx';
import Relatorios from './Relatorios.jsx';
import RelatoriosDocumentos from './RelatoriosDocumentos.jsx';
import EditorRelatorio from './EditorRelatorio.jsx';
import { ListaModelosRelatorio, EditorModeloRelatorio } from './ModelosRelatorio.jsx';

/**
 * Auditorias module. Each template (one per sector) has responsible logins;
 * they open, fill and conclude its audits. The master sees every template and
 * chooses who is responsible.
 */
export default function AuditoriasLayout({ admin }) {
  return (
    <Routes>
      <Route index element={<PainelAuditorias admin={admin} />} />
      <Route path="modelos/:codigo" element={<ModeloAuditoria />} />
      <Route path="relatorios" element={<Relatorios admin={admin} />} />
      <Route path="documentos" element={<RelatoriosDocumentos admin={admin} />} />
      <Route path="documentos/:id" element={<EditorRelatorio admin={admin} />} />
      {admin && <Route path="modelos-relatorio" element={<ListaModelosRelatorio admin={admin} />} />}
      {admin && <Route path="modelos-relatorio/:codigo" element={<EditorModeloRelatorio />} />}
      {admin && <Route path="responsaveis" element={<Responsaveis />} />}
      <Route path=":id" element={<FormAuditoria admin={admin} />} />
      <Route path="*" element={<Navigate to="/auditorias" replace />} />
    </Routes>
  );
}
