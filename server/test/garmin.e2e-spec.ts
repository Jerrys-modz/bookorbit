import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { hash } from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { Permission, type AudiobookPlaybackState, type CreatedApiKey } from '@bookorbit/types';

import * as schema from '../src/db/schema';
import type { GarminBook, GarminBookPage, GarminPosition } from '../src/modules/garmin/garmin.service';
import { closeE2EContext, createE2EContext, seedLibrary, triggerAndWaitForLibraryScan, type E2EContext } from './e2e/app-harness';

const run = promisify(execFile);
const requireInstaller = createRequire(__filename);
const ffmpeg = (requireInstaller('@ffmpeg-installer/ffmpeg') as { path: string }).path;
const PASSWORD = 'GarminUser123';

async function writeTone(path: string, frequency: number, seconds: number, codec: string) {
  await run(ffmpeg, [
    '-nostdin',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${frequency}:sample_rate=22050:duration=${seconds}`,
    '-metadata',
    'title=Tagged',
    '-c:a',
    codec,
    '-b:a',
    '32k',
    path,
  ]);
}

/** The pitch of one second of audio, from how often the wave crosses zero. */
async function pitchAt(path: string, second: number): Promise<number> {
  const { stdout } = await run(
    ffmpeg,
    ['-nostdin', '-v', 'error', '-i', path, '-ss', String(second), '-t', '1', '-ac', '1', '-ar', '22050', '-f', 's16le', '-'],
    {
      encoding: 'buffer',
    },
  );
  let crossings = 0;
  for (let index = 2; index < stdout.length - 1; index += 2) {
    if (stdout.readInt16LE(index - 2) < 0 && stdout.readInt16LE(index) >= 0) crossings += 1;
  }
  return crossings;
}

describe('Garmin watch downloads (e2e)', { timeout: 60_000 }, () => {
  let ctx: E2EContext;
  let root: string;
  let bookId: number;
  let writeKey: string;
  let readKey: string;
  let noDownloadKey: string;
  let strangerKey: string;

  async function createKeys(library: number | null, payloads: Array<Record<string, unknown>>): Promise<string[]> {
    const username = `garmin-${randomUUID().slice(0, 12)}`;
    const [user] = await ctx.db
      .insert(schema.users)
      .values({ username, name: username, passwordHash: await hash(PASSWORD, 4), isDefaultPassword: false, provisioningMethod: 'local' })
      .returning({ id: schema.users.id });
    await ctx.db
      .insert(schema.userPermissions)
      .values([Permission.ApiKeys, Permission.LibraryDownload].map((permissionName) => ({ userId: user!.id, permissionName })));
    if (library !== null) {
      await ctx.db.insert(schema.userLibraryAccess).values({ userId: user!.id, libraryId: library, accessLevel: 'viewer' });
    }
    const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password: PASSWORD } });
    const { accessToken } = login.json<{ accessToken: string }>();
    const keys: string[] = [];
    for (const payload of payloads) {
      const response = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/api-keys',
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { name: `watch ${keys.length}`, expiresInDays: 30, ...payload },
      });
      expect(response.statusCode, response.body).toBe(201);
      keys.push(response.json<CreatedApiKey>().token);
    }
    return keys;
  }

  function call(key: string, path: string, payload?: Record<string, unknown>) {
    return ctx.app.inject({
      method: payload ? 'POST' : 'GET',
      url: `/api/v1/garmin/books${path}`,
      headers: { authorization: `Bearer ${key}` },
      ...(payload ? { payload } : {}),
    });
  }

  beforeAll(async () => {
    vi.stubEnv('FFMPEG_PATH', ffmpeg);
    ctx = await createE2EContext({ isolateAppData: true, compress: true, realMetadata: true });
    root = await mkdtemp(join(tmpdir(), 'bookorbit-garmin-'));
    const folder = join(root, 'Podcast');
    await mkdir(folder);
    await writeTone(join(folder, '01.mp3'), 440, 290, 'libmp3lame');
    await writeTone(join(folder, '02.m4a'), 880, 40, 'aac');
    const { libraryId } = await seedLibrary(ctx.db, { rootPath: root, mode: 'book_per_folder' });
    await triggerAndWaitForLibraryScan(ctx, libraryId);
    const [book] = await ctx.db.select({ id: schema.books.id }).from(schema.books).where(eq(schema.books.folderPath, folder));
    bookId = book!.id;
    const download = { permissions: [Permission.LibraryDownload] };
    [writeKey, readKey, noDownloadKey] = (await createKeys(libraryId, [
      { access: 'write', ...download },
      { access: 'read', ...download },
      { access: 'write', permissions: [] },
    ])) as [string, string, string];
    [strangerKey] = (await createKeys(null, [{ access: 'write', ...download }])) as [string];
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (ctx) await closeE2EContext(ctx);
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('serves untagged MP3 parts that join files where the timeline says', async () => {
    const book = (await call(readKey, `/${bookId}`)).json<GarminBook>();
    expect(book).toMatchObject({ durationSeconds: 330, partCount: 2, positionSeconds: 0, capturedAt: 0 });

    const first = await call(readKey, `/${bookId}/parts/0?layout=${book.layout}`);
    expect(first.statusCode).toBe(200);
    expect(first.headers['content-type']).toBe('audio/mpeg');
    expect(first.headers['content-encoding']).toBeUndefined();
    const audio = first.rawPayload;
    expect(Number(first.headers['content-length'])).toBe(audio.length);
    expect(audio.readUInt16BE(0) & 0xffe0).toBe(0xffe0);
    expect(audio.length / 8000).toBeCloseTo(300, 0);

    const path = join(root, 'part.bin');
    await writeFile(path, audio);
    expect(Math.abs((await pitchAt(path, 285)) - 440)).toBeLessThan(5);
    expect(Math.abs((await pitchAt(path, 295)) - 880)).toBeLessThan(5);

    const last = await call(readKey, `/${bookId}/parts/1?layout=${book.layout}`);
    expect(Math.abs(last.rawPayload.length / 8000 - 30)).toBeLessThan(0.5);
  });

  it('syncs position with the web player and lists the book as being listened to', async () => {
    expect((await call(readKey, '?list=recent')).json<GarminBookPage>().items.map((item) => item.id)).toEqual([bookId]);
    expect((await call(readKey, '?list=listening')).json<GarminBookPage>().items).toEqual([]);

    const now = Math.floor(Date.now() / 1000);
    const saved = await call(writeKey, `/${bookId}/position`, { positionSeconds: 300, capturedAt: now - 60 });
    expect(saved.statusCode).toBe(200);
    expect(saved.json<GarminPosition>()).toEqual({ positionSeconds: 300, capturedAt: now - 60 });

    const stale = await call(writeKey, `/${bookId}/position`, { positionSeconds: 10, capturedAt: now - 120 });
    expect(stale.json<GarminPosition>().positionSeconds).toBe(300);

    const web = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/audiobooks/${bookId}/playback-state`,
      headers: { authorization: `Bearer ${writeKey}` },
    });
    expect(web.json<AudiobookPlaybackState>()).toMatchObject({ positionMs: 10_000 });
    expect((await call(readKey, '?list=listening')).json<GarminBookPage>().items.map((item) => item.id)).toEqual([bookId]);
  });

  it('lists Up Next', async () => {
    const queued = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/audiobooks/up-next/items',
      headers: { authorization: `Bearer ${writeKey}` },
      payload: { bookId },
    });
    expect(queued.statusCode).toBe(200);
    expect((await call(readKey, '?list=up-next')).json<GarminBookPage>()).toMatchObject({ items: [{ id: bookId }], hasMore: false });
  });

  it('refuses keys and people without the access they need', async () => {
    const { layout } = (await call(readKey, `/${bookId}`)).json<GarminBook>();
    const part = `/${bookId}/parts/0?layout=${layout}`;
    expect((await call('nonsense', part)).statusCode).toBe(401);
    expect((await call(noDownloadKey, part)).statusCode).toBe(403);
    expect((await call(readKey, `/${bookId}/position`, { positionSeconds: 1, capturedAt: 1 })).statusCode).toBe(403);
    expect([403, 404]).toContain((await call(strangerKey, part)).statusCode);
    expect((await call(strangerKey, '?list=recent')).json<GarminBookPage>().items).toEqual([]);
    expect((await call(readKey, `/${bookId}/parts/0?layout=${'0'.repeat(16)}`)).statusCode).toBe(409);
    expect((await call(readKey, '?list=everything')).statusCode).toBe(400);
  });
});
