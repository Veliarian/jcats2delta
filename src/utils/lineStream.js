import fs from 'node:fs';

const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024;
const PROBE_CHUNK_BYTES = 64 * 1024;

/**
 * Streams complete lines from a file in fixed-size chunks starting at `fromOffset`.
 * Always attempts `fs.readSync` instead of trusting `fstatSync().size`, because Windows SMB2
 * caches `EndOfFile` metadata and can hide newly appended bytes from `stat` until reopened/flushed.
 * Truncates each chunk to the last `\n` (0x0A) so mid-write lines are never half-parsed, and never
 * builds a string larger than `chunkSize` (so multi-GB logs stay below V8's ~512 MB string limit).
 */
export function forEachAppendedLine(
  filePath,
  fromOffset = 0,
  onLine = () => {},
  { chunkSize = DEFAULT_CHUNK_BYTES } = {}
) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    let pos = fromOffset;
    let lineCount = 0;
    let totalBytesRead = 0;
    let lastChunkNl = -1;

    const hintBytes = Math.max(0, stat.size - pos);
    let buf = Buffer.allocUnsafe(Math.max(1, Math.min(chunkSize, Math.max(PROBE_CHUNK_BYTES, hintBytes))));

    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos);
      if (n <= 0) break;
      totalBytesRead += n;

      const slice = n < buf.length ? buf.subarray(0, n) : buf;
      const lastNl = slice.lastIndexOf(0x0a);
      lastChunkNl = lastNl;
      if (lastNl === -1) break;

      const text = slice.subarray(0, lastNl + 1).toString('utf8');
      const parts = text.split(/\r?\n/);
      for (let i = 0; i < parts.length; i++) {
        if (parts[i]) {
          onLine(parts[i]);
          lineCount++;
        }
      }
      pos += lastNl + 1;

      if (n < buf.length) break;
      if (buf.length < chunkSize) {
        buf = Buffer.allocUnsafe(chunkSize);
      }
    }

    if (pos === fromOffset && stat.size < fromOffset) {
      return {
        lineCount: 0,
        nextOffset: 0,
        fileSize: stat.size,
        truncated: true,
        bytesRead: totalBytesRead,
        lastNl: lastChunkNl,
      };
    }

    return {
      lineCount,
      nextOffset: pos,
      fileSize: Math.max(stat.size, pos),
      truncated: false,
      bytesRead: totalBytesRead,
      lastNl: lastChunkNl,
    };
  } finally {
    fs.closeSync(fd);
  }
}
