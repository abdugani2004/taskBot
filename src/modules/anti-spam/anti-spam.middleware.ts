import { Injectable } from '@nestjs/common';
import { Context, MiddlewareFn } from 'telegraf';
import { AntiSpamService } from './anti-spam.service';

@Injectable()
export class AntiSpamMiddleware {
  constructor(private readonly antiSpamService: AntiSpamService) {}

  middleware(): MiddlewareFn<Context> {
    return async (ctx, next) => {
      await this.antiSpamService.inspectMessage(ctx);
      await next();
    };
  }
}
