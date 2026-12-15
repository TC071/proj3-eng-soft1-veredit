import { NextFunction, Request, Response } from 'express';
import busboy from 'busboy';

/** Arquivo recebido no campo `file` do multipart, já inteiro em memória. */
export interface UploadedFile {
  buffer: Buffer;
  /** Content-Type da parte, sem parâmetros (`video/webm;codecs=vp9` vira `video/webm`). */
  mimeType: string;
  originalName: string;
}

export interface SingleFileUploadOptions {
  /** Limite aplicado durante a leitura: a resposta 413 sai antes de bufferizar o resto do corpo. */
  maxBytes: number;
  /** Mensagem do 413. */
  tooLargeMessage: string;
  /** Mensagem do 400 quando o corpo não é multipart. */
  notMultipartMessage: string;
  /** Onde o arquivo lido fica na requisição. */
  assign: (req: Request, file: UploadedFile) => void;
}

const MAX_TEXT_FIELD_BYTES = 1024;

/**
 * D98/D118: lê um multipart/form-data com um arquivo no campo `file` e campos de texto, com busboy.
 * Fica na infra: os casos de uso só recebem o Buffer. Os campos de texto vão para `req.body`.
 * - O: cada envio (vídeo, captura de tela) é uma configuração desta fábrica, sem copiar o leitor.
 */
export function createSingleFileUpload(options: SingleFileUploadOptions) {
  return function receiveSingleFile(req: Request, res: Response, next: NextFunction): void {
    if (!req.is('multipart/form-data')) {
      res.status(400).json({ error: options.notMultipartMessage });
      return;
    }

    let parser: busboy.Busboy;
    try {
      parser = busboy({
        headers: req.headers,
        limits: { fileSize: options.maxBytes, files: 1, fields: 10, fieldSize: MAX_TEXT_FIELD_BYTES },
      });
    } catch {
      res.status(400).json({ error: 'Corpo multipart inválido.' });
      return;
    }

    const fields: Record<string, string> = {};
    let failed = false;
    const reply = (status: number, error: string) => {
      if (failed) return;
      failed = true;
      req.unpipe(parser);
      // O resto do corpo é descartado; a conexão fecha depois da resposta.
      res.setHeader('Connection', 'close');
      res.status(status).json({ error });
    };

    parser.on('field', (name, value, info) => {
      // Revisão do PR #40: campo acima de 1 KiB chegaria cortado sem aviso; melhor recusar
      if (info.nameTruncated || info.valueTruncated) {
        reply(400, `O campo "${name}" passa do limite de ${MAX_TEXT_FIELD_BYTES} bytes.`);
        return;
      }
      fields[name] = value;
    });

    parser.on('file', (name, stream, info) => {
      if (name !== 'file') {
        stream.resume();
        return;
      }
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('limit', () => reply(413, options.tooLargeMessage));
      stream.on('end', () => {
        options.assign(req, {
          buffer: Buffer.concat(chunks),
          mimeType: info.mimeType.split(';')[0].trim().toLowerCase(),
          originalName: info.filename ?? '',
        });
      });
    });

    parser.on('filesLimit', () => reply(400, 'Envie um único arquivo no campo "file".'));
    parser.on('error', () => reply(400, 'Corpo multipart inválido.'));
    parser.on('close', () => {
      if (failed) return;
      req.body = fields;
      next();
    });

    req.pipe(parser);
  };
}
