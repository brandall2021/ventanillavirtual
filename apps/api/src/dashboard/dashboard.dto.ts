import { BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';

export type DashboardFilters = {
  from: string; to: string; departmentId?: string; categoryId?: string;
  assignedUserId?: string; channel?: 'PRESENCIAL' | 'TELEFONO' | 'EMAIL' | 'WEB';
};

const allowedKeys = ['from', 'to', 'departmentId', 'categoryId', 'assignedUserId', 'channel'];
const channels = ['PRESENCIAL', 'TELEFONO', 'EMAIL', 'WEB'];

function utcInstant(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === (value.includes('.') ? value : value.replace('Z', '.000Z'));
}

export function parseDashboardFilters(query: Record<string, unknown>, now = new Date()): DashboardFilters {
  if (Object.keys(query).some((key) => !allowedKeys.includes(key))) throw new BadRequestException('Filtros inválidos');
  if (Object.values(query).some((value) => typeof value !== 'string')) throw new BadRequestException('Filtros inválidos');
  const input = query as Record<string, string | undefined>;
  for (const key of ['departmentId', 'categoryId', 'assignedUserId']) {
    if (input[key] !== undefined && !isUUID(input[key])) throw new BadRequestException('Identificador inválido');
  }
  if (input.channel && !channels.includes(input.channel)) throw new BadRequestException('Canal inválido');
  if ((input.from && !utcInstant(input.from)) || (input.to && !utcInstant(input.to)) ||
    input.from === '' || input.to === '') throw new BadRequestException('Fechas UTC inválidas');
  const to = input.to ? new Date(input.to) : now;
  const from = input.from ? new Date(input.from) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  const duration = to.getTime() - from.getTime();
  if (duration <= 0 || duration > 366 * 24 * 60 * 60 * 1000) throw new BadRequestException('Período inválido');
  return {
    from: from.toISOString(), to: to.toISOString(), departmentId: input.departmentId,
    categoryId: input.categoryId, assignedUserId: input.assignedUserId,
    channel: input.channel as DashboardFilters['channel'],
  };
}
