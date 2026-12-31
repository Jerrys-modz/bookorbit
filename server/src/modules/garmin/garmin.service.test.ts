import { ConflictException, InternalServerErrorException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { AudiobookPlaybackState } from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import type { AudiobookUpNextService } from '../audiobook/audiobook-up-next.service';
import type { AudiobookService } from '../audiobook/audiobook.service';
import type { BookService } from '../book/book.service';
import type { GarminTranscoderService } from './garmin-transcoder.service';
import type { GarminRepository } from './garmin.repository';
import { GARMIN_PAGE_SIZE, GarminService } from './garmin.service';

const user = { id: 7 } as RequestUser;
const NOW = new Date('2026-12-31T12:00:00.000Z');
const seconds = (iso: string) => Date.parse(iso) / 1000;

function state(overrides: Partial<AudiobookPlaybackState> = {}): AudiobookPlaybackState {
  return {
    assetId: 'b',
    positionMs: 5_000,
    percentage: 50,
    completed: false,
    capturedAt: '2026-12-31T10:00:00.000Z',
    revision: 4,
    manifestRevision: 'rev',
    clientKind: 'browser',
    ...overrides,
  };
}

function fixture(durations: Array<number | null> = [290_000, 40_000]) {
  const manifest = {
    revision: 'rev',
    book: { id: 3, title: 'Long Walk', authors: ['A', 'B'] },
    assets: durations.map((durationMs, index) => ({ assetId: 'ab'[index]!, durationMs })),
  };
  const repo = { findRecent: vi.fn(), findListening: vi.fn() };
  const books = { accessibleBooksWhere: vi.fn().mockResolvedValue('scope') };
  const audiobooks = {
    getManifest: vi.fn().mockResolvedValue(manifest),
    getAsset: vi.fn().mockImplementation((_bookId: number, assetId: string) => Promise.resolve({ path: `/audio/${assetId}.mp3` })),
    getPlaybackState: vi.fn().mockResolvedValue(null),
    putPlaybackState: vi
      .fn()
      .mockImplementation((_bookId: number, dto: Partial<AudiobookPlaybackState>) =>
        Promise.resolve(state({ assetId: dto.assetId, positionMs: dto.positionMs, capturedAt: dto.capturedAt })),
      ),
  };
  const upNext = { getQueue: vi.fn() };
  const transcoder = { encode: vi.fn().mockResolvedValue(Buffer.from('mp3')) };
  const service = new GarminService(
    repo as unknown as GarminRepository,
    books as unknown as BookService,
    audiobooks as unknown as AudiobookService,
    upNext as unknown as AudiobookUpNextService,
    transcoder as unknown as GarminTranscoderService,
  );
  return { service, repo, audiobooks, upNext, transcoder };
}

describe('GarminService', () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  afterEach(() => vi.useRealTimers());

  it('scopes library lists to the caller, reports a further page and falls back to the folder name', async () => {
    const { service, repo } = fixture();
    repo.findRecent.mockResolvedValue(
      Array.from({ length: GARMIN_PAGE_SIZE + 1 }, (_, id) => ({ id, title: null, folderPath: `/pods/Episode ${id}`, author: '' })),
    );

    const page = await service.list('recent', 2, user);

    expect(repo.findRecent).toHaveBeenCalledWith('scope', GARMIN_PAGE_SIZE + 1, 2 * GARMIN_PAGE_SIZE);
    expect(page.items).toHaveLength(GARMIN_PAGE_SIZE);
    expect(page.items[0]).toEqual({ id: 0, title: 'Episode 0', author: '' });
    expect(page.hasMore).toBe(true);
  });

  it('pages through Up Next in queue order', async () => {
    const { service, upNext } = fixture();
    upNext.getQueue.mockResolvedValue({ items: Array.from({ length: 25 }, (_, i) => ({ bookId: 100 - i, title: `T${i}`, author: 'A' })) });

    const page = await service.list('up-next', 1, user);

    expect(page.items.map((item) => item.id)).toEqual([80, 79, 78, 77, 76]);
    expect(page.hasMore).toBe(false);
  });

  it('describes a book with its position on the whole-book clock', async () => {
    const { service, audiobooks } = fixture();
    audiobooks.getPlaybackState.mockResolvedValue(state());

    await expect(service.getBook(3, user)).resolves.toMatchObject({
      title: 'Long Walk',
      author: 'A, B',
      durationSeconds: 330,
      partCount: 2,
      positionSeconds: 295,
      capturedAt: seconds('2026-12-31T10:00:00Z'),
    });
  });

  it('refuses a book whose length is not known', async () => {
    const { service } = fixture([1_000, null]);
    await expect(service.getBook(3, user)).rejects.toThrow(UnprocessableEntityException);
  });

  it('encodes the requested stretch of each file', async () => {
    const { service, transcoder } = fixture();
    const { layout } = await service.getBook(3, user);

    await service.getPart(3, 0, layout, user);

    expect(transcoder.encode).toHaveBeenCalledWith(
      [
        { absolutePath: '/audio/a.mp3', offsetMs: 0, durationMs: 290_000 },
        { absolutePath: '/audio/b.mp3', offsetMs: 0, durationMs: 10_000 },
      ],
      undefined,
    );
  });

  it('encodes the next part ahead, hands it out once and stops at the last part', async () => {
    const { service, transcoder } = fixture();
    const { layout } = await service.getBook(3, user);
    transcoder.encode.mockResolvedValueOnce(Buffer.from('first')).mockResolvedValueOnce(Buffer.from('second'));

    await expect(service.getPart(3, 0, layout, user)).resolves.toEqual(Buffer.from('first'));
    await vi.advanceTimersByTimeAsync(0);
    expect(transcoder.encode).toHaveBeenCalledTimes(2);

    await expect(service.getPart(3, 1, layout, user)).resolves.toEqual(Buffer.from('second'));
    await vi.advanceTimersByTimeAsync(0);
    expect(transcoder.encode).toHaveBeenCalledTimes(2);

    await expect(service.getPart(3, 1, layout, user)).resolves.toEqual(Buffer.from('mp3'));
    expect(transcoder.encode).toHaveBeenCalledTimes(3);
  });

  it('keeps a part prepared for one person from another, and still checks access', async () => {
    const { service, audiobooks, transcoder } = fixture();
    const { layout } = await service.getBook(3, user);
    await service.getPart(3, 0, layout, user);
    await vi.advanceTimersByTimeAsync(0);

    await service.getPart(3, 1, layout, { id: 8 } as RequestUser);
    expect(transcoder.encode).toHaveBeenCalledTimes(3);

    audiobooks.getManifest.mockRejectedValue(new NotFoundException());
    await expect(service.getPart(3, 1, layout, user)).rejects.toThrow(NotFoundException);
  });

  it('encodes on request when preparing failed or the watch came back too late', async () => {
    const { service, transcoder } = fixture();
    const { layout } = await service.getBook(3, user);
    transcoder.encode.mockResolvedValueOnce(Buffer.from('first')).mockRejectedValueOnce(new Error('boom'));
    await service.getPart(3, 0, layout, user);
    await expect(service.getPart(3, 1, layout, user)).resolves.toEqual(Buffer.from('mp3'));

    transcoder.encode.mockClear();
    await service.getPart(3, 0, layout, user);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(transcoder.encode.mock.calls[1]![1].aborted).toBe(true);
    await service.getPart(3, 1, layout, user);
    expect(transcoder.encode).toHaveBeenCalledTimes(3);
  });

  it('rejects a stale layout, a part outside the book, and hides encoder errors', async () => {
    const { service, transcoder } = fixture();
    const { layout } = await service.getBook(3, user);

    await expect(service.getPart(3, 0, '0'.repeat(16), user)).rejects.toThrow(ConflictException);
    await expect(service.getPart(3, 2, layout, user)).rejects.toThrow(NotFoundException);
    await expect(service.getPart(3, -1, layout, user)).rejects.toThrow(NotFoundException);
    expect(transcoder.encode).not.toHaveBeenCalled();

    transcoder.encode.mockRejectedValue(new Error('/secret/path.mp3: Invalid data'));
    const failure = service.getPart(3, 0, layout, user);
    await expect(failure).rejects.toThrow(InternalServerErrorException);
    await expect(failure).rejects.not.toThrow(/secret/);
  });

  it('saves a newer watch position on top of the current revision', async () => {
    const { service, audiobooks } = fixture();
    audiobooks.getPlaybackState.mockResolvedValue(state());

    const saved = await service.savePosition(3, 300, seconds('2026-12-31T11:00:00Z'), user);

    expect(audiobooks.putPlaybackState.mock.calls[0]![1]).toMatchObject({
      assetId: 'b',
      positionMs: 10_000,
      baseRevision: 4,
      capturedAt: '2026-12-31T11:00:00.000Z',
    });
    expect(saved).toEqual({ positionSeconds: 300, capturedAt: seconds('2026-12-31T11:00:00Z') });
  });

  it('keeps a position saved elsewhere after the watch last played', async () => {
    const { service, audiobooks } = fixture();
    audiobooks.getPlaybackState.mockResolvedValue(state());

    await expect(service.savePosition(3, 20, seconds('2026-12-31T09:00:00Z'), user)).resolves.toEqual({
      positionSeconds: 295,
      capturedAt: seconds('2026-12-31T10:00:00Z'),
    });
    expect(audiobooks.putPlaybackState).not.toHaveBeenCalled();
  });

  it('does not let a watch clock running ahead win over later listening', async () => {
    const { service, audiobooks } = fixture();
    await service.savePosition(3, 20, seconds('2027-06-01T00:00:00Z'), user);
    expect(audiobooks.putPlaybackState.mock.calls[0]![1]).toMatchObject({ capturedAt: NOW.toISOString(), baseRevision: 0 });
  });
});
