export const OPEN_STATUSES = ['RECIBIDA', 'PENDIENTE', 'EN_PROCESO', 'ESPERANDO_ESTUDIANTE', 'DERIVADA', 'REABIERTA'] as const;
export type RequestStatus = typeof OPEN_STATUSES[number] | 'RESUELTA' | 'CERRADA';

const transitions: Record<RequestStatus, readonly RequestStatus[]> = {
  RECIBIDA: ['PENDIENTE', 'EN_PROCESO', 'RESUELTA'],
  PENDIENTE: ['EN_PROCESO', 'ESPERANDO_ESTUDIANTE', 'RESUELTA'],
  EN_PROCESO: ['ESPERANDO_ESTUDIANTE', 'RESUELTA'],
  ESPERANDO_ESTUDIANTE: ['EN_PROCESO', 'PENDIENTE', 'RESUELTA'],
  DERIVADA: ['PENDIENTE', 'EN_PROCESO'],
  REABIERTA: ['EN_PROCESO', 'PENDIENTE', 'RESUELTA'],
  RESUELTA: ['CERRADA'],
  CERRADA: ['REABIERTA'],
};

export function allowedTransition(from: RequestStatus, to: RequestStatus): boolean {
  return transitions[from]?.includes(to) ?? false;
}
