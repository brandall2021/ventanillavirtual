import { IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, MaxLength, Min, ValidateIf } from 'class-validator';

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

export class VersionedRequestDto {
  @IsInt()
  @Min(1)
  version!: number;
}

export class AssignRequestDto extends VersionedRequestDto {
  @ValidateIf((_object, value: unknown) => value !== null)
  @IsUUID()
  assignedUserId!: string | null;
}

export class DeriveRequestDto extends VersionedRequestDto {
  @IsUUID()
  departmentId!: string;

  @IsString()
  @Length(1, 1000)
  reason!: string;
}

export class StatusRequestDto extends VersionedRequestDto {
  @IsIn(STATUSES)
  status!: typeof STATUSES[number];

  @IsOptional()
  @IsString()
  @Length(1, 1000)
  reason?: string;

  @IsOptional()
  @IsString()
  @Length(1, 4000)
  resolution?: string;
}

export class PriorityRequestDto extends VersionedRequestDto {
  @IsIn(PRIORITIES)
  priority!: typeof PRIORITIES[number];
}

export class NoteRequestDto extends VersionedRequestDto {
  @IsString()
  @Length(1, 2000)
  text!: string;
}
