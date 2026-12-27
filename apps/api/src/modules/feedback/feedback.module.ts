/** Jempol per balasan dan layar tinjauannya (P42-48). */
import { Module } from '@nestjs/common';
import { InternalRoleGuard } from '../../shared/http/internal-role.guard.js';
import { ConversationService } from '../conversation/application/conversation.service.js';
import { ConversationModule } from '../conversation/conversation.module.js';
import { FeedbackService } from './application/feedback.service.js';
import { FEEDBACK_REPOSITORY, type FeedbackRepository } from './domain/feedback.js';
import { feedbackRepositoryProvider } from './infrastructure/mysql-feedback.repository.js';
import { FeedbackController } from './presentation/feedback.controller.js';
import { InternalFeedbackController } from './presentation/internal-feedback.controller.js';

const feedbackServiceProvider = {
  provide: FeedbackService,
  inject: [FEEDBACK_REPOSITORY, ConversationService],
  useFactory: (repository: FeedbackRepository, conversations: ConversationService) =>
    new FeedbackService(repository, conversations),
};

@Module({
  imports: [ConversationModule],
  controllers: [FeedbackController, InternalFeedbackController],
  providers: [feedbackRepositoryProvider, feedbackServiceProvider, InternalRoleGuard],
})
export class FeedbackModule {}
