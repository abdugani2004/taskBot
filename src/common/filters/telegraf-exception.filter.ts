import { Injectable, Logger } from '@nestjs/common';
import { Context, MiddlewareFn } from 'telegraf';

@Injectable()
export class TelegrafExceptionFilter {
  private readonly logger = new Logger(TelegrafExceptionFilter.name);

  wrap(): MiddlewareFn<Context> {
    return async (ctx, next) => {
      try {
        await next();
      } catch (error) {
        await this.handle(error, ctx);
      }
    };
  }

  async handle(error: unknown, ctx?: Context): Promise<void> {
    const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    this.logger.error(`Telegraf update failed: ${details}`);

    if (!ctx) {
      return;
    }

    try {
      await ctx.reply('Kutilmagan xatolik yuz berdi. Iltimos, qayta urinib ko‘ring.');
    } catch (replyError) {
      const replyDetails =
        replyError instanceof Error ? `${replyError.name}: ${replyError.message}` : String(replyError);
      this.logger.error(`Failed to send error reply: ${replyDetails}`);
    }
  }
}
