import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['chatId', 'word'], { unique: true })
export class BannedWord {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'bigint' })
  chatId!: number;

  @Column({ type: 'varchar', length: 120 })
  word!: string;

  @Column({ type: 'varchar', length: 20, default: 'warn' })
  action!: 'delete' | 'warn' | 'mute';
}
