import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';
import { VIDEO_UPLOAD_MAX_BYTES } from '../domain/VideoUploadErrors';
import { SCREENSHOT_UPLOAD_MAX_BYTES } from '../domain/ScreenshotUploadErrors';
import { UploadedFile, createSingleFileUpload } from './singleFileUpload';

/** Arquivo de vídeo recebido no campo `file` (limite de 50 MiB). */
export type UploadedVideoFile = UploadedFile;

export interface VideoUploadRequest extends AuthenticatedRequest {
  uploadedVideo?: UploadedVideoFile;
}

export interface ScreenshotUploadRequest extends AuthenticatedRequest {
  uploadedScreenshot?: UploadedFile;
}

/**
 * D98: lê o multipart/form-data do upload de vídeo (campo `file` + campos de texto). O limite de
 * 50 MiB é aplicado durante a leitura. Os campos de texto vão para `req.body`; o arquivo, para
 * `req.uploadedVideo`.
 */
export const receiveVideoUpload = createSingleFileUpload({
  maxBytes: VIDEO_UPLOAD_MAX_BYTES,
  tooLargeMessage: `O vídeo excede o limite de ${VIDEO_UPLOAD_MAX_BYTES / (1024 * 1024)} MB.`,
  notMultipartMessage: 'Envie o vídeo como multipart/form-data, no campo "file".',
  assign: (req, file) => {
    (req as VideoUploadRequest).uploadedVideo = file;
  },
});

/** D118: o mesmo leitor para o PNG da captura de tela em baixa integridade (limite de 10 MiB). */
export const receiveScreenshotUpload = createSingleFileUpload({
  maxBytes: SCREENSHOT_UPLOAD_MAX_BYTES,
  tooLargeMessage: `A imagem excede o limite de ${SCREENSHOT_UPLOAD_MAX_BYTES / (1024 * 1024)} MB.`,
  notMultipartMessage: 'Envie a imagem como multipart/form-data, no campo "file".',
  assign: (req, file) => {
    (req as ScreenshotUploadRequest).uploadedScreenshot = file;
  },
});
