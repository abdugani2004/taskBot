import { Module, forwardRef } from '@nestjs/common';
import { TelegrafExceptionFilter } from '../../common/filters/telegraf-exception.filter';
import { AntiSpamModule } from '../anti-spam/anti-spam.module';
import { FilesModule } from '../files/files.module';
import { SchedulerModule } from '../scheduler/scheduler.module';
import { WatcherModule } from '../watcher/watcher.module';
import { BotService } from './bot.service';
import { BotUpdate } from './bot.update';

@Module({
  imports: [
    forwardRef(() => AntiSpamModule),
    FilesModule,
    forwardRef(() => WatcherModule),
    forwardRef(() => SchedulerModule),
  ],
  providers: [BotService, BotUpdate, TelegrafExceptionFilter],
  exports: [BotService],
})
export class BotModule {}
