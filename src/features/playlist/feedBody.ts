// Reading a feed body while counting what arrived. The count is what makes
// a timeout honest ("timed out after 20 s with 0 bytes" = the provider never
// started vs "with 1.2 MB" = it stalled mid-body), so the body is pulled
// through the stream reader where the browser has one and only falls back to
// `arrayBuffer()` for a response shape without a stream (older TV browsers,
// and the hand-built `Response`s unit tests inject).

/** Concatenates the collected chunks into one buffer. */
function joined(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

async function readStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  onBytes: (bytes: number) => void,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return joined(chunks, total);
    chunks.push(value);
    total += value.length;
    onBytes(total);
  }
}

/** The whole body as bytes, reporting the running count to `onBytes`. */
export async function readCounting(
  response: Response,
  onBytes: (bytes: number) => void,
): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    onBytes(bytes.length);
    return bytes;
  }
  return readStream(reader, onBytes);
}

/** A feed body decoded as UTF-8 text. */
export function decodeText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}
