export interface ZipEntry {
  name: string;
  content: Buffer;
}

/**
 * REQ 15 (C16, SOLID — S, D e I):
 * Porta para empacotamento de arquivos de evidência em formato ZIP.
 */
export interface IZipPackager {
  pack(entries: ZipEntry[]): Promise<Buffer>;
}
