import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BannedWord } from '../modules/anti-spam/banned-word.entity';
import { GroupSettings } from '../modules/anti-spam/group-settings.entity';
import { User } from '../modules/anti-spam/user.entity';
import { SavedFile } from '../modules/files/files.entity';
import { ScheduledMessage } from '../modules/scheduler/scheduled-message.entity';
import { WatchKeyword } from '../modules/watcher/watcher.entity';

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres' as const,
        url: configService.get<string>('DATABASE_URL'),
        autoLoadEntities: true,
        synchronize: true,
        ssl: false,
        entities: [User, WatchKeyword, SavedFile, ScheduledMessage, GroupSettings, BannedWord],
      }),
    }),
  ],
})
export class DatabaseModule {}
