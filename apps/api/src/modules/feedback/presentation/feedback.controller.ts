/** `/feedback` — jempol pengguna atas satu balasan (P42-48). Tamu juga boleh menilai. */
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { actorOf, type PublicRequest } from '../../../shared/http/actor.js';
import { RequestValidationError } from '../../../shared/http/api-errors.js';
import { FeedbackService } from '../application/feedback.service.js';
import { FEEDBACK_RATINGS, FEEDBACK_REASONS, type MessageRating } from '../domain/feedback.js';

const Id = z.string().length(26);
const RateDto = z
  .object({
    messageId: Id,
    rating: z.enum(FEEDBACK_RATINGS),
    reason: z.enum(FEEDBACK_REASONS).nullable().default(null),
  })
  .strict();
const IdParam = z.object({ messageId: Id }).strict();
const ListQuery = z.object({ conversationId: Id }).strict();

@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Post()
  @HttpCode(204)
  async rate(@Body() body: unknown, @Req() req: PublicRequest): Promise<void> {
    await this.feedback.rate(parse(RateDto, body), actorOf(req));
  }

  @Delete(':messageId')
  @HttpCode(204)
  async withdraw(@Param() params: unknown, @Req() req: PublicRequest): Promise<void> {
    await this.feedback.withdraw(parse(IdParam, params).messageId, actorOf(req));
  }

  @Get()
  async list(
    @Query() query: unknown,
    @Req() req: PublicRequest,
  ): Promise<{ items: readonly MessageRating[] }> {
    const { conversationId } = parse(ListQuery, query);
    return { items: await this.feedback.forConversation(conversationId, actorOf(req)) };
  }
}

function parse<S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    throw new RequestValidationError(result.error.issues.map((i) => i.path.join('.') || 'body'));
  }
  return result.data;
}
