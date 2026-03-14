import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['telegramId', 'chatId'], { unique: true })
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'bigint' })
  telegramId!: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  username?: string | null;

  @Column({ type: 'bigint' })
  chatId!: number;

  @Column({ type: 'int', default: 0 })
  warns!: number;
}
