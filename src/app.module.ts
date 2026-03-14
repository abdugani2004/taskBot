import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { AntiSpamModule } from './modules/anti-spam/anti-spam.module';
import { BotModule } from './modules/bot/bot.module';
import { FilesModule } from './modules/files/files.module';
import { SchedulerModule } from './modules/scheduler/scheduler.module';
import { WatcherModule } from './modules/watcher/watcher.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    DatabaseModule,
    AntiSpamModule,
    WatcherModule,
    FilesModule,
    SchedulerModule,
    BotModule,
  ],
})
export class AppModule {}
