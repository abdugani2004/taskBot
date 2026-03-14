import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { IsDateString, IsNotEmpty, Matches, validateOrReject } from 'class-validator';
import * as cron from 'node-cron';
import { LessThanOrEqual, Repository } from 'typeorm';
import { Context } from 'telegraf';
import { BotService } from '../bot/bot.service';
import { ScheduledMessage } from './scheduled-message.entity';

class ScheduleDto {
  @Matches(/^\d{2}:\d{2}$/)
  time!: string;

  @IsDateString()
  date!: string;

  @IsNotEmpty()
  message!: string;
}

class RemindDto {
  @Matches(/^\d+[mhd]$/)
  offset!: string;

  @IsNotEmpty()
  message!: string;
}

@Injectable()
export class SchedulerService {
  private readonly logger = new Logger(SchedulerService.name);

  constructor(
    @InjectRepository(ScheduledMessage)
    private readonly scheduledRepository: Repository<ScheduledMessage>,
    @Inject(forwardRef(() => BotService))
    private readonly botService: BotService,
  ) {
    cron.schedule('* * * * *', () => {
      void this.processDueMessages();
    });
  }

  async schedule(ctx: Context, payload: string): Promise<void> {
    if (!ctx.chat || !ctx.from) {
      return;
    }

    const parts = payload.trim().split(' ');
    const dto = plainToInstance(ScheduleDto, {
      time: parts[0],
      date: parts[1],
      message: parts.slice(2).join(' '),
    });

    try {
      await validateOrReject(dto);
      const sendAt = new Date(`${dto.date}T${dto.time}:00`);
      if (Number.isNaN(sendAt.getTime()) || sendAt.getTime() <= Date.now()) {
        await ctx.reply('Rejalashtirilgan vaqt hozirgi vaqtdan keyin bo‘lishi kerak.');
        return;
      }

      const entity = this.scheduledRepository.create({
        userId: ctx.from.id,
        chatId: ctx.chat.id,
        message: dto.message,
        sendAt,
        sent: false,
      });
      const saved = await this.scheduledRepository.save(entity);
      await ctx.reply(`Xabar rejalashtirildi. ID: #${saved.id}\nVaqt: ${sendAt.toISOString()}`);
    } catch (error) {
      if (Array.isArray(error)) {
        await ctx.reply('Foydalanish: /schedule HH:MM YYYY-MM-DD [xabar]');
        return;
      }

      this.logError(`Failed to schedule message in chat ${ctx.chat.id}`, error);
      await ctx.reply('Hozir rejalashtirilgan xabarni saqlab bo‘lmadi.');
    }
  }

  async remind(ctx: Context, payload: string): Promise<void> {
    if (!ctx.chat || !ctx.from) {
      return;
    }

    const parts = payload.trim().split(' ');
    const dto = plainToInstance(RemindDto, {
      offset: parts[0],
      message: parts.slice(1).join(' '),
    });

    try {
      await validateOrReject(dto);
      const sendAt = new Date(Date.now() + this.parseOffset(dto.offset));
      const entity = this.scheduledRepository.create({
        userId: ctx.from.id,
        chatId: ctx.chat.id,
        message: dto.message,
        sendAt,
        sent: false,
      });
      const saved = await this.scheduledRepository.save(entity);
      await ctx.reply(`Eslatma qo‘yildi. ID: #${saved.id}\nVaqt: ${sendAt.toISOString()}`);
    } catch (error) {
      if (Array.isArray(error)) {
        await ctx.reply('Foydalanish: /remind [Xm|Xh|Xd] [xabar]');
        return;
      }

      this.logError(`Failed to create reminder in chat ${ctx.chat.id}`, error);
      await ctx.reply('Hozir eslatmani saqlab bo‘lmadi.');
    }
  }

  async list(ctx: Context): Promise<void> {
    if (!ctx.chat) {
      return;
    }

    try {
      const items = await this.scheduledRepository.find({
        where: { chatId: ctx.chat.id, sent: false },
        order: { sendAt: 'ASC' },
        take: 20,
      });

      if (!items.length) {
        await ctx.reply('Kutilayotgan xabarlar yo‘q.');
        return;
      }

      const lines = items.map((item) => `#${item.id} ${item.sendAt.toISOString()} ${item.message}`);
      await ctx.reply(`Kutilayotgan xabarlar:\n${lines.join('\n')}`);
    } catch (error) {
      this.logError(`Failed to list schedules in chat ${ctx.chat.id}`, error);
      await ctx.reply('Hozir rejalashtirilgan xabarlarni olib bo‘lmadi.');
    }
  }

  async cancel(ctx: Context, rawId: string): Promise<void> {
    if (!ctx.chat || !ctx.from) {
      return;
    }

    const id = Number(rawId);
    if (!id) {
      await ctx.reply('Foydalanish: /cancel [id]');
      return;
    }

    try {
      const result = await this.scheduledRepository.delete({
        id,
        chatId: ctx.chat.id,
        userId: ctx.from.id,
        sent: false,
      });

      if (!result.affected) {
        await ctx.reply(`#${id} uchun faol reja topilmadi.`);
        return;
      }

      await ctx.reply(`Rejalashtirilgan xabar bekor qilindi: #${id}.`);
    } catch (error) {
      this.logError(`Failed to cancel schedule ${id}`, error);
      await ctx.reply('Hozir bu rejani bekor qilib bo‘lmadi.');
    }
  }

  private async processDueMessages(): Promise<void> {
    try {
      const due = await this.scheduledRepository.find({
        where: {
          sent: false,
          sendAt: LessThanOrEqual(new Date()),
        },
        order: { sendAt: 'ASC' },
        take: 50,
      });

      for (const item of due) {
        await this.botService.sendMessage(item.chatId, item.message);
        item.sent = true;
        await this.scheduledRepository.save(item);
      }
    } catch (error) {
      this.logError('Failed to process due scheduled messages', error);
    }
  }

  private parseOffset(offset: string): number {
    const amount = Number(offset.slice(0, -1));
    const unit = offset.slice(-1);

    switch (unit) {
      case 'm':
        return amount * 60_000;
      case 'h':
        return amount * 3_600_000;
      case 'd':
        return amount * 86_400_000;
      default:
        return 0;
    }
  }

  private logError(message: string, error: unknown): void {
    const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    this.logger.error(`${message}. ${details}`);
  }
}
