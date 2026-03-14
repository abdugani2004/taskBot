import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { Context, Telegraf } from 'telegraf';
import { TelegrafExceptionFilter } from '../../common/filters/telegraf-exception.filter';
import { AdminGuard } from '../../common/guards/admin.guard';
import { AntiSpamService } from '../anti-spam/anti-spam.service';
import { FilesService } from '../files/files.service';
import { SchedulerService } from '../scheduler/scheduler.service';
import { WatcherService } from '../watcher/watcher.service';

@Injectable()
export class BotUpdate {
  private readonly logger = new Logger(BotUpdate.name);

  constructor(
    @Inject(forwardRef(() => AntiSpamService))
    private readonly antiSpamService: AntiSpamService,
    @Inject(forwardRef(() => WatcherService))
    private readonly watcherService: WatcherService,
    private readonly filesService: FilesService,
    @Inject(forwardRef(() => SchedulerService))
    private readonly schedulerService: SchedulerService,
    private readonly adminGuard: AdminGuard,
    private readonly exceptionFilter: TelegrafExceptionFilter,
  ) {}

  register(bot: Telegraf<Context>): void {
    bot.start((ctx) =>
      ctx.reply(
        [
          'Assalomu alaykum. Men TeleHelper Botman.',
          "Men guruh va kanallarda tartib saqlash, spamni to'xtatish, adminlarga yordam berish va foydali xabarlarni nazorat qilish uchun ishlayman.",
          '',
          'Asosiy vazifalarim:',
          "- spam, link va taqiqlangan so'zlarni nazorat qilish",
          '- yangi foydalanuvchilar uchun captcha berish',
          '- reportlarni admin logga yuborish',
          "- reminder va rejalashtirilgan e'lonlarni yuborish",
          '',
          'Tez boshlash:',
          '- /help - barcha buyruqlar',
          "- /report - reply qilingan xabarni adminlarga report qilish",
          '- /settings - guruh sozlamalarini ko\'rish',
          '- /files recent - oxirgi fayllarni ko\'rish',
          '',
          "Agar meni guruhga qo'shsangiz, admin huquqi berilganda ko'proq funksiyalar ishlaydi.",
        ].join('\n'),
      ),
    );

    bot.command('help', (ctx) =>
      ctx.reply(
        [
          'Asosiy buyruqlar:',
          "/report - xabarga reply qilib adminlarga shikoyat yuborish",
          '/watch [kalit_soz] - so\'zni kuzatishga qo\'shish',
          '/unwatch [kalit_soz] - kuzatuvni o\'chirish',
          '/mywatches - siz kuzatayotgan so\'zlar',
          '/find [qidiruv] - fayl qidirish',
          '/files [type|recent] - fayllar ro\'yxati',
          '/schedule HH:MM YYYY-MM-DD [xabar] - xabarni rejalashtirish',
          '/remind [Xm|Xh|Xd] [xabar] - eslatma qo\'yish',
          '/schedules - kutilayotgan xabarlar',
          '/cancel [id] - rejalashtirilgan xabarni bekor qilish',
          '',
          'Admin buyruqlari:',
          '/settings - sozlamalarni ko\'rish',
          '/setwarnlimit [n] - ogohlantirish limitini o\'zgartirish',
          '/setmutetime [daq] - mute vaqtini belgilash',
          '/togglelinks - link filtrini yoqish/o\'chirish',
          '/setlogchat [chat_id] - admin log chatni belgilash',
          "/addbadword [so'z] [delete|warn|mute] - taqiqlangan so'z qo'shish",
          "/removebadword [so'z] - taqiqlangan so'zni o'chirish",
          "/badwords - taqiqlangan so'zlar ro'yxati",
        ].join('\n'),
      ),
    );

    bot.command('report', (ctx) => this.wrap(ctx, () => this.antiSpamService.reportMessage(ctx)));
    bot.command('watch', (ctx) => this.wrap(ctx, () => this.watcherService.watch(ctx, this.commandArgs(ctx))));
    bot.command('unwatch', (ctx) =>
      this.wrap(ctx, () => this.watcherService.unwatch(ctx, this.commandArgs(ctx))),
    );
    bot.command('mywatches', (ctx) => this.wrap(ctx, () => this.watcherService.listWatches(ctx)));
    bot.command('find', (ctx) => this.wrap(ctx, () => this.filesService.find(ctx, this.commandArgs(ctx))));
    bot.command('files', (ctx) => this.wrap(ctx, () => this.filesService.list(ctx, this.commandArgs(ctx))));
    bot.command('schedule', (ctx) =>
      this.wrap(ctx, () => this.schedulerService.schedule(ctx, this.commandArgs(ctx))),
    );
    bot.command('remind', (ctx) =>
      this.wrap(ctx, () => this.schedulerService.remind(ctx, this.commandArgs(ctx))),
    );
    bot.command('schedules', (ctx) => this.wrap(ctx, () => this.schedulerService.list(ctx)));
    bot.command('cancel', (ctx) => this.wrap(ctx, () => this.schedulerService.cancel(ctx, this.commandArgs(ctx))));
    bot.command('settings', async (ctx) => {
      await this.withAdmin(ctx, () => this.antiSpamService.showSettings(ctx));
    });
    bot.command('setwarnlimit', async (ctx) => {
      await this.withAdmin(ctx, () => this.antiSpamService.setWarnLimit(ctx, this.commandArgs(ctx)));
    });
    bot.command('setmutetime', async (ctx) => {
      await this.withAdmin(ctx, () => this.antiSpamService.setMuteMinutes(ctx, this.commandArgs(ctx)));
    });
    bot.command('togglelinks', async (ctx) => {
      await this.withAdmin(ctx, () => this.antiSpamService.toggleLinks(ctx));
    });
    bot.command('setlogchat', async (ctx) => {
      await this.withAdmin(ctx, () => this.antiSpamService.setLogChat(ctx, this.commandArgs(ctx)));
    });
    bot.command('addbadword', async (ctx) => {
      await this.withAdmin(ctx, () => this.antiSpamService.addBannedWord(ctx, this.commandArgs(ctx)));
    });
    bot.command('removebadword', async (ctx) => {
      await this.withAdmin(ctx, () => this.antiSpamService.removeBannedWord(ctx, this.commandArgs(ctx)));
    });
    bot.command('badwords', async (ctx) => {
      await this.withAdmin(ctx, () => this.antiSpamService.listBannedWords(ctx));
    });

    bot.on('callback_query', (ctx) =>
      this.wrap(ctx, async () => {
        await this.antiSpamService.handleCaptchaAnswer(ctx);
        await this.antiSpamService.handleSettingsCallback(ctx);
      }),
    );
    bot.on('new_chat_members', (ctx) => this.wrap(ctx, () => this.antiSpamService.handleNewMembers(ctx)));
    bot.on('message', async (ctx) => {
      await this.wrap(ctx, async () => {
        await this.watcherService.inspectMessage(ctx);
        await this.filesService.captureMessage(ctx);
      });
    });
    bot.on('channel_post', async (ctx) => {
      await this.wrap(ctx, async () => {
        await this.watcherService.inspectMessage(ctx);
        await this.filesService.captureMessage(ctx);
      });
    });

    this.logger.log('Telegram handlers registered');
  }

  private commandArgs(ctx: Context): string {
    const message = ctx.message as { text?: string } | undefined;
    const text = message?.text ?? '';
    return text.split(' ').slice(1).join(' ').trim();
  }

  private async withAdmin(ctx: Context, action: () => Promise<void>): Promise<void> {
    await this.wrap(ctx, async () => {
      if (!(await this.adminGuard.canActivate(ctx))) {
        return;
      }
      await action();
    });
  }

  private async wrap(ctx: Context, handler: () => Promise<void>): Promise<void> {
    try {
      await handler();
    } catch (error) {
      await this.exceptionFilter.handle(error, ctx);
    }
  }
}
