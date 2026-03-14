import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class ScheduledMessage {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'bigint' })
  userId!: number;

  @Column({ type: 'bigint' })
  chatId!: number;

  @Column({ type: 'text' })
  message!: string;

  @Column({ type: 'timestamp' })
  sendAt!: Date;

  @Column({ type: 'boolean', default: false })
  sent!: boolean;

  @CreateDateColumn()
  createdAt!: Date;
}
