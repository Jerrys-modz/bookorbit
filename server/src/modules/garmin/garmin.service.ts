import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';

import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AudiobookManifest } from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import { sanitizeLogValue } from '../../common/utils/log-sanitize.utils';
import { AudiobookUpNextService } from '../audiobook/audiobook-up-next.service';
import { AudiobookService } from '../audiobook/audiobook.service';
import { BookService } from '../book/book.service';
import type { GarminList } from './dto/list-garmin-books.dto';
import { GarminPreparedParts } from './garmin-prepared-parts';
import {
  GARMIN_PART_SECONDS,
  absoluteGarminPosition,
  buildGarminTimeline,
  garminPartSpans,
  locateGarminPosition,
  type GarminTimeline,
} from './garmin-timeline';
import { GarminTranscoderService, type GarminAudioSegment } from './garmin-transcoder.service';
import { GarminRepository } from './garmin.repository';

/** A watch holds the whole answer in a small app heap, so lists stay short and fields few. */
export const GARMIN_PAGE_SIZE = 20;
const MAX_TEXT_LENGTH = 80;

export interface GarminBookPage {
  items: Array<{ id: number; title: string; author: string }>;
  hasMore: boolean;
}

export interface GarminBook {
  id: number;
  title: string;
  author: string;
  durationSeconds: number;
  partSeconds: number;
  partCount: number;
  layout: string;
  positionSeconds: number;
  /** Unix seconds of the saved position, 0 when there is none. */
  capturedAt: number;
}

export interface GarminPosition {
  positionSeconds: number;
  capturedAt: number;
}

@Injectable()
export class GarminService implements OnModuleDestroy {
  private readonly logger = new Logger(GarminService.name);
  private readonly prepared = new GarminPreparedParts();

  constructor(
    private readonly repo: GarminRepository,
    private readonly bookService: BookService,
    private readonly audiobooks: AudiobookService,
    private readonly upNext: AudiobookUpNextService,
    private readonly transcoder: GarminTranscoderService,
  ) {}

  onModuleDestroy(): void {
    this.prepared.clear();
  }

  async list(list: GarminList, page: number, user: RequestUser): Promise<GarminBookPage> {
    const offset = page * GARMIN_PAGE_SIZE;
    const rows = await this.findRows(list, GARMIN_PAGE_SIZE + 1, offset, user);
    return {
      items: rows.slice(0, GARMIN_PAGE_SIZE).map(({ id, title, author }) => ({ id, title: shorten(title), author: shorten(author) })),
      hasMore: rows.length > GARMIN_PAGE_SIZE,
    };
  }

  async getBook(bookId: number, user: RequestUser): Promise<GarminBook> {
    const manifest = await this.audiobooks.getManifest(bookId, user);
    const timeline = this.requireTimeline(manifest);
    const position = await this.currentPosition(bookId, timeline, user);
    return {
      id: bookId,
      title: shorten(manifest.book.title),
      author: shorten(manifest.book.authors.join(', ')),
      durationSeconds: Math.round(timeline.totalMs / 1000),
      partSeconds: GARMIN_PART_SECONDS,
      partCount: timeline.partCount,
      layout: timeline.layout,
      ...position,
    };
  }

  async getPart(bookId: number, index: number, layout: string, user: RequestUser, signal?: AbortSignal): Promise<Buffer> {
    const manifest = await this.audiobooks.getManifest(bookId, user);
    const timeline = this.requireTimeline(manifest);
    if (timeline.layout !== layout) throw new ConflictException('The audio changed since this download started');
    if (index < 0 || index >= timeline.partCount) throw new NotFoundException('Part not found');

    const keyOf = (part: number) => `${user.id}:${bookId}:${layout}:${part}`;
    const audio = (await this.prepared.take(keyOf(index))) ?? (await this.encodePart(bookId, index, timeline, user, false, signal));
    // A watch asks for parts one after another, so the next can be encoded while this one downloads.
    const next = index + 1;
    if (next < timeline.partCount && !signal?.aborted) {
      this.prepared.prepare(keyOf(next), (stop) => this.encodePart(bookId, next, timeline, user, true, stop));
    }
    return audio;
  }

  private async encodePart(
    bookId: number,
    index: number,
    timeline: GarminTimeline,
    user: RequestUser,
    ahead: boolean,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    const event = 'garmin.encode_part';
    const startedAt = Date.now();
    const segments: GarminAudioSegment[] = [];
    for (const span of garminPartSpans(timeline, index)) {
      const { path } = await this.audiobooks.getAsset(bookId, span.assetId, user);
      segments.push({ absolutePath: path, offsetMs: span.offsetMs, durationMs: span.durationMs });
    }

    const ids = `bookId=${bookId} userId=${user.id} part=${index} ahead=${ahead}`;
    this.logger.log(`[${event}] [start] ${ids} segments=${segments.length} - part encode started`);
    try {
      const audio = await this.transcoder.encode(segments, signal);
      this.logger.log(`[${event}] [end] ${ids} durationMs=${Date.now() - startedAt} sizeBytes=${audio.length} - part encode completed`);
      return audio;
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      const failure = error instanceof Error ? error : new Error(String(error));
      this.logger.error(
        `[${event}] [fail] ${ids} durationMs=${Date.now() - startedAt} errorClass=${failure.name} error="${sanitizeLogValue(failure.message)}" - part encode failed`,
      );
      throw new InternalServerErrorException('The audio could not be converted for the watch');
    }
  }

  /**
   * The watch reports hours after the fact, so a position saved elsewhere since then wins, and the
   * answer tells the watch where to resume.
   */
  async savePosition(
    bookId: number,
    positionSeconds: number,
    capturedAt: number,
    user: RequestUser,
    userAgent?: string,
    savedFrom: string | null = null,
  ): Promise<GarminPosition> {
    const manifest = await this.audiobooks.getManifest(bookId, user);
    const timeline = this.requireTimeline(manifest);
    const existing = await this.audiobooks.getPlaybackState(bookId, user);
    const capturedMs = Math.min(capturedAt * 1000, Date.now());
    if (existing && Date.parse(existing.capturedAt) >= capturedMs) {
      return toPosition(timeline, existing);
    }
    const saved = await this.audiobooks.putPlaybackState(
      bookId,
      {
        ...locateGarminPosition(timeline, positionSeconds * 1000),
        capturedAt: new Date(capturedMs).toISOString(),
        operationId: randomUUID(),
        baseRevision: existing?.revision ?? 0,
        manifestRevision: manifest.revision,
      },
      user,
      userAgent,
      savedFrom,
    );
    return toPosition(timeline, saved);
  }

  private async findRows(list: GarminList, limit: number, offset: number, user: RequestUser) {
    if (list === 'up-next') {
      const { items } = await this.upNext.getQueue(user);
      return items.slice(offset, offset + limit).map(({ bookId, title, author }) => ({ id: bookId, title, author }));
    }
    const scope = await this.bookService.accessibleBooksWhere(user);
    const rows =
      list === 'listening' ? await this.repo.findListening(user.id, scope, limit, offset) : await this.repo.findRecent(scope, limit, offset);
    return rows.map(({ id, title, folderPath, author }) => ({ id, title: title ?? basename(folderPath), author }));
  }

  private async currentPosition(bookId: number, timeline: GarminTimeline, user: RequestUser): Promise<GarminPosition> {
    const state = await this.audiobooks.getPlaybackState(bookId, user);
    return state ? toPosition(timeline, state) : { positionSeconds: 0, capturedAt: 0 };
  }

  private requireTimeline(manifest: AudiobookManifest): GarminTimeline {
    const timeline = buildGarminTimeline(manifest);
    if (!timeline) throw new UnprocessableEntityException('The length of this audio is not known yet. Rescan the library and try again.');
    return timeline;
  }
}

function toPosition(timeline: GarminTimeline, state: { assetId: string; positionMs: number; capturedAt: string }): GarminPosition {
  return {
    positionSeconds: Math.floor(absoluteGarminPosition(timeline, state.assetId, state.positionMs) / 1000),
    capturedAt: Math.floor(Date.parse(state.capturedAt) / 1000),
  };
}

function shorten(text: string): string {
  const characters = [...text];
  return characters.length > MAX_TEXT_LENGTH ? `${characters.slice(0, MAX_TEXT_LENGTH - 3).join('')}...` : text;
}
