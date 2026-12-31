import { Module } from '@nestjs/common';

import { AudiobookModule } from '../audiobook/audiobook.module';
import { BookModule } from '../book/book.module';
import { GarminTranscoderService } from './garmin-transcoder.service';
import { GarminController } from './garmin.controller';
import { GarminRepository } from './garmin.repository';
import { GarminService } from './garmin.service';

@Module({
  imports: [AudiobookModule, BookModule],
  controllers: [GarminController],
  providers: [GarminRepository, GarminService, GarminTranscoderService],
})
export class GarminModule {}
