import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SavedFile } from './files.entity';
import { FilesService } from './files.service';

@Module({
  imports: [TypeOrmModule.forFeature([SavedFile])],
  providers: [FilesService],
  exports: [FilesService],
})
export class FilesModule {}
