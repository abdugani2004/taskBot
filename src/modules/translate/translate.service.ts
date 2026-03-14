import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { InlineQueryResultArticle } from '@telegraf/types/inline';
import { Context } from 'telegraf';

@Injectable()
export class TranslateService {
  private readonly logger = new Logger(TranslateService.name);
  private readonly libreTranslateUrl: string;

  constructor(private readonly configService: ConfigService) {
    this.libreTranslateUrl =
      this.configService.get<string>('LIBRETRANSLATE_URL') ?? 'https://libretranslate.com/translate';
  }

  async translateCommand(ctx: Context, text: string): Promise<void> {
    if (!text.trim()) {
      await ctx.reply('Foydalanish: /translate [matn]');
      return;
    }

    try {
      const translated = await this.translateToUzbek(text);
      await ctx.reply(translated);
    } catch (error) {
      this.logError('Translation command failed', error);
      await ctx.reply('Hozir tarjima xizmati ishlamayapti.');
    }
  }

  async handleInlineQuery(ctx: Context): Promise<void> {
    if (!ctx.inlineQuery?.query) {
      return;
    }

    try {
      const translated = await this.translateToUzbek(ctx.inlineQuery.query);
      const result: InlineQueryResultArticle = {
        type: 'article',
        id: `${Date.now()}`,
        title: 'O‘zbekchaga tarjima',
        description: translated.slice(0, 100),
        input_message_content: {
          message_text: translated,
        },
      };
      await ctx.answerInlineQuery([result], { cache_time: 0, is_personal: true });
    } catch (error) {
      this.logError('Inline translation failed', error);
    }
  }

  private async translateToUzbek(text: string): Promise<string> {
    const source = this.detectLanguage(text);
    const response = await fetch(this.libreTranslateUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        q: text,
        source,
        target: 'uz',
        format: 'text',
      }),
    });

    if (!response.ok) {
      throw new Error(`LibreTranslate request failed with status ${response.status}`);
    }

    const payload = (await response.json()) as { translatedText?: string };
    return this.withBasicUzbekSpellFix(payload.translatedText ?? text);
  }

  private detectLanguage(text: string): 'ru' | 'en' {
    return /[А-Яа-яЁё]/.test(text) ? 'ru' : 'en';
  }

  private withBasicUzbekSpellFix(text: string): string {
    return text
      .replace(/\bya\b/gi, 'ya')
      .replace(/\byo\b/gi, 'yo')
      .replace(/\bg\b/gi, "g'")
      .replace(/\bo\b/gi, "o'");
  }

  private logError(message: string, error: unknown): void {
    const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    this.logger.error(`${message}. ${details}`);
  }
}
