import { Injectable, Logger } from '@nestjs/common';
import { Context } from 'telegraf';

@Injectable()
export class AdminGuard {
  private readonly logger = new Logger(AdminGuard.name);

  async canActivate(ctx: Context): Promise<boolean> {
    const chat = ctx.chat;
    const from = ctx.from;

    if (!chat || !from) {
      return false;
    }

    if (chat.type === 'private') {
      return true;
    }

    try {
      const member = await ctx.telegram.getChatMember(chat.id, from.id);
      const isAdmin = ['creator', 'administrator'].includes(member.status);

      if (!isAdmin) {
        await ctx.reply('Bu buyruq faqat guruh adminlari uchun mavjud.');
      }

      return isAdmin;
    } catch (error) {
      const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      this.logger.error(`Failed to validate admin status for chat ${chat.id}: ${details}`);
      return false;
    }
  }
}
