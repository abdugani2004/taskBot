import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import { Context } from 'telegraf';
import { SavedFile } from './files.entity';

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    @InjectRepository(SavedFile)
    private readonly filesRepository: Repository<SavedFile>,
  ) {}

  async captureMessage(ctx: Context): Promise<void> {
    const message = this.getIncomingMessage(ctx);
    if (!message || !ctx.chat || ctx.chat.type === 'private') {
      return;
    }

    const payload = this.extractFilePayload(message as Record<string, any>);
    if (!payload) {
      return;
    }

    try {
      const file = this.filesRepository.create({
        fileId: payload.fileId,
        fileName: payload.fileName,
        fileType: payload.fileType,
        chatId: ctx.chat.id,
        sentBy: this.resolveSenderId(ctx),
      });
      await this.filesRepository.save(file);
    } catch (error) {
      this.logError(`Failed to save file metadata in chat ${ctx.chat.id}`, error);
    }
  }

  async find(ctx: Context, query: string): Promise<void> {
    if (!ctx.chat || !query) {
      await ctx.reply('Foydalanish: /find [qidiruv]');
      return;
    }

    try {
      const files = await this.filesRepository.find({
        where: [
          { chatId: ctx.chat.id, fileName: ILike(`%${query}%`) },
          { chatId: ctx.chat.id, fileType: ILike(`%${query}%`) },
        ],
        order: { createdAt: 'DESC' },
        take: 10,
      });
      await this.replyWithFiles(ctx, files, `"${query}" bo‘yicha topilgan fayllar:`);
    } catch (error) {
      this.logError(`Failed to search files in chat ${ctx.chat.id}`, error);
      await ctx.reply('Hozir fayllarni qidirib bo‘lmadi.');
    }
  }

  async list(ctx: Context, type: string): Promise<void> {
    if (!ctx.chat || !type) {
      await ctx.reply('Foydalanish: /files [type|recent]');
      return;
    }

    try {
      const files =
        type.toLowerCase() === 'recent'
          ? await this.filesRepository.find({
              where: { chatId: ctx.chat.id },
              order: { createdAt: 'DESC' },
              take: 10,
            })
          : await this.filesRepository.find({
              where: { chatId: ctx.chat.id, fileType: ILike(type.toLowerCase()) },
              order: { createdAt: 'DESC' },
              take: 10,
            });

      await this.replyWithFiles(ctx, files, `"${type}" bo‘yicha fayllar:`);
    } catch (error) {
      this.logError(`Failed to list files in chat ${ctx.chat.id}`, error);
      await ctx.reply('Hozir fayllar ro‘yxatini olib bo‘lmadi.');
    }
  }

  private extractFilePayload(
    message: Record<string, any>,
  ): { fileId: string; fileName: string | null; fileType: string } | null {
    if (message.document) {
      return {
        fileId: message.document.file_id,
        fileName: message.document.file_name ?? null,
        fileType: this.normalizeDocumentType(message.document.mime_type, message.document.file_name),
      };
    }

    if (message.photo?.length) {
      const photo = message.photo[message.photo.length - 1];
      return {
        fileId: photo.file_id,
        fileName: `photo_${photo.file_unique_id}.jpg`,
        fileType: 'photo',
      };
    }

    if (message.video) {
      return {
        fileId: message.video.file_id,
        fileName: message.video.file_name ?? `video_${message.video.file_unique_id}.mp4`,
        fileType: 'video',
      };
    }

    if (message.audio) {
      return {
        fileId: message.audio.file_id,
        fileName: message.audio.file_name ?? `audio_${message.audio.file_unique_id}.mp3`,
        fileType: 'audio',
      };
    }

    return null;
  }

  private getIncomingMessage(ctx: Context): Record<string, unknown> | undefined {
    return (ctx.message ?? ctx.channelPost) as Record<string, unknown> | undefined;
  }

  private resolveSenderId(ctx: Context): number {
    if (ctx.from?.id) {
      return ctx.from.id;
    }

    const senderChat = (ctx.channelPost as { sender_chat?: { id?: number } } | undefined)?.sender_chat;
    return senderChat?.id ?? 0;
  }

  private normalizeDocumentType(mimeType?: string, fileName?: string): string {
    if (mimeType?.includes('pdf') || fileName?.toLowerCase().endsWith('.pdf')) {
      return 'pdf';
    }

    return mimeType?.split('/')[0] ?? 'document';
  }

  private async replyWithFiles(ctx: Context, files: SavedFile[], title: string): Promise<void> {
    if (!files.length) {
      await ctx.reply('Hech qanday fayl topilmadi.');
      return;
    }

    const lines = files.map(
      (file) =>
        `#${file.id} ${file.fileType} ${file.fileName ?? 'unnamed'} (${file.createdAt.toISOString().slice(0, 10)})`,
    );
    await ctx.reply(`${title}\n${lines.join('\n')}`);
  }

  private logError(message: string, error: unknown): void {
    const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    this.logger.error(`${message}. ${details}`);
  }
}
