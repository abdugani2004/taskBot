import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['userId', 'chatId', 'keyword'], { unique: true })
export class WatchKeyword {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'bigint' })
  userId!: number;

  @Column({ type: 'bigint' })
  chatId!: number;

  @Column({ type: 'varchar', length: 100 })
  keyword!: string;
}
