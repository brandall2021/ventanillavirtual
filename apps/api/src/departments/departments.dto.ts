import { IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateDepartmentDto {
  @IsString() @Matches(/^[a-zA-Z0-9][a-zA-Z0-9-]{1,39}$/)
  code!: string;

  @IsString() @MinLength(2) @MaxLength(120)
  name!: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @IsOptional() @IsInt() @Min(0) @Max(9999)
  displayOrder?: number;
}

export class UpdateDepartmentDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  name?: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @IsOptional() @IsInt() @Min(0) @Max(9999)
  displayOrder?: number;

  @IsOptional() @IsBoolean()
  active?: boolean;
}
