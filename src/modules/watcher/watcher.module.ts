import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BotModule } from '../bot/bot.module';
import { WatchKeyword } from './watcher.entity';
import { WatcherService } from './watcher.service';

@Module({
  imports: [TypeOrmModule.forFeature([WatchKeyword]), forwardRef(() => BotModule)],
  providers: [WatcherService],
  exports: [WatcherService],
})
export class WatcherModule {}
