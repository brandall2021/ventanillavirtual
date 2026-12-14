import { IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { RoleCode } from '../access/permissions';

const roles: RoleCode[] = ['SUPERADMIN', 'ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR'];

export class CreateUserDto {
  @IsEmail() @MaxLength(254)
  email!: string;

  @IsString() @MinLength(1) @MaxLength(100) @Matches(/\S/)
  firstName!: string;

  @IsString() @MinLength(1) @MaxLength(100) @Matches(/\S/)
  lastName!: string;

  @IsOptional() @IsString() @MinLength(12) @MaxLength(512)
  password?: string;

  @IsOptional() @IsIn(roles)
  role?: RoleCode;

  @IsOptional() @IsArray() @IsUUID('4', { each: true })
  departmentIds?: string[];
}

export class UpdateUserDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) @Matches(/\S/)
  firstName?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) @Matches(/\S/)
  lastName?: string;

  @IsOptional() @IsBoolean()
  active?: boolean;

  @IsOptional() @IsArray() @IsUUID('4', { each: true })
  departmentIds?: string[];
}

export class ChangeRoleDto {
  @IsIn(roles)
  role!: RoleCode;
}
