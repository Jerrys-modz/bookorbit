import { Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Param, ParseIntPipe, Post, Query, UseInterceptors } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import { Permission } from '@bookorbit/types';

import { ClientLabel } from '../../common/decorators/client-label.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ResolvesMergedBook } from '../../common/decorators/resolves-merged-book.decorator';
import { RequestAbortInterceptor } from '../../common/interceptors/request-abort.interceptor';
import type { RequestUser } from '../../common/types/request-user';
import { currentRequestSignal } from '../../common/utils/request-abort.utils';
import { GetGarminPartDto } from './dto/get-garmin-part.dto';
import { ListGarminBooksDto } from './dto/list-garmin-books.dto';
import { SaveGarminPositionDto } from './dto/save-garmin-position.dto';
import { GarminService } from './garmin.service';

@Controller('garmin/books')
@RequirePermission(Permission.LibraryDownload)
export class GarminController {
  constructor(private readonly garmin: GarminService) {}

  @Get()
  list(@Query() dto: ListGarminBooksDto, @CurrentUser() user: RequestUser) {
    return this.garmin.list(dto.list, dto.page, user);
  }

  @ResolvesMergedBook({ params: ['bookId'] })
  @Get(':bookId')
  getBook(@Param('bookId', ParseIntPipe) bookId: number, @CurrentUser() user: RequestUser) {
    return this.garmin.getBook(bookId, user);
  }

  @ResolvesMergedBook({ params: ['bookId'] })
  @Get(':bookId/parts/:index')
  @RouteConfig({ compress: false })
  @UseInterceptors(RequestAbortInterceptor)
  @Header('Content-Type', 'audio/mpeg')
  @Header('Cache-Control', 'private, no-store')
  getPart(
    @Param('bookId', ParseIntPipe) bookId: number,
    @Param('index', ParseIntPipe) index: number,
    @Query() dto: GetGarminPartDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.garmin.getPart(bookId, index, dto.layout, user, currentRequestSignal());
  }

  @ResolvesMergedBook({ params: ['bookId'] })
  @Post(':bookId/position')
  @HttpCode(HttpStatus.OK)
  savePosition(
    @Param('bookId', ParseIntPipe) bookId: number,
    @Body() dto: SaveGarminPositionDto,
    @CurrentUser() user: RequestUser,
    @ClientLabel() savedFrom: string | null,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.garmin.savePosition(bookId, dto.positionSeconds, dto.capturedAt, user, userAgent, savedFrom);
  }
}
