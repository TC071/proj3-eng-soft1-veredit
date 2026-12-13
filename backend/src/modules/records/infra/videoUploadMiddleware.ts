import { NextFunction, Response } from 'express';
import busboy from 'busboy';
import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';
import { VIDEO_UPLOAD_MAX_BYTES } from '../domain/VideoUploadErrors';

/** Arquivo recebido no campo `file` do multipart, já inteiro em memória (limite de 50 MiB). */
export interface UploadedVideoFile {
  buffer: Buffer;
  /** Content-Type da parte, sem parâmetros (`video/webm;codecs=vp9` vira `video/webm`). */
  mimeType: string;
  originalName: string;
}

export interface VideoUploadRequest extends AuthenticatedRequest {
  uploadedVideo?: UploadedVideoFile;
}

const MAX_TEXT_FIELD_BYTES = 1024;

/**
 * D98: lê o multipart/form-data do upload de vídeo (campo `file` + campos de texto) com busboy.
 * Fica na infra: o caso de uso só recebe o Buffer. O limite de 50 MiB é aplicado durante a
 * leitura, para a resposta 413 sair antes de bufferizar o resto do corpo.
 * Os campos de texto vão para `req.body`; o arquivo, para `req.uploadedVideo`.
 */
export function receiveVideoUpload(req: VideoUploadRequest, res: Response, next: NextFunction): void {
  if (!req.is('multipart/form-data')) {
    res.status(400).json({ error: 'Envie o vídeo como multipart/form-data, no campo "file".' });
    return;
  }

  let parser: busboy.Busboy;
  try {
    parser = busboy({
      headers: req.headers,
      limits: { fileSize: VIDEO_UPLOAD_MAX_BYTES, files: 1, fields: 10, fieldSize: MAX_TEXT_FIELD_BYTES },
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
    stream.on('limit', () => reply(413, `O vídeo excede o limite de ${VIDEO_UPLOAD_MAX_BYTES / (1024 * 1024)} MB.`));
    stream.on('end', () => {
      req.uploadedVideo = {
        buffer: Buffer.concat(chunks),
        mimeType: info.mimeType.split(';')[0].trim().toLowerCase(),
        originalName: info.filename ?? '',
      };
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
}
