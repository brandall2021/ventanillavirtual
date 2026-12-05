import { IsArray, IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class CreateTeamDto {
  @IsUUID()
  departmentId!: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  name!: string;
}

export class UpdateTeamDto {
  @IsOptional()
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class TeamMembersDto {
  @IsArray()
  @IsUUID('4', { each: true })
  userIds!: string[];
}
