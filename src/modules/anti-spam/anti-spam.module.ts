import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminGuard } from '../../common/guards/admin.guard';
import { BannedWord } from './banned-word.entity';
import { BotModule } from '../bot/bot.module';
import { GroupSettings } from './group-settings.entity';
import { AntiSpamMiddleware } from './anti-spam.middleware';
import { AntiSpamService } from './anti-spam.service';
import { User } from './user.entity';

@Module({
  imports: [TypeOrmModule.forFeature([User, GroupSettings, BannedWord]), forwardRef(() => BotModule)],
  providers: [AntiSpamService, AntiSpamMiddleware, AdminGuard],
  exports: [AntiSpamService, AntiSpamMiddleware, AdminGuard],
})
export class AntiSpamModule {}
