import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsInt, IsOptional, IsString, Matches, Max, Min, validateOrReject } from 'class-validator';
import { Repository } from 'typeorm';
import { Context, Markup } from 'telegraf';
import { BotService } from '../bot/bot.service';
import { BannedWord } from './banned-word.entity';
import { GroupSettings } from './group-settings.entity';
import { User } from './user.entity';

class WarnLimitDto {
  @IsInt()
  @Min(1)
  @Max(10)
  value!: number;
}

class MuteMinutesDto {
  @IsInt()
  @Min(1)
  @Max(1440)
  value!: number;
}

class LogChatDto {
  @IsOptional()
  @IsString()
  @Matches(/^-?\d+$/)
  value?: string;
}

class BannedWordDto {
  @IsString()
  @Matches(/^.{1,120}$/)
  word!: string;

  @IsOptional()
  @Matches(/^(delete|warn|mute)$/)
  action?: 'delete' | 'warn' | 'mute';
}

type CaptchaSession = {
  answer: number;
  chatId: number;
  userId: number;
  messageId: number;
  timeout: NodeJS.Timeout;
};

@Injectable()
export class AntiSpamService {
  private readonly logger = new Logger(AntiSpamService.name);
  private readonly messageWindow = new Map<string, number[]>();
  private readonly captchaSessions = new Map<string, CaptchaSession>();
  private readonly linkRegex = /(https?:\/\/|t\.me\/|www\.|@\w{5,})/i;

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(GroupSettings)
    private readonly settingsRepository: Repository<GroupSettings>,
    @InjectRepository(BannedWord)
    private readonly bannedWordRepository: Repository<BannedWord>,
    @Inject(forwardRef(() => BotService))
    private readonly botService: BotService,
  ) {}

  async inspectMessage(ctx: Context): Promise<void> {
    const message = ctx.message;
    if (!message || !('date' in message) || !ctx.chat || !ctx.from) {
      return;
    }

    if (!['group', 'supergroup'].includes(ctx.chat.type)) {
      return;
    }

    const settings = await this.getSettings(ctx.chat.id);
    const text = this.getMessageText(message as unknown as Record<string, unknown>);
    const isCommand = this.isTelegramCommand(message as unknown as Record<string, unknown>);

    await this.inspectFlood(ctx, settings.warnLimit);

    if (!text) {
      return;
    }

    if (!isCommand && !settings.linksAllowed && this.linkRegex.test(text)) {
      await this.deleteCurrentMessage(ctx);
      await this.issueWarn(ctx, 'Guruhga link yoki reklama yuborish mumkin emas.');
      return;
    }

    const bannedWord = isCommand ? null : await this.findTriggeredBannedWord(ctx.chat.id, text);
    if (!bannedWord) {
      return;
    }

    await this.deleteCurrentMessage(ctx);

    if (bannedWord.action === 'delete') {
      await ctx.reply(`"${bannedWord.word}" so'zi taqiqlangan. Xabar o'chirildi.`);
      await this.logModerationEvent(
        ctx.chat.id,
        `O'chirildi: ${this.formatActor(ctx)} taqiqlangan so'z ishlatdi (${bannedWord.word}).`,
      );
      return;
    }

    if (bannedWord.action === 'mute') {
      await this.applyMute(ctx.chat.id, ctx.from.id, settings.muteMinutes, `Taqiqlangan so'z: ${bannedWord.word}`);
      await ctx.reply(
        `${this.formatActor(ctx)} taqiqlangan so'z ishlatgani uchun ${settings.muteMinutes} daqiqaga mute qilindi.`,
      );
      return;
    }

    await this.issueWarn(ctx, `Taqiqlangan so'z ishlatildi: ${bannedWord.word}.`);
  }

  async handleNewMembers(ctx: Context): Promise<void> {
    const message = ctx.message;
    if (!message || !('new_chat_members' in message) || !ctx.chat) {
      return;
    }

    const settings = await this.getSettings(ctx.chat.id);
    if (!settings.captchaEnabled) {
      return;
    }

    for (const member of message.new_chat_members) {
      if (member.is_bot) {
        continue;
      }

      const a = this.randomBetween(1, 9);
      const b = this.randomBetween(1, 9);
      const answer = a + b;
      const options = this.shuffle([answer, answer + 1, answer + 2, Math.max(0, answer - 1)]).slice(0, 4);
      const buttons = options.map((value) =>
        Markup.button.callback(String(value), `captcha:${ctx.chat!.id}:${member.id}:${value}`),
      );

      try {
        const sent = await ctx.reply(
          `Xush kelibsiz, ${member.first_name}. Guruhda qolish uchun 60 soniya ichida ${a} + ${b} ni yeching.`,
          Markup.inlineKeyboard(buttons),
        );
        const key = `${ctx.chat.id}:${member.id}`;
        const timeout = setTimeout(() => {
          void this.expireCaptcha(key);
        }, 60000);

        this.captchaSessions.set(key, {
          answer,
          chatId: ctx.chat.id,
          userId: member.id,
          messageId: sent.message_id,
          timeout,
        });
      } catch (error) {
        this.logError(`Failed to send captcha in chat ${ctx.chat.id}`, error);
      }
    }
  }

  async handleCaptchaAnswer(ctx: Context): Promise<void> {
    const callbackQuery = ctx.callbackQuery;
    if (!callbackQuery || !('data' in callbackQuery) || typeof callbackQuery.data !== 'string') {
      return;
    }

    if (!callbackQuery.data.startsWith('captcha:')) {
      return;
    }

    const [, chatIdRaw, userIdRaw, selectedRaw] = callbackQuery.data.split(':');
    const chatId = Number(chatIdRaw);
    const userId = Number(userIdRaw);
    const selected = Number(selectedRaw);
    const actorId = ctx.from?.id;
    const key = `${chatId}:${userId}`;
    const session = this.captchaSessions.get(key);

    if (!session || actorId !== userId) {
      await ctx.answerCbQuery('Bu captcha siz uchun emas.', { show_alert: true });
      return;
    }

    clearTimeout(session.timeout);
    this.captchaSessions.delete(key);

    if (selected === session.answer) {
      await ctx.answerCbQuery("To'g'ri javob.");
      try {
        await ctx.telegram.deleteMessage(session.chatId, session.messageId);
      } catch (error) {
        this.logError(`Failed to delete solved captcha message in ${session.chatId}`, error);
      }
      return;
    }

    await ctx.answerCbQuery("Noto'g'ri javob. Siz guruhdan chiqarilasiz.", { show_alert: true });
    await this.kickUser(session.chatId, session.userId, "Captcha savoliga noto'g'ri javob berdi.");
  }

  async showSettings(ctx: Context): Promise<void> {
    if (!ctx.chat) {
      return;
    }

    const text = await this.buildSettingsText(ctx.chat.id);
    await ctx.reply(text, this.buildSettingsKeyboard());
  }

  async handleSettingsCallback(ctx: Context): Promise<void> {
    const callbackQuery = ctx.callbackQuery;
    if (!callbackQuery || !('data' in callbackQuery) || typeof callbackQuery.data !== 'string') {
      return;
    }

    if (!callbackQuery.data.startsWith('settings:') || !ctx.chat || !ctx.from) {
      return;
    }

    const isAdmin = await this.isAdminActor(ctx);
    if (!isAdmin) {
      await ctx.answerCbQuery('Bu panel faqat adminlar uchun.', { show_alert: true });
      return;
    }

    const action = callbackQuery.data.replace('settings:', '');
    const settings = await this.getSettings(ctx.chat.id);

    switch (action) {
      case 'warn_inc':
        settings.warnLimit = Math.min(settings.warnLimit + 1, 10);
        break;
      case 'warn_dec':
        settings.warnLimit = Math.max(settings.warnLimit - 1, 1);
        break;
      case 'mute_inc':
        settings.muteMinutes = Math.min(settings.muteMinutes + 5, 1440);
        break;
      case 'mute_dec':
        settings.muteMinutes = Math.max(settings.muteMinutes - 5, 1);
        break;
      case 'links_toggle':
        settings.linksAllowed = !settings.linksAllowed;
        break;
      case 'captcha_toggle':
        settings.captchaEnabled = !settings.captchaEnabled;
        break;
      case 'refresh':
        break;
      default:
        await ctx.answerCbQuery("Noma'lum amal.");
        return;
    }

    try {
      if (action !== 'refresh') {
        await this.settingsRepository.save(settings);
      }
      const text = await this.buildSettingsText(ctx.chat.id);
      await ctx.editMessageText(text, this.buildSettingsKeyboard());
      await ctx.answerCbQuery("Sozlama yangilandi.");
    } catch (error) {
      this.logError(`Failed to handle settings callback ${action} in chat ${ctx.chat.id}`, error);
      await ctx.answerCbQuery("Sozlamani yangilab bo'lmadi.", { show_alert: true });
    }
  }

  async setWarnLimit(ctx: Context, rawValue: string): Promise<void> {
    if (!ctx.chat) {
      return;
    }

    const dto = new WarnLimitDto();
    dto.value = Number(rawValue);
    await validateOrReject(dto);

    const settings = await this.getSettings(ctx.chat.id);
    settings.warnLimit = dto.value;

    try {
      await this.settingsRepository.save(settings);
      await ctx.reply(`Ogohlantirish limiti ${dto.value} ga o'zgartirildi.`);
    } catch (error) {
      this.logError(`Failed to save warn limit for chat ${ctx.chat.id}`, error);
      await ctx.reply("Hozir ogohlantirish limitini yangilab bo'lmadi.");
    }
  }

  async setMuteMinutes(ctx: Context, rawValue: string): Promise<void> {
    if (!ctx.chat) {
      return;
    }

    const dto = new MuteMinutesDto();
    dto.value = Number(rawValue);
    await validateOrReject(dto);

    const settings = await this.getSettings(ctx.chat.id);
    settings.muteMinutes = dto.value;

    try {
      await this.settingsRepository.save(settings);
      await ctx.reply(`Mute vaqti ${dto.value} daqiqaga o'zgartirildi.`);
    } catch (error) {
      this.logError(`Failed to save mute minutes for chat ${ctx.chat.id}`, error);
      await ctx.reply("Hozir mute vaqtini yangilab bo'lmadi.");
    }
  }

  async setLogChat(ctx: Context, rawValue: string): Promise<void> {
    if (!ctx.chat) {
      return;
    }

    const dto = new LogChatDto();
    dto.value = rawValue?.trim();
    await validateOrReject(dto);

    const settings = await this.getSettings(ctx.chat.id);
    settings.logChatId = dto.value ? Number(dto.value) : null;

    try {
      await this.settingsRepository.save(settings);
      await ctx.reply(
        settings.logChatId
          ? `Log chat saqlandi: ${settings.logChatId}`
          : "Log chat o'chirildi.",
      );
    } catch (error) {
      this.logError(`Failed to save log chat for ${ctx.chat.id}`, error);
      await ctx.reply("Hozir log chatni saqlab bo'lmadi.");
    }
  }

  async toggleLinks(ctx: Context): Promise<void> {
    if (!ctx.chat) {
      return;
    }

    const settings = await this.getSettings(ctx.chat.id);
    settings.linksAllowed = !settings.linksAllowed;

    try {
      await this.settingsRepository.save(settings);
      await ctx.reply(`Link filtri ${settings.linksAllowed ? "o'chirildi" : 'yoqildi'}.`);
    } catch (error) {
      this.logError(`Failed to toggle links for chat ${ctx.chat.id}`, error);
      await ctx.reply("Hozir link filtrini yangilab bo'lmadi.");
    }
  }

  async addBannedWord(ctx: Context, payload: string): Promise<void> {
    if (!ctx.chat) {
      return;
    }

    const [wordRaw, actionRaw] = payload.trim().split(/\s+/);
    const dto = new BannedWordDto();
    dto.word = (wordRaw ?? '').toLowerCase();
    dto.action = actionRaw as 'delete' | 'warn' | 'mute' | undefined;
    await validateOrReject(dto);

    try {
      const entity = this.bannedWordRepository.create({
        chatId: ctx.chat.id,
        word: dto.word,
        action: dto.action ?? 'warn',
      });
      await this.bannedWordRepository.save(entity);
      await ctx.reply(`"${dto.word}" so'zi taqiqlangan ro'yxatga qo'shildi. Amal: ${entity.action}`);
    } catch (error) {
      this.logError(`Failed to add banned word in chat ${ctx.chat.id}`, error);
      await ctx.reply("Bu so'zni qo'shib bo'lmadi. Balki allaqachon mavjuddir.");
    }
  }

  async removeBannedWord(ctx: Context, word: string): Promise<void> {
    if (!ctx.chat) {
      return;
    }

    const normalized = word.trim().toLowerCase();
    if (!normalized) {
      await ctx.reply("Foydalanish: /removebadword [so'z]");
      return;
    }

    try {
      const result = await this.bannedWordRepository.delete({
        chatId: ctx.chat.id,
        word: normalized,
      });
      await ctx.reply(result.affected ? `"${normalized}" ro'yxatdan olib tashlandi.` : "Bunday so'z topilmadi.");
    } catch (error) {
      this.logError(`Failed to remove banned word in chat ${ctx.chat.id}`, error);
      await ctx.reply("Hozir taqiqlangan so'zni o'chirib bo'lmadi.");
    }
  }

  async listBannedWords(ctx: Context): Promise<void> {
    if (!ctx.chat) {
      return;
    }

    try {
      const items = await this.bannedWordRepository.find({
        where: { chatId: ctx.chat.id },
        order: { word: 'ASC' },
        take: 50,
      });

      if (!items.length) {
        await ctx.reply("Taqiqlangan so'zlar ro'yxati bo'sh.");
        return;
      }

      const lines = items.map((item) => `- ${item.word} (${item.action})`);
      await ctx.reply(`Taqiqlangan so'zlar:\n${lines.join('\n')}`);
    } catch (error) {
      this.logError(`Failed to list banned words in chat ${ctx.chat.id}`, error);
      await ctx.reply("Hozir ro'yxatni olib bo'lmadi.");
    }
  }

  async reportMessage(ctx: Context): Promise<void> {
    const message = ctx.message as { reply_to_message?: Record<string, unknown>; message_id?: number } | undefined;
    if (!ctx.chat || !ctx.from || !message?.reply_to_message) {
      await ctx.reply("Foydalanish: biror xabarga reply qilib /report yozing.");
      return;
    }

    const settings = await this.getSettings(ctx.chat.id);
    const target = message.reply_to_message as {
      message_id?: number;
      text?: string;
      caption?: string;
      from?: { id?: number; username?: string; first_name?: string };
    };
    const targetName = target.from?.username ?? target.from?.first_name ?? 'noma`lum foydalanuvchi';
    const snippet = (target.text ?? target.caption ?? 'Matnsiz xabar').slice(0, 300);

    const logMessage = [
      'Yangi report:',
      `Chat: ${ctx.chat.id}`,
      `Reporter: ${this.formatActor(ctx)}`,
      `Nishon: ${targetName}${target.from?.id ? ` (${target.from.id})` : ''}`,
      `Xabar: ${snippet}`,
      target.message_id ? `Message ID: ${target.message_id}` : undefined,
    ]
      .filter(Boolean)
      .join('\n');

    if (settings.logChatId) {
      await this.botService.sendMessage(settings.logChatId, logMessage);
      await ctx.reply('Report admin log chatga yuborildi.');
      return;
    }

    await ctx.reply("Log chat o'rnatilmagan. Avval /setlogchat [chat_id] orqali log chat belgilang.");
  }

  private async inspectFlood(ctx: Context, warnLimit: number): Promise<void> {
    if (!ctx.chat || !ctx.from) {
      return;
    }

    const key = `${ctx.chat.id}:${ctx.from.id}`;
    const now = Date.now();
    const timestamps = this.messageWindow.get(key) ?? [];
    const recent = timestamps.filter((timestamp) => now - timestamp <= 5000);
    recent.push(now);
    this.messageWindow.set(key, recent);

    if (recent.length > 5) {
      await this.issueWarn(ctx, 'Siz juda tez xabar yuboryapsiz. Biroz sekinroq yozing.');
      this.messageWindow.set(key, []);
      await this.logModerationEvent(
        ctx.chat.id,
        `Flood: ${this.formatActor(ctx)} 5 soniyada 5 tadan ko'p xabar yubordi. Limit: ${warnLimit}.`,
      );
    }
  }

  private async issueWarn(ctx: Context, reason: string): Promise<void> {
    if (!ctx.chat || !ctx.from) {
      return;
    }

    const settings = await this.getSettings(ctx.chat.id);
    const user = await this.getOrCreateUser(ctx.chat.id, ctx.from.id, ctx.from.username);
    user.warns += 1;

    try {
      await this.userRepository.save(user);
    } catch (error) {
      this.logError(`Failed to persist warn for user ${ctx.from.id} in chat ${ctx.chat.id}`, error);
    }

    if (user.warns > settings.warnLimit) {
      await this.kickUser(ctx.chat.id, ctx.from.id, `Ogohlantirish limiti oshib ketdi (${settings.warnLimit}).`);
      return;
    }

    if (user.warns === settings.warnLimit) {
      await this.applyMute(ctx.chat.id, ctx.from.id, settings.muteMinutes, reason);
      await ctx.reply(
        `${reason}\nLimitga yetildi. ${this.formatActor(ctx)} ${settings.muteMinutes} daqiqaga mute qilindi.`,
      );
      return;
    }

    await ctx.reply(`${reason}\nOgohlantirish: ${user.warns}/${settings.warnLimit}.`);
    await this.logModerationEvent(
      ctx.chat.id,
      `Ogohlantirish: ${this.formatActor(ctx)} -> ${user.warns}/${settings.warnLimit}. Sabab: ${reason}`,
    );
  }

  private async applyMute(chatId: number, userId: number, muteMinutes: number, reason: string): Promise<void> {
    const untilDate = Math.floor(Date.now() / 1000) + muteMinutes * 60;

    try {
      const telegram = this.botService.getBot().telegram;
      await telegram.restrictChatMember(chatId, userId, {
        permissions: {
          can_send_messages: false,
          can_send_audios: false,
          can_send_documents: false,
          can_send_photos: false,
          can_send_videos: false,
          can_send_video_notes: false,
          can_send_voice_notes: false,
          can_send_polls: false,
          can_send_other_messages: false,
          can_add_web_page_previews: false,
          can_change_info: false,
          can_invite_users: false,
          can_pin_messages: false,
          can_manage_topics: false,
        },
        until_date: untilDate,
      });
      await this.logModerationEvent(
        chatId,
        `Mute: user ${userId} ${muteMinutes} daqiqaga mute qilindi. Sabab: ${reason}`,
      );
    } catch (error) {
      this.logError(`Failed to mute user ${userId} in chat ${chatId}`, error);
    }
  }

  private async getOrCreateUser(chatId: number, telegramId: number, username?: string): Promise<User> {
    try {
      const existing = await this.userRepository.findOne({
        where: { chatId, telegramId },
      });

      if (existing) {
        existing.username = username ?? existing.username;
        return existing;
      }

      return this.userRepository.create({
        chatId,
        telegramId,
        username: username ?? null,
        warns: 0,
      });
    } catch (error) {
      this.logError(`Failed to load user ${telegramId} in chat ${chatId}`, error);
      return this.userRepository.create({
        chatId,
        telegramId,
        username: username ?? null,
        warns: 0,
      });
    }
  }

  private async getSettings(chatId: number): Promise<GroupSettings> {
    try {
      const existing = await this.settingsRepository.findOne({ where: { chatId } });
      if (existing) {
        return existing;
      }

      const created = this.settingsRepository.create({
        chatId,
        warnLimit: 3,
        linksAllowed: false,
        captchaEnabled: true,
        muteMinutes: 30,
        logChatId: null,
      });
      return await this.settingsRepository.save(created);
    } catch (error) {
      this.logError(`Failed to load settings for chat ${chatId}`, error);
      return this.settingsRepository.create({
        chatId,
        warnLimit: 3,
        linksAllowed: false,
        captchaEnabled: true,
        muteMinutes: 30,
        logChatId: null,
      });
    }
  }

  private async findTriggeredBannedWord(chatId: number, text: string): Promise<BannedWord | null> {
    try {
      const items = await this.bannedWordRepository.find({
        where: { chatId },
      });
      const normalizedText = text.toLowerCase();
      return items.find((item) => normalizedText.includes(item.word.toLowerCase())) ?? null;
    } catch (error) {
      this.logError(`Failed to inspect banned words in chat ${chatId}`, error);
      return null;
    }
  }

  private async expireCaptcha(key: string): Promise<void> {
    const session = this.captchaSessions.get(key);
    if (!session) {
      return;
    }

    this.captchaSessions.delete(key);
    await this.kickUser(session.chatId, session.userId, 'Captcha vaqti tugadi.');
  }

  private async kickUser(chatId: number, userId: number, reason: string): Promise<void> {
    try {
      await this.userRepository.update({ chatId, telegramId: userId }, { warns: 0 });
    } catch (error) {
      this.logError(`Failed to reset warns for user ${userId} in chat ${chatId}`, error);
    }

    try {
      const telegram = this.botService.getBot().telegram;
      await telegram.banChatMember(chatId, userId, undefined, { revoke_messages: true });
      await telegram.unbanChatMember(chatId, userId, { only_if_banned: true });
      await telegram.sendMessage(chatId, `Foydalanuvchi ${userId} guruhdan chiqarildi.\nSabab: ${reason}`);
      await this.logModerationEvent(chatId, `Kick: user ${userId} guruhdan chiqarildi. Sabab: ${reason}`);
    } catch (error) {
      this.logError(`Failed to remove user ${userId} from chat ${chatId}`, error);
    }
  }

  private async logModerationEvent(chatId: number, message: string): Promise<void> {
    const settings = await this.getSettings(chatId);
    if (!settings.logChatId) {
      return;
    }

    await this.botService.sendMessage(settings.logChatId, `[MOD LOG ${chatId}]\n${message}`);
  }

  private async buildSettingsText(chatId: number): Promise<string> {
    const settings = await this.getSettings(chatId);
    const bannedWordsCount = await this.bannedWordRepository.count({
      where: { chatId },
    });

    return [
      `Guruh sozlamalari (${chatId}):`,
      `Ogohlantirish limiti: ${settings.warnLimit}`,
      `Mute vaqti: ${settings.muteMinutes} daqiqa`,
      `Link filtri: ${settings.linksAllowed ? "o'chiq" : 'yoqilgan'}`,
      `Captcha: ${settings.captchaEnabled ? 'yoqilgan' : "o'chiq"}`,
      `Log chat: ${settings.logChatId ?? "o'rnatilmagan"}`,
      `Taqiqlangan so'zlar: ${bannedWordsCount} ta`,
      '',
      "Tez boshqaruv tugmalari pastda. Log chat va banned words uchun commandlardan foydalaning.",
    ].join('\n');
  }

  private buildSettingsKeyboard() {
    return Markup.inlineKeyboard([
      [
        Markup.button.callback('Warn -', 'settings:warn_dec'),
        Markup.button.callback('Warn +', 'settings:warn_inc'),
      ],
      [
        Markup.button.callback('Mute -5m', 'settings:mute_dec'),
        Markup.button.callback('Mute +5m', 'settings:mute_inc'),
      ],
      [
        Markup.button.callback('Link filter', 'settings:links_toggle'),
        Markup.button.callback('Captcha', 'settings:captcha_toggle'),
      ],
      [Markup.button.callback('Yangilash', 'settings:refresh')],
    ]);
  }

  private async isAdminActor(ctx: Context): Promise<boolean> {
    if (!ctx.chat || !ctx.from) {
      return false;
    }

    if (ctx.chat.type === 'private') {
      return true;
    }

    try {
      const member = await ctx.telegram.getChatMember(ctx.chat.id, ctx.from.id);
      return ['creator', 'administrator'].includes(member.status);
    } catch (error) {
      this.logError(`Failed to check admin state in chat ${ctx.chat.id}`, error);
      return false;
    }
  }

  private formatActor(ctx: Context): string {
    if (!ctx.from) {
      return 'noma`lum foydalanuvchi';
    }

    return ctx.from.username ? `@${ctx.from.username}` : ctx.from.first_name;
  }

  private getMessageText(message: Record<string, unknown>): string | null {
    if (typeof message.text === 'string' && message.text.trim()) {
      return message.text;
    }

    if (typeof message.caption === 'string' && message.caption.trim()) {
      return message.caption;
    }

    return null;
  }

  private isTelegramCommand(message: Record<string, unknown>): boolean {
    if (typeof message.text !== 'string' || !message.text.startsWith('/')) {
      return false;
    }

    const entities = Array.isArray(message.entities)
      ? (message.entities as Array<{ type?: string; offset?: number; length?: number }>)
      : [];

    return entities.some((entity) => entity.type === 'bot_command' && entity.offset === 0);
  }

  private async deleteCurrentMessage(ctx: Context): Promise<void> {
    const message = ctx.message as { message_id?: number } | undefined;
    if (!message?.message_id) {
      return;
    }

    try {
      await ctx.deleteMessage(message.message_id);
    } catch (error) {
      this.logError(`Failed to delete message in ${ctx.chat?.id}`, error);
    }
  }

  private randomBetween(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  private shuffle(values: number[]): number[] {
    return [...new Set(values)].sort(() => Math.random() - 0.5);
  }

  private logError(message: string, error: unknown): void {
    const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    this.logger.error(`${message}. ${details}`);
  }
}
