import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class SavedFile {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 255 })
  fileId!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  fileName?: string | null;

  @Column({ type: 'varchar', length: 50 })
  fileType!: string;

  @Column({ type: 'bigint' })
  chatId!: number;

  @Column({ type: 'bigint' })
  sentBy!: number;

  @CreateDateColumn()
  createdAt!: Date;
}
