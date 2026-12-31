import { createHash } from 'node:crypto';

import type { AudiobookManifest, AudiobookManifestAsset } from '@bookorbit/types';

/**
 * Five minutes of 64 kbps mono MP3 is under 3 MB, which a watch can fetch in one request. It is also how
 * far back a watch goes when it can only resume at the start of a part.
 */
export const GARMIN_PART_SECONDS = 300;
const PART_MS = GARMIN_PART_SECONDS * 1000;

export interface GarminTimeline {
  assets: Array<{ assetId: string; startMs: number; durationMs: number }>;
  totalMs: number;
  partCount: number;
  /** Changes only when the audio itself does, so chapter and tag edits do not strand a half-finished download. */
  layout: string;
}

export interface GarminPartSpan {
  assetId: string;
  offsetMs: number;
  durationMs: number;
}

/** Null when a track was never measured: every later part would then start in the wrong place. */
export function buildGarminTimeline(manifest: Pick<AudiobookManifest, 'assets'>): GarminTimeline | null {
  if (manifest.assets.length === 0 || !manifest.assets.every(isMeasured)) return null;
  let totalMs = 0;
  const assets = manifest.assets.map(({ assetId, durationMs }) => {
    const startMs = totalMs;
    totalMs += durationMs!;
    return { assetId, startMs, durationMs: durationMs! };
  });
  const layout = createHash('sha256')
    .update([PART_MS, ...assets.map((asset) => `${asset.assetId}:${asset.durationMs}`)].join('|'))
    .digest('hex')
    .slice(0, 16);
  return { assets, totalMs, partCount: Math.ceil(totalMs / PART_MS), layout };
}

export function garminPartSpans(timeline: GarminTimeline, index: number): GarminPartSpan[] {
  const from = index * PART_MS;
  const to = Math.min(from + PART_MS, timeline.totalMs);
  const spans: GarminPartSpan[] = [];
  for (const asset of timeline.assets) {
    const start = Math.max(from, asset.startMs);
    const end = Math.min(to, asset.startMs + asset.durationMs);
    if (end > start) spans.push({ assetId: asset.assetId, offsetMs: start - asset.startMs, durationMs: end - start });
  }
  return spans;
}

export function locateGarminPosition(timeline: GarminTimeline, positionMs: number): { assetId: string; positionMs: number } {
  const clamped = Math.min(Math.max(0, positionMs), timeline.totalMs);
  const asset = timeline.assets.find((candidate) => clamped < candidate.startMs + candidate.durationMs) ?? timeline.assets.at(-1)!;
  return { assetId: asset.assetId, positionMs: clamped - asset.startMs };
}

export function absoluteGarminPosition(timeline: GarminTimeline, assetId: string, positionMs: number): number {
  const asset = timeline.assets.find((candidate) => candidate.assetId === assetId);
  return asset ? Math.min(asset.startMs + positionMs, timeline.totalMs) : 0;
}

function isMeasured(asset: AudiobookManifestAsset): boolean {
  return asset.durationMs !== null && asset.durationMs > 0;
}
