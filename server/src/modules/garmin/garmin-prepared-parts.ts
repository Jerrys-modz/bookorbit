/** Parts are under 3 MB each, so this bounds the memory held for watches that never come back. */
const MAX_PREPARED = 4;
const KEEP_MS = 3 * 60_000;

interface PreparedPart {
  audio: Promise<Buffer | null>;
  controller: AbortController;
  expiry: NodeJS.Timeout;
}

/** Holds parts encoded ahead of the request for them. Each is handed out once. */
export class GarminPreparedParts {
  private readonly parts = new Map<string, PreparedPart>();

  prepare(key: string, encode: (signal: AbortSignal) => Promise<Buffer>): void {
    if (this.parts.has(key)) return;
    if (this.parts.size >= MAX_PREPARED) this.drop(this.parts.keys().next().value!);
    const controller = new AbortController();
    const expiry = setTimeout(() => this.drop(key), KEEP_MS);
    expiry.unref();
    // A failure here only means the part is encoded when it is asked for.
    const audio = encode(controller.signal).catch(() => null);
    this.parts.set(key, { audio, controller, expiry });
  }

  async take(key: string): Promise<Buffer | null> {
    const part = this.parts.get(key);
    if (!part) return null;
    clearTimeout(part.expiry);
    this.parts.delete(key);
    return part.audio;
  }

  clear(): void {
    for (const key of [...this.parts.keys()]) this.drop(key);
  }

  private drop(key: string): void {
    const part = this.parts.get(key);
    if (!part) return;
    clearTimeout(part.expiry);
    this.parts.delete(key);
    part.controller.abort();
  }
}
