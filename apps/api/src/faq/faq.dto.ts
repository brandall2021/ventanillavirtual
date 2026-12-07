import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateFaqCategoryDto {
  @IsString() @Matches(/\S/) @MaxLength(120)
  name!: string;
  @IsOptional() @IsString() @MaxLength(1000)
  description?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(999999)
  displayOrder?: number;
}

export class UpdateFaqCategoryDto {
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(120)
  name?: string;
  @IsOptional() @IsString() @MaxLength(1000)
  description?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(999999)
  displayOrder?: number;
  @IsOptional() @IsBoolean()
  active?: boolean;
}

export class CreateFaqQuestionDto {
  @IsUUID('4')
  categoryId!: string;
  @IsString() @Matches(/\S/) @MaxLength(500)
  question!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(60, { each: true })
  keywords?: string[];
}

export class UpdateFaqQuestionDto {
  @IsOptional() @IsUUID('4')
  categoryId?: string;
  @IsOptional() @IsString() @Matches(/\S/) @MaxLength(500)
  question?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(60, { each: true })
  keywords?: string[];
  @IsOptional() @IsBoolean()
  active?: boolean;
}

export class CreateFaqAnswerDto {
  @IsString() @Matches(/\S/) @MaxLength(8000)
  body!: string;
}

export class ApproveFaqAnswerDto {
  @IsOptional() @IsString() @Matches(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/)
  validFrom?: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/)
  validUntil?: string;
}

export class PublishFaqQuestionDto {
  @IsUUID('4')
  answerId!: string;
}
