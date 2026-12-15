/** Cabeçalho que o servidor põe antes de cada JPEG (D01, D117). */
export interface RemoteFrameHeader {
  seq: number;
  /** Tamanho da página remota em pixels CSS. */
  w: number;
  h: number;
  capturedAtMs: number;
  sentAtMs: number;
}

/**
 * Lê uma mensagem binária do canal: [uint32 big-endian com o tamanho do cabeçalho][cabeçalho JSON][JPEG].
 * Função pura (S: só decodifica).
 */
export function decodeRemoteFrame(buffer: ArrayBuffer): { header: RemoteFrameHeader; jpeg: Uint8Array<ArrayBuffer> } | null {
  if (buffer.byteLength < 4) return null;
  const headerLength = new DataView(buffer).getUint32(0, false);
  if (headerLength <= 0 || 4 + headerLength > buffer.byteLength) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as RemoteFrameHeader;
    return { header, jpeg: new Uint8Array(buffer, 4 + headerLength) };
  } catch {
    return null;
  }
}
