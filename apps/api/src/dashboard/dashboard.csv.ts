import type { DashboardService } from './dashboard.service';

type DashboardReport = Awaited<ReturnType<DashboardService['report']>>;

function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  // Un nombre de categoría o área proviene de datos editables; nunca abrirlo como fórmula.
  const safe = /^[\s]*[=+\-@]/u.test(text) || /^[\t\r\n]/u.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function dashboardCsv(report: DashboardReport): string {
  const rows: (string | number | null)[][] = [
    ['tipo', 'codigo', 'nombre', 'valor'],
    ['periodo', 'desde', 'UTC', report.period.from],
    ['periodo', 'hasta_exclusivo', 'UTC', report.period.to],
    ['periodo', 'calculado', 'UTC', report.generatedAt],
    ['metrica', 'recibidas', 'Creadas en el período', report.received],
    ['metrica', 'resueltas_eventos', 'Resoluciones en el período', report.resolved],
    ['metrica', 'resueltas_solicitudes', 'Solicitudes distintas resueltas', report.distinctResolvedRequests],
    ['metrica', 'pendientes_actuales', 'Situación actual', report.pendingNow],
    ['metrica', 'en_proceso_actuales', 'Situación actual', report.inProgressNow],
    ['metrica', 'sin_asignar_actuales', 'Situación actual', report.unassignedNow],
    ['metrica', 'asignadas_actuales', 'Situación actual', report.operatorLoad.assignedNow],
    ['metrica', 'reaperturas_eventos', 'Reaperturas en el período', report.reopened],
    ['metrica', 'reaperturas_solicitudes', 'Solicitudes distintas reabiertas', report.reopenedRequests],
    ['metrica', 'tasa_reapertura', 'Reabiertas / solicitudes cerradas', report.reopenRate],
    ['metrica', 'resolucion_muestra', 'Eventos válidos', report.resolutionHours.sampleSize],
    ['metrica', 'resolucion_media_horas', 'Desde creación hasta evento', report.resolutionHours.mean],
    ['metrica', 'resolucion_mediana_horas', 'Desde creación hasta evento', report.resolutionHours.median],
    ['metrica', 'primera_respuesta', report.firstResponseHours.reason, 'No disponible'],
    ['metrica', 'fuera_de_plazo', report.overdue.reason, 'No disponible'],
    ...report.trend.map((item) => ['dia', item.day, 'Creadas en Tucumán', item.count]),
    ...report.byChannel.map((item) => ['canal', item.channel, 'Creadas en el período', item.count]),
    ...report.byCategory.map((item) => ['categoria', item.categoryId ?? '', item.categoryName, item.count]),
    ...report.byDepartment.map((item) => ['area', item.departmentId, item.departmentName, item.count]),
  ];
  return rows.map((cells) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
