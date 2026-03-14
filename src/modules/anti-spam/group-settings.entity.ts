import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['chatId'], { unique: true })
export class GroupSettings {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'bigint' })
  chatId!: number;

  @Column({ type: 'int', default: 3 })
  warnLimit!: number;

  @Column({ type: 'boolean', default: false })
  linksAllowed!: boolean;

  @Column({ type: 'boolean', default: true })
  captchaEnabled!: boolean;

  @Column({ type: 'int', default: 30 })
  muteMinutes!: number;

  @Column({ type: 'bigint', nullable: true })
  logChatId?: number | null;
}
