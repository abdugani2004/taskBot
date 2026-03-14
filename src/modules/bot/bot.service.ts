import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Context, Telegraf } from 'telegraf';
import { TelegrafExceptionFilter } from '../../common/filters/telegraf-exception.filter';
import { AntiSpamMiddleware } from '../anti-spam/anti-spam.middleware';
import { BotUpdate } from './bot.update';

@Injectable()
export class BotService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BotService.name);
  private readonly botToken?: string;
  private bot?: Telegraf<Context>;

  constructor(
    private readonly configService: ConfigService,
    private readonly antiSpamMiddleware: AntiSpamMiddleware,
    private readonly exceptionFilter: TelegrafExceptionFilter,
    @Inject(forwardRef(() => BotUpdate))
    private readonly botUpdate: BotUpdate,
  ) {
    this.botToken = this.configService.get<string>('BOT_TOKEN');
  }

  async onModuleInit(): Promise<void> {
    if (!this.botToken) {
      this.logger.warn('BOT_TOKEN is missing. Telegram polling was not started.');
      return;
    }

    this.bot = new Telegraf<Context>(this.botToken);
    this.bot.use(this.exceptionFilter.wrap());
    this.bot.use(this.antiSpamMiddleware.middleware());
    this.botUpdate.register(this.bot);

    try {
      await this.bot.launch({ dropPendingUpdates: false });
      this.logger.log('Telegram bot polling started');
      process.once('SIGINT', () => void this.stop('SIGINT'));
      process.once('SIGTERM', () => void this.stop('SIGTERM'));
    } catch (error) {
      const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      this.logger.error(`Failed to launch Telegram bot: ${details}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop('module_destroy');
  }

  getBot(): Telegraf<Context> {
    if (!this.bot) {
      throw new Error('Bot is not initialized');
    }

    return this.bot;
  }

  async sendMessage(chatId: number, text: string): Promise<void> {
    if (!this.bot) {
      return;
    }

    try {
      await this.bot.telegram.sendMessage(chatId, text);
    } catch (error) {
      const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      this.logger.error(`Failed to send message to ${chatId}: ${details}`);
    }
  }

  private async stop(signal: string): Promise<void> {
    if (!this.bot) {
      return;
    }

    this.bot.stop(signal);
    this.logger.log(`Telegram bot stopped on ${signal}`);
  }
}
