import React, { useEffect, useRef, useState } from 'react';
import { useScreenRecorder } from '../hooks/useScreenRecorder';
import { MAX_RECORDING_MS } from '../hooks/screenRecorder';
import { uploadVideoEvidence, VIDEO_UPLOAD_MAX_BYTES, VideoUploadError, TOO_LARGE_MESSAGE } from '../services/recordUpload';

/**
 * REQ 09 em modo cliente (D98, D103): painel de gravação da tela para um registro VIDEO já criado.
 * Só exibe (S): a gravação vem do `useScreenRecorder` e o envio do `uploadVideoEvidence` (D).
 * Ao desmontar (fechar o painel, sair da tela), o hook para as tracks e o preview é liberado.
 */
interface VideoRecorderPanelProps {
  recordId: string;
  /** Envio concluído: recebe o registro COMPLETED devolvido pela API. */
  onCompleted: (record: any) => void;
  /** O usuário desistiu; o registro continua PENDING e pode ser gravado depois pelos detalhes (D105). */
  onCancel: () => void;
  /** 402: atalho para a carteira (mesmo padrão da D96). */
  onOpenWallet: () => void;
  /** Avisa quem usa o painel que há gravação ou envio em andamento (para travar a organização). */
  onBusyChange?: (busy: boolean) => void;
}

const formatClock = (ms: number) => {
  const totalSeconds = Math.floor(ms / 1000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
};

const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;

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

const secondaryButton: React.CSSProperties = {
  ...primaryButton,
  backgroundColor: '#ffffff',
  color: '#111827',
};

const disabledStyle = (style: React.CSSProperties, disabled: boolean): React.CSSProperties =>
  disabled ? { ...style, opacity: 0.5, cursor: 'not-allowed' } : style;

export const VideoRecorderPanel: React.FC<VideoRecorderPanelProps> = ({
  recordId,
  onCompleted,
  onCancel,
  onOpenWallet,
  onBusyChange,
}) => {
  const recorder = useScreenRecorder();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<VideoUploadError | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const liveRef = useRef<HTMLVideoElement>(null);

  const busy = uploading || recorder.state === 'selecting' || recorder.state === 'recording';
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  // Pré-visualização ao vivo da própria tela durante a gravação
  useEffect(() => {
    if (liveRef.current) liveRef.current.srcObject = recorder.stream;
  }, [recorder.stream, recorder.state]);

  // URL local do vídeo gravado, liberada quando a gravação muda ou o painel sai
  useEffect(() => {
    if (!recorder.blob) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(recorder.blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [recorder.blob]);

  // Nova gravação: o erro do envio anterior não vale mais
  useEffect(() => {
    if (recorder.state !== 'stopped') setUploadError(null);
  }, [recorder.state]);

  const tooLarge = !!recorder.blob && recorder.blob.size > VIDEO_UPLOAD_MAX_BYTES;

  const handleSend = async () => {
    if (!recorder.blob || !recorder.recordedAt || uploading || tooLarge) return;
    setUploading(true);
    setUploadError(null);
    try {
      const record = await uploadVideoEvidence({
        recordId,
        blob: recorder.blob,
        declaredDurationMs: recorder.durationMs,
        recordedAtUtc: recorder.recordedAt,
      });
      setUploading(false);
      onCompleted(record);
    } catch (err) {
      setUploading(false);
      setUploadError(
        err instanceof VideoUploadError ? err : new VideoUploadError('Não foi possível enviar o vídeo. Tente de novo.', 'retryable')
      );
    }
  };

  const progress = Math.min(100, (recorder.durationMs / MAX_RECORDING_MS) * 100);

  return (
    <div style={{ border: '1px solid #111827', padding: '1.5rem', backgroundColor: '#ffffff' }} aria-live="polite">
      <div style={{ fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '1rem', color: '#111827' }}>
        Gravação da tela
      </div>

      {!recorder.supported ? (
        <div>
          <p style={{ color: '#991b1b', fontSize: '0.9rem', marginBottom: '1rem' }}>
            <strong>Não é possível gravar neste navegador.</strong> {recorder.error}
          </p>
          <button type="button" onClick={onCancel} style={secondaryButton}>Fechar</button>
        </div>
      ) : recorder.state === 'idle' ? (
        <div>
          <p style={{ fontSize: '0.9rem', color: '#4b5563', marginBottom: '1rem' }}>
            Escolha uma aba ou janela e inicie a gravação. Limite de 2 min, sem áudio. O crédito só é cobrado quando
            você enviar o vídeo.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={recorder.start} style={primaryButton}>Iniciar gravação</button>
            <button type="button" onClick={onCancel} style={secondaryButton}>Gravar depois</button>
          </div>
        </div>
      ) : recorder.state === 'selecting' ? (
        <p style={{ fontSize: '0.9rem', color: '#4b5563' }}>Escolha no diálogo do navegador a aba ou janela que será gravada…</p>
      ) : recorder.state === 'recording' ? (
        <div>
          <video ref={liveRef} muted autoPlay playsInline style={{ width: '100%', maxHeight: '320px', backgroundColor: '#000000', display: 'block', marginBottom: '0.75rem' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'monospace', fontSize: '0.9rem', marginBottom: '0.4rem' }}>
            <span style={{ color: '#991b1b' }}>● Gravando</span>
            <span>{formatClock(recorder.durationMs)} / {formatClock(MAX_RECORDING_MS)}</span>
          </div>
          <div style={{ height: '4px', backgroundColor: '#e5e7eb', marginBottom: '1rem' }}>
            <div style={{ height: '100%', width: `${progress}%`, backgroundColor: '#111827' }} />
          </div>
          <button type="button" onClick={recorder.stop} style={primaryButton}>Parar</button>
        </div>
      ) : recorder.state === 'stopped' && recorder.blob ? (
        <div>
          {previewUrl && (
            <video src={previewUrl} controls style={{ width: '100%', maxHeight: '320px', backgroundColor: '#000000', display: 'block', marginBottom: '0.75rem' }} />
          )}
          <p style={{ fontSize: '0.8rem', color: '#4b5563', marginBottom: '1rem' }}>
            Duração: {formatClock(recorder.durationMs)} · Tamanho: {formatMb(recorder.blob.size)} · Formato WebM
          </p>

          {tooLarge && (
            <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '0.75rem 1rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
              {TOO_LARGE_MESSAGE}
            </div>
          )}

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
            <button type="button" onClick={handleSend} disabled={uploading || tooLarge} style={disabledStyle(primaryButton, uploading || tooLarge)}>
              {uploading ? 'Enviando…' : uploadError?.retryable ? 'Tentar enviar de novo' : 'Enviar e concluir'}
            </button>
            <button type="button" onClick={recorder.start} disabled={uploading} style={disabledStyle(secondaryButton, uploading)}>
              Regravar
            </button>
            <button type="button" onClick={recorder.discard} disabled={uploading} style={disabledStyle(secondaryButton, uploading)}>
              Descartar
            </button>
          </div>
        </div>
      ) : (
        <div>
          <p role="alert" style={{ color: '#991b1b', fontSize: '0.9rem', marginBottom: '1rem' }}>
            {recorder.error || 'A gravação falhou.'}
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={recorder.start} style={primaryButton}>Gravar de novo</button>
            <button type="button" onClick={onCancel} style={secondaryButton}>Gravar depois</button>
          </div>
        </div>
      )}
    </div>
  );
};
