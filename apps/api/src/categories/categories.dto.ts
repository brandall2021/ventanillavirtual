import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export const PRIORITIES = ['BAJA', 'NORMAL', 'ALTA', 'URGENTE'] as const;
export type Priority = typeof PRIORITIES[number];

export class CreateCategoryDto {
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]*$/)
  @MaxLength(80)
  code!: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsOptional()
  @IsUUID('4')
  suggestedDepartmentId?: string | null;

  @IsOptional()
  @IsIn(PRIORITIES)
  defaultPriority?: Priority;
}

export class UpdateCategoryDto {
  @IsOptional()
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsOptional()
  @IsUUID('4')
  suggestedDepartmentId?: string | null;

  @IsOptional()
  @IsIn(PRIORITIES)
  defaultPriority?: Priority;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
