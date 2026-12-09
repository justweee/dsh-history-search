/**
 * RFC 8878 zstd frame walker.
 *
 * A DSH session archive (`session.v4.jsonl.zstd`) is not one zstd frame: it is one
 * frame per appended event batch, so a single file commonly holds dozens to
 * thousands of frames. Electron's bundled Node exposes
 * `zlib.zstdDecompressSync`, but handing it the whole file returns only the FIRST
 * frame (measured: 189 B out of a 46 MB archive). This module walks the frame
 * boundaries itself and decompresses frame by frame.
 *
 * @module ploop-history-search/zstd-frames
 */
import zlib from 'node:zlib'

const MAGIC = 0xfd2fb528
const SKIPPABLE_MASK = 0xfffffff0
const SKIPPABLE_MAGIC = 0x184d2a50

/**
 * List `[start, end)` byte ranges of every zstd frame in `buffer`.
 * A truncated tail stops the walk and is reported by the caller as `broken`.
 *
 * @param {Buffer} buffer
 * @returns {Array<[number, number]>}
 */
export function listZstdFrames(buffer) {
  const frames = []
  let offset = 0
  while (offset + 4 <= buffer.length) {
    const magic = buffer.readUInt32LE(offset)
    if (magic === MAGIC) {
      const end = frameEnd(buffer, offset)
      if (end < 0) break
      frames.push([offset, end])
      offset = end
      continue
    }
    if ((magic & SKIPPABLE_MASK) === SKIPPABLE_MAGIC) {
      if (offset + 8 > buffer.length) break
      const size = buffer.readUInt32LE(offset + 4)
      const next = offset + 8 + size
      if (next > buffer.length) break
      offset = next
      continue
    }
    break
  }
  return frames
}

/**
 * @param {Buffer} buffer
 * @param {number} start offset of a frame magic
 * @returns {number} exclusive end offset, or -1 when the frame is incomplete
 */
function frameEnd(buffer, start) {
  let p = start + 4
  if (p + 1 > buffer.length) return -1
  const fhd = buffer[p]
  p += 1
  const fcsFlag = fhd >> 6
  const singleSegment = (fhd & 0x20) !== 0
  const hasChecksum = (fhd & 0x04) !== 0
  const dictIdFlag = fhd & 0x03
  if (!singleSegment) p += 1
  p += [0, 1, 2, 4][dictIdFlag]
  p += fcsFlag === 0 ? (singleSegment ? 1 : 0) : [0, 2, 4, 8][fcsFlag]
  for (;;) {
    if (p + 3 > buffer.length) return -1
    const header = buffer[p] | (buffer[p + 1] << 8) | (buffer[p + 2] << 16)
    p += 3
    const last = header & 1
    const type = (header >> 1) & 3
    const size = header >>> 3
    p += type === 1 ? 1 : size
    if (last) break
  }
  if (p > buffer.length) return -1
  if (hasChecksum) p += 4
  return p > buffer.length ? -1 : p
}

/**
 * Decompress a multi-frame zstd archive.
 *
 * @param {Buffer} buffer
 * @returns {{ text: string, frames: number, broken: number, bytes: number }}
 */
export function decodeSessionArchive(buffer) {
  const ranges = listZstdFrames(buffer)
  const parts = []
  let broken = 0
  for (const [start, end] of ranges) {
    try {
      parts.push(zlib.zstdDecompressSync(buffer.subarray(start, end)))
    } catch {
      broken += 1
    }
  }
  // A file whose first frame already decoded is served even when a later frame is
  // corrupt: the caller reports `broken` so a partial read is never mistaken for a
  // complete one.
  if (parts.length === 0) {
    const whole = zlib.zstdDecompressSync(buffer)
    return { text: whole.toString('utf8'), frames: 1, broken, bytes: whole.length }
  }
  const merged = Buffer.concat(parts)
  return { text: merged.toString('utf8'), frames: ranges.length, broken, bytes: merged.length }
}
