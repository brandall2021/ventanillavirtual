import { IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';

export const PRIORITIES = ['BAJA', 'NORMAL', 'ALTA', 'URGENTE'] as const;
export const CHANNELS = ['PRESENCIAL', 'TELEFONO', 'EMAIL', 'WEB'] as const;
export const STATUSES = ['RECIBIDA', 'PENDIENTE', 'EN_PROCESO', 'ESPERANDO_ESTUDIANTE', 'DERIVADA', 'RESUELTA', 'CERRADA', 'REABIERTA'] as const;

export class CreateRequestDto {
  @IsString()
  @Length(1, 160)
  title!: string;

  @IsString()
  @Length(1, 4000)
  description!: string;

  @IsUUID()
  departmentId!: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: typeof PRIORITIES[number];

  @IsOptional()
  @IsIn(CHANNELS)
  channel?: typeof CHANNELS[number];

  @IsOptional()
  @IsString()
  @MaxLength(160)
  contactName?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  contactEmail?: string;
}
