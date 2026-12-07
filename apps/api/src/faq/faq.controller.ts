import { BadRequestException, Body, Controller, DefaultValuePipe, Get, Header, Inject, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards, ValidationPipe } from '@nestjs/common';
import { AccessGuard } from '../access/access.guard';
import { RequirePermission } from '../access/permissions';
import { OriginGuard } from '../auth/origin.guard';
import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { ApproveFaqAnswerDto, CreateFaqAnswerDto, CreateFaqCategoryDto, CreateFaqQuestionDto, PublishFaqQuestionDto, UpdateFaqCategoryDto, UpdateFaqQuestionDto } from './faq.dto';
import { FaqService } from './faq.service';

@Controller('faq')
@UseGuards(SessionGuard, AccessGuard)
export class FaqController {
  constructor(@Inject(FaqService) private readonly faq: FaqService) {}

  @Get('categories')
  @RequirePermission('faq:manage')
  categories(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('q') q = '',
  ) {
    this.checkPage(page, limit, q);
    return this.faq.categories(page, limit, q);
  }

  @Post('categories')
  @RequirePermission('faq:manage')
  @UseGuards(OriginGuard)
  createCategory(@Req() req: AuthenticatedRequest,
    @Body(new ValidationPipe({ expectedType: CreateFaqCategoryDto, whitelist: true, forbidNonWhitelisted: true })) dto: CreateFaqCategoryDto) {
    return this.faq.createCategory(req.sessionUser!.id, dto);
  }

  @Patch('categories/:id')
  @RequirePermission('faq:manage')
  @UseGuards(OriginGuard)
  updateCategory(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: UpdateFaqCategoryDto, whitelist: true, forbidNonWhitelisted: true })) dto: UpdateFaqCategoryDto) {
    return this.faq.updateCategory(req.sessionUser!.id, id, dto);
  }

  @Get('questions')
  @RequirePermission('faq:manage')
  questions(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('q') q = '',
  ) {
    this.checkPage(page, limit, q);
    return this.faq.questions(page, limit, q);
  }

  @Get('questions/:id')
  @RequirePermission('faq:manage')
  question(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.faq.question(id);
  }

  @Post('questions')
  @RequirePermission('faq:manage')
  @UseGuards(OriginGuard)
  createQuestion(@Req() req: AuthenticatedRequest,
    @Body(new ValidationPipe({ expectedType: CreateFaqQuestionDto, whitelist: true, forbidNonWhitelisted: true })) dto: CreateFaqQuestionDto) {
    return this.faq.createQuestion(req.sessionUser!.id, dto);
  }

  @Patch('questions/:id')
  @RequirePermission('faq:manage')
  @UseGuards(OriginGuard)
  updateQuestion(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: UpdateFaqQuestionDto, whitelist: true, forbidNonWhitelisted: true })) dto: UpdateFaqQuestionDto) {
    return this.faq.updateQuestion(req.sessionUser!.id, id, dto);
  }

  @Post('questions/:id/answers')
  @RequirePermission('faq:manage')
  @UseGuards(OriginGuard)
  draftAnswer(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: CreateFaqAnswerDto, whitelist: true, forbidNonWhitelisted: true })) dto: CreateFaqAnswerDto) {
    return this.faq.draftAnswer(req.sessionUser!.id, id, dto);
  }

  @Post('answers/:id/approve')
  @RequirePermission('faq:approve')
  @UseGuards(OriginGuard)
  approveAnswer(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: ApproveFaqAnswerDto, whitelist: true, forbidNonWhitelisted: true })) dto: ApproveFaqAnswerDto) {
    return this.faq.approveAnswer(req.sessionUser!.id, id, dto);
  }

  @Post('questions/:id/publish')
  @RequirePermission('faq:publish')
  @UseGuards(OriginGuard)
  publish(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: PublishFaqQuestionDto, whitelist: true, forbidNonWhitelisted: true })) dto: PublishFaqQuestionDto) {
    return this.faq.publish(req.sessionUser!.id, id, dto.answerId);
  }

  @Post('questions/:id/unpublish')
  @RequirePermission('faq:manage')
  @UseGuards(OriginGuard)
  unpublish(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.faq.unpublish(req.sessionUser!.id, id);
  }

  @Get('published')
  @RequirePermission('faq:read')
  @Header('Cache-Control', 'private, no-store')
  published(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('q') q = '',
  ) {
    this.checkPage(page, limit, q);
    return this.faq.published(page, limit, q);
  }

  private checkPage(page: number, limit: number, q: string) {
    if (page < 1 || limit < 1 || limit > 50 || q.length > 100) {
      throw new BadRequestException('Parámetros inválidos');
    }
  }
}
