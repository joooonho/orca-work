import { open } from 'node:fs/promises'

/** The last `maxBytes` of a transcript; its first line may be cut. Rejects when the file can't be read. */
export async function readTranscriptTail(
  transcriptPath: string,
  maxBytes: number
): Promise<string> {
  const handle = await open(transcriptPath, 'r')
  try {
    const { size } = await handle.stat()
    const start = Math.max(0, size - maxBytes)
    const buffer = Buffer.alloc(size - start)
    await handle.read(buffer, 0, buffer.length, start)
    return buffer.toString('utf8')
  } finally {
    await handle.close().catch(() => {})
  }
}
