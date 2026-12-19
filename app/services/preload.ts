export interface ProgressInfo {
  loaded: number;
  total: number;
  ratio: number;
}

export async function fetchWithProgress(
  url: string,
  onProgress?: (info: ProgressInfo) => void,
  init?: RequestInit,
): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  }

  const contentLength = Number(response.headers.get("Content-Length") || 0);
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    onProgress?.({
      loaded: buffer.byteLength,
      total: buffer.byteLength,
      ratio: 1,
    });
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      const total = contentLength > 0 ? Math.max(contentLength, loaded) : loaded;
      const ratio = contentLength > 0 ? Math.min(1, loaded / contentLength) : 0.5;
      onProgress?.({ loaded, total, ratio });
    }
  }

  const result = new Uint8Array(new ArrayBuffer(loaded));
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }

  onProgress?.({ loaded, total: loaded, ratio: 1 });
  return result;
}

export function supportsWasmSimd(): boolean {
  try {
    return WebAssembly.validate(
      new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10,
        10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
      ]),
    );
  } catch {
    return false;
  }
}

export function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
