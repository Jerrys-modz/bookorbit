import type { AudiobookManifestAsset } from '@bookorbit/types';

import { absoluteGarminPosition, buildGarminTimeline, garminPartSpans, locateGarminPosition } from './garmin-timeline';

function asset(assetId: string, durationMs: number | null, etag = 'etag'): AudiobookManifestAsset {
  return { assetId, fileId: 1, sequence: 0, format: 'mp3', durationMs, sizeBytes: 1, etag };
}

describe('garmin timeline', () => {
  const timeline = buildGarminTimeline({ assets: [asset('a', 290_000), asset('b', 40_000), asset('c', 300_000)] })!;

  it('covers the whole book once, with parts that cross file boundaries', () => {
    expect(timeline.partCount).toBe(3);
    expect(garminPartSpans(timeline, 0)).toEqual([
      { assetId: 'a', offsetMs: 0, durationMs: 290_000 },
      { assetId: 'b', offsetMs: 0, durationMs: 10_000 },
    ]);
    expect(garminPartSpans(timeline, 1)).toEqual([
      { assetId: 'b', offsetMs: 10_000, durationMs: 30_000 },
      { assetId: 'c', offsetMs: 0, durationMs: 270_000 },
    ]);
    expect(garminPartSpans(timeline, 2)).toEqual([{ assetId: 'c', offsetMs: 270_000, durationMs: 30_000 }]);
  });

  it('does not add an empty part when the book ends on a part boundary', () => {
    expect(buildGarminTimeline({ assets: [asset('a', 600_000)] })!.partCount).toBe(2);
  });

  it('refuses a book with an unmeasured track or no audio', () => {
    expect(buildGarminTimeline({ assets: [asset('a', 1_000), asset('b', null)] })).toBeNull();
    expect(buildGarminTimeline({ assets: [] })).toBeNull();
  });

  it('keeps its layout through a tag edit but not through an audio change', () => {
    const original = buildGarminTimeline({ assets: [asset('a', 1_000)] })!.layout;
    expect(buildGarminTimeline({ assets: [asset('a', 1_000, 'retagged')] })!.layout).toBe(original);
    expect(buildGarminTimeline({ assets: [asset('a', 2_000)] })!.layout).not.toBe(original);
  });

  it.each([
    [0, 'a', 0],
    [289_999, 'a', 289_999],
    [290_000, 'b', 0],
    [630_000, 'c', 300_000],
    [999_000, 'c', 300_000],
  ])('maps %i ms to its track and back', (absolute, assetId, positionMs) => {
    expect(locateGarminPosition(timeline, absolute)).toEqual({ assetId, positionMs });
    expect(absoluteGarminPosition(timeline, assetId, positionMs)).toBe(Math.min(absolute, 630_000));
  });
});
