import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as cron from 'node-cron';
import { Repository } from 'typeorm';
import { Context } from 'telegraf';
import { BotService } from '../bot/bot.service';
import { WatchKeyword } from './watcher.entity';

type DigestEntry = {
  chatId: number;
  message: string;
  createdAt: Date;
};

@Injectable()
export class WatcherService {
  private readonly logger = new Logger(WatcherService.name);
  private readonly digestBuffer = new Map<number, DigestEntry[]>();

  constructor(
    @InjectRepository(WatchKeyword)
    private readonly watchRepository: Repository<WatchKeyword>,
    @Inject(forwardRef(() => BotService))
    private readonly botService: BotService,
  ) {
    cron.schedule('0 9 * * *', () => {
      void this.sendDailyDigest();
    });
  }

  async watch(ctx: Context, keyword: string): Promise<void> {
    if (!ctx.from || !ctx.chat || !keyword) {
      await ctx.reply('Foydalanish: /watch [kalit_soz]');
      return;
    }

    const normalized = keyword.trim().toLowerCase();

    try {
      const entity = this.watchRepository.create({
        userId: ctx.from.id,
        chatId: ctx.chat.id,
        keyword: normalized,
      });
      await this.watchRepository.save(entity);
      await ctx.reply(`"${normalized}" so‘zi ushbu chat uchun kuzatuvga qo‘shildi.`);
    } catch (error) {
      this.logError(`Failed to add keyword watch ${normalized}`, error);
      await ctx.reply(`"${normalized}" allaqachon kuzatuvda yoki saqlab bo‘lmadi.`);
    }
  }

  async unwatch(ctx: Context, keyword: string): Promise<void> {
    if (!ctx.from || !ctx.chat || !keyword) {
      await ctx.reply('Foydalanish: /unwatch [kalit_soz]');
      return;
    }

    const normalized = keyword.trim().toLowerCase();

    try {
      await this.watchRepository.delete({
        userId: ctx.from.id,
        chatId: ctx.chat.id,
        keyword: normalized,
      });
      await ctx.reply(`"${normalized}" endi kuzatilmaydi.`);
    } catch (error) {
      this.logError(`Failed to remove keyword watch ${normalized}`, error);
      await ctx.reply('Hozir bu kuzatuvni o‘chirib bo‘lmadi.');
    }
  }

  async listWatches(ctx: Context): Promise<void> {
    if (!ctx.from) {
      return;
    }

    try {
      const watches = await this.watchRepository.find({
        where: { userId: ctx.from.id },
        order: { keyword: 'ASC' },
      });

      if (!watches.length) {
        await ctx.reply('Sizda faol kuzatuvlar yo‘q.');
        return;
      }

      const lines = watches.map((watch) => `- ${watch.keyword} (chat ${watch.chatId})`);
      await ctx.reply(`Siz kuzatayotgan so‘zlar:\n${lines.join('\n')}`);
    } catch (error) {
      this.logError(`Failed to list watches for user ${ctx.from.id}`, error);
      await ctx.reply('Hozir kuzatuvlar ro‘yxatini olib bo‘lmadi.');
    }
  }

  async inspectMessage(ctx: Context): Promise<void> {
    const message = this.getIncomingMessage(ctx);
    if (!message || !ctx.chat || !('text' in message) || typeof message.text !== 'string') {
      return;
    }

    const text = message.text;
    const normalized = text.toLowerCase();
    const senderLabel = this.resolveSenderLabel(ctx);

    if (normalized.includes('!muhim')) {
      const current = this.digestBuffer.get(ctx.chat.id) ?? [];
      current.push({
        chatId: ctx.chat.id,
        message: `${senderLabel}: ${text}`,
        createdAt: new Date(),
      });
      this.digestBuffer.set(ctx.chat.id, current);
    }

    try {
      const chatLabel =
        'title' in ctx.chat && typeof ctx.chat.title === 'string' ? ctx.chat.title : String(ctx.chat.id);
      const watches = await this.watchRepository.find({
        where: { chatId: ctx.chat.id },
      });

      const matches = watches.filter((watch) => normalized.includes(watch.keyword.toLowerCase()));
      const uniqueUsers = [...new Set(matches.map((watch) => watch.userId))];

      await Promise.all(
        uniqueUsers.map((userId) =>
          this.botService.sendMessage(
            userId,
            `"${chatLabel}" chatida siz kuzatayotgan so‘z topildi:\n${text}`,
          ),
        ),
      );
    } catch (error) {
      this.logError(`Failed to inspect watcher message in chat ${ctx.chat.id}`, error);
    }
  }

  private async sendDailyDigest(): Promise<void> {
    const snapshots = [...this.digestBuffer.entries()];
    this.digestBuffer.clear();

    await Promise.all(
      snapshots.map(async ([chatId, entries]) => {
        if (!entries.length) {
          return;
        }

        const body = entries
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((entry) => `- ${entry.message}`)
          .join('\n');

        await this.botService.sendMessage(chatId, `Kunlik !muhim xabarlar:\n${body}`);
      }),
    );
  }

  private logError(message: string, error: unknown): void {
    const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    this.logger.error(`${message}. ${details}`);
  }

  private getIncomingMessage(ctx: Context): { text?: string } | undefined {
    return (ctx.message ?? ctx.channelPost) as { text?: string } | undefined;
  }

  private resolveSenderLabel(ctx: Context): string {
    if (ctx.from) {
      return ctx.from.username ?? ctx.from.first_name;
    }

    const channelPost = ctx.channelPost as { sender_chat?: { title?: string } } | undefined;
    return channelPost?.sender_chat?.title ?? 'Kanal';
  }
}
