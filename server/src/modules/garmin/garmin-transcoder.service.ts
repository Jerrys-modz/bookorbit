import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';

import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';

import { ConcurrencyLimiter } from '../../common/utils/concurrency-limiter';
import { audioToolsConfig } from '../../config/config';

const execFile = promisify(execFileCallback);

const MAX_CONCURRENT_RUNS = 2;
const RUN_TIMEOUT_MS = 5 * 60_000;
/** A part is under 3 MB; this only stops a runaway encode from filling memory. */
const MAX_PART_BYTES = 16 * 1024 * 1024;
const SAMPLE_RATE = 44_100;

export interface GarminAudioSegment {
  absolutePath: string;
  offsetMs: number;
  durationMs: number;
}

@Injectable()
export class GarminTranscoderService {
  private readonly limiter = new ConcurrencyLimiter(MAX_CONCURRENT_RUNS);

  constructor(@Inject(audioToolsConfig.KEY) private readonly config: ConfigType<typeof audioToolsConfig>) {}

  encode(segments: readonly GarminAudioSegment[], signal?: AbortSignal): Promise<Buffer> {
    return this.limiter.run(async () => {
      const { stdout } = await execFile(this.config.ffmpegPath, buildGarminPartArgs(segments), {
        encoding: 'buffer',
        signal,
        timeout: RUN_TIMEOUT_MS,
        killSignal: 'SIGKILL',
        maxBuffer: MAX_PART_BYTES,
        windowsHide: true,
      });
      return stdout;
    }, signal);
  }
}

/**
 * Stored lengths are rounded, so a file can end before the timeline says it does. Padding each
 * segment to its length keeps every later second of the part where the saved position expects it.
 */
export function buildGarminPartArgs(segments: readonly GarminAudioSegment[]): string[] {
  const inputs = segments.flatMap(({ absolutePath, offsetMs, durationMs }) => [
    '-ss',
    seconds(offsetMs),
    '-t',
    seconds(durationMs),
    '-i',
    `file:${absolutePath}`,
  ]);
  const prepared = segments.map(
    ({ durationMs }, index) =>
      `[${index}:a:0]aresample=${SAMPLE_RATE},aformat=sample_fmts=s16p:channel_layouts=mono,apad,atrim=end=${seconds(durationMs)}[a${index}]`,
  );
  const joined = `${segments.map((_, index) => `[a${index}]`).join('')}concat=n=${segments.length}:v=0:a=1[out]`;
  return [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-loglevel',
    'error',
    ...inputs,
    '-filter_complex',
    [...prepared, joined].join(';'),
    '-map',
    '[out]',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '64k',
    // Some ID3 text frames stop playback on real watches, so the file carries none and the app names it.
    '-id3v2_version',
    '0',
    // The Xing header is filled in by seeking back, which a pipe cannot do.
    '-write_xing',
    '0',
    '-f',
    'mp3',
    'pipe:1',
  ];
}

function seconds(ms: number): string {
  return (ms / 1000).toFixed(3);
}
