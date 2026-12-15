import React, { useEffect, useRef, useState } from 'react';
import { useScreenFrameGrabber } from '../hooks/useScreenFrameGrabber';
import { ScreenshotUploadError, uploadScreenshotEvidence } from '../services/screenshotUpload';

/**
 * D118: captura de tela em baixa integridade para um registro SCREENSHOT/LOW já criado.
 * Escolher a aba ou janela → prévia ao vivo → capturar um quadro → conferir → enviar ou refazer.
 * Só exibe (S): a captura vem do `useScreenFrameGrabber` e o envio do `uploadScreenshotEvidence` (D).
 * Mesmos estados e erros do VideoRecorderPanel.
 */
interface ScreenshotCapturePanelProps {
  recordId: string;
  onCompleted: (record: any) => void;
  onCancel: () => void;
  onOpenWallet: () => void;
  onBusyChange?: (busy: boolean) => void;
}

const primaryButton: React.CSSProperties = {
  padding: '0.75rem 1.25rem',
  backgroundColor: '#111827',
  color: '#ffffff',
  border: '1px solid #111827',
  fontSize: '0.75rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  cursor: 'pointer',
};
const secondaryButton: React.CSSProperties = { ...primaryButton, backgroundColor: '#ffffff', color: '#111827' };
const disabledStyle = (style: React.CSSProperties, off: boolean): React.CSSProperties => (off ? { ...style, opacity: 0.5, cursor: 'not-allowed' } : style);
const formatKb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} KB`;

export const ScreenshotCapturePanel: React.FC<ScreenshotCapturePanelProps> = ({ recordId, onCompleted, onCancel, onOpenWallet, onBusyChange }) => {
  const grabber = useScreenFrameGrabber();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<ScreenshotUploadError | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const liveRef = useRef<HTMLVideoElement>(null);

  const busy = uploading || grabber.state === 'selecting' || grabber.state === 'live' || grabber.state === 'grabbing';
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  useEffect(() => {
    if (liveRef.current) liveRef.current.srcObject = grabber.stream;
  }, [grabber.stream, grabber.state]);

  useEffect(() => {
    if (!grabber.blob) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(grabber.blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [grabber.blob]);

  useEffect(() => {
    if (grabber.state !== 'captured') setUploadError(null);
  }, [grabber.state]);

  const handleSend = async () => {
    if (!grabber.blob || !grabber.capturedAt || uploading) return;
    setUploading(true);
    setUploadError(null);
    try {
      const record = await uploadScreenshotEvidence({ recordId, blob: grabber.blob, capturedAtUtc: grabber.capturedAt });
      setUploading(false);
      onCompleted(record);
    } catch (err) {
      setUploading(false);
      setUploadError(
        err instanceof ScreenshotUploadError ? err : new ScreenshotUploadError('Não foi possível enviar a imagem. Tente de novo.', 'retryable')
      );
    }
  };

  return (
    <div style={{ border: '1px solid #111827', padding: '1.5rem', backgroundColor: '#ffffff' }} aria-live="polite">
      <div style={{ fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '1rem', color: '#111827' }}>
        Captura da tela pelo seu navegador · baixa integridade
      </div>

      {!grabber.supported ? (
        <div>
          <p style={{ color: '#991b1b', fontSize: '0.9rem', marginBottom: '1rem' }}>
            <strong>Não é possível capturar a tela neste navegador.</strong> {grabber.error}
          </p>
          <button type="button" onClick={onCancel} style={secondaryButton}>Fechar</button>
        </div>
      ) : grabber.state === 'idle' ? (
        <div>
          <p style={{ fontSize: '0.9rem', color: '#4b5563', marginBottom: '1rem' }}>
            Abra a página numa aba, volte aqui e escolha essa aba (ou a janela) no diálogo do navegador. Você vê a prévia e
            captura o quadro quando quiser. O crédito só é cobrado quando você enviar a imagem.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={grabber.start} style={primaryButton}>Escolher a tela</button>
            <button type="button" onClick={onCancel} style={secondaryButton}>Capturar depois</button>
          </div>
        </div>
      ) : grabber.state === 'selecting' ? (
        <p style={{ fontSize: '0.9rem', color: '#4b5563' }}>Escolha no diálogo do navegador a aba ou janela que será capturada…</p>
      ) : grabber.state === 'live' || grabber.state === 'grabbing' ? (
        <div>
          <video ref={liveRef} muted autoPlay playsInline style={{ width: '100%', maxHeight: '360px', backgroundColor: '#000000', display: 'block', marginBottom: '0.75rem' }} />
          <p style={{ fontSize: '0.8rem', color: '#4b5563', marginBottom: '1rem' }}>
            Deixe a página como quer registrar (pode trocar de aba e voltar) e clique em Capturar.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={grabber.capture} disabled={grabber.state === 'grabbing'} style={disabledStyle(primaryButton, grabber.state === 'grabbing')}>
              {grabber.state === 'grabbing' ? 'Capturando…' : 'Capturar agora'}
            </button>
            <button type="button" onClick={grabber.discard} style={secondaryButton}>Escolher outra tela</button>
          </div>
        </div>
      ) : grabber.state === 'captured' && grabber.blob ? (
        <div>
          {previewUrl && (
            <img src={previewUrl} alt="Prévia da captura" style={{ width: '100%', maxHeight: '420px', objectFit: 'contain', backgroundColor: '#f3f4f6', display: 'block', marginBottom: '0.75rem', border: '1px solid #e5e7eb' }} />
          )}
          <p style={{ fontSize: '0.8rem', color: '#4b5563', marginBottom: '1rem' }}>
            {grabber.width} × {grabber.height} px · {formatKb(grabber.blob.size)} · PNG · Confira se a imagem mostra o que você quer registrar.
          </p>
          {uploadError && (
            <div role="alert" style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '0.75rem 1rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
              {uploadError.message}
              {uploadError.kind === 'insufficient-credits' && (
                <div>
                  <button
                    type="button"
                    onClick={onOpenWallet}
                    style={{ marginTop: '0.5rem', background: 'none', border: 'none', padding: 0, color: '#991b1b', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', fontSize: '0.8rem' }}
                  >
                    Ir para a carteira
                  </button>
                </div>
              )}
            </div>
          )}
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={handleSend} disabled={uploading} style={disabledStyle(primaryButton, uploading)}>
              {uploading ? 'Enviando…' : uploadError?.retryable ? 'Tentar enviar de novo' : 'Enviar e concluir'}
            </button>
            <button type="button" onClick={grabber.start} disabled={uploading} style={disabledStyle(secondaryButton, uploading)}>Refazer</button>
            <button type="button" onClick={grabber.discard} disabled={uploading} style={disabledStyle(secondaryButton, uploading)}>Descartar</button>
          </div>
        </div>
      ) : (
        <div>
          <p role="alert" style={{ color: '#991b1b', fontSize: '0.9rem', marginBottom: '1rem' }}>{grabber.error || 'A captura falhou.'}</p>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={grabber.start} style={primaryButton}>Capturar de novo</button>
            <button type="button" onClick={onCancel} style={secondaryButton}>Capturar depois</button>
          </div>
        </div>
      )}
    </div>
  );
};
