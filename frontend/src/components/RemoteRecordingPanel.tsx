import React, { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL, ApiError, describeRequestError, getStoredToken } from '../services/api';
import { REMOTE_CLOSE, RemoteBrowserClient, RemoteNotice, remoteSocketUrl } from '../remote/RemoteBrowserClient';
import { decideKey, mapPointToRemote, modifiersOf, mouseButtonOf, wheelDeltaInPixels } from '../remote/remoteInput';
import {
  DeferredRemoteSessionCloser,
  closeRemoteSession,
  closeRemoteSessionOnExit,
  createSharedOpener,
  startRemoteRecording,
  stopRemoteRecording,
} from '../services/remoteSession';

/**
 * D117: gravação de vídeo em alta integridade. O navegador roda no servidor do Veridit; esta tela
 * mostra os quadros e repassa mouse e teclado. Gravar e Parar são do servidor, que grava, calcula o
 * hash, cobra o crédito e conclui o registro.
 * Só exibe (S): o protocolo fica no RemoteBrowserClient, a tradução da entrada em remote/remoteInput
 * e as rotas em services/remoteSession (D).
 * Ao desmontar (fechar o painel, sair da tela, fechar a aba), a sessão é destruída no servidor.
 */
interface RemoteRecordingPanelProps {
  recordId: string;
  onCompleted: (record: any) => void;
  /** Desistiu; o registro continua PENDING (ou FAILED, se a gravação foi cancelada) e pode ser gravado pelos detalhes. */
  onCancel: () => void;
  onOpenWallet: () => void;
  onBusyChange?: (busy: boolean) => void;
}

/** Um por aplicação: a remontagem do mesmo registro cancela o fechamento da desmontagem anterior. */
const deferredCloser = new DeferredRemoteSessionCloser();
const openSession = createSharedOpener();

type PanelState = 'opening' | 'ready' | 'recording' | 'stopping' | 'ended' | 'error';

const formatClock = (ms: number) => {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
};

const baseButton: React.CSSProperties = {
  padding: '0.6rem 1rem',
  backgroundColor: '#ffffff',
  color: '#111827',
  border: '1px solid #111827',
  fontSize: '0.7rem',
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  cursor: 'pointer',
};
const primaryButton: React.CSSProperties = { ...baseButton, backgroundColor: '#111827', color: '#ffffff' };
const recordButton: React.CSSProperties = { ...baseButton, backgroundColor: '#991b1b', borderColor: '#991b1b', color: '#ffffff' };
const smallButton: React.CSSProperties = { ...baseButton, padding: '0.35rem 0.6rem', textTransform: 'none', letterSpacing: 0 };
const disabled = (style: React.CSSProperties, off: boolean): React.CSSProperties => (off ? { ...style, opacity: 0.5, cursor: 'not-allowed' } : style);

export const RemoteRecordingPanel: React.FC<RemoteRecordingPanelProps> = ({ recordId, onCompleted, onCancel, onOpenWallet, onBusyChange }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const keySinkRef = useRef<HTMLTextAreaElement>(null);
  const clientRef = useRef<RemoteBrowserClient | null>(null);
  const remoteSizeRef = useRef({ w: 1280, h: 720 });
  const pressedButtonRef = useRef<'none' | 'left' | 'middle' | 'right'>('none');
  const lastMoveRef = useRef(0);
  const drawingRef = useRef(false);
  const pendingFrameRef = useRef<Blob | null>(null);
  /** A sessão terminou de propósito (concluída ou cancelada): a desmontagem não precisa fechá-la. */
  const finishedRef = useRef(false);
  const stoppingRef = useRef(false);

  const [state, setState] = useState<PanelState>('opening');
  const [urlInput, setUrlInput] = useState('');
  const [currentUrl, setCurrentUrl] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [noCredits, setNoCredits] = useState(false);
  const [maxRecordingMs, setMaxRecordingMs] = useState(120_000);
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [focused, setFocused] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const busy = state === 'recording' || state === 'stopping';
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  // Desenha só o quadro mais novo; os que chegam durante a decodificação substituem o pendente
  const drawFrame = useCallback(async (blob: Blob) => {
    pendingFrameRef.current = blob;
    if (drawingRef.current) return;
    drawingRef.current = true;
    try {
      while (pendingFrameRef.current) {
        const next = pendingFrameRef.current;
        pendingFrameRef.current = null;
        const bitmap = await createImageBitmap(next);
        const canvas = canvasRef.current;
        if (canvas) {
          if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
          }
          canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
        }
        bitmap.close();
      }
    } catch {
      // quadro corrompido: o próximo resolve
    } finally {
      drawingRef.current = false;
    }
  }, []);

  const stop = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setState('stopping');
    setMessage(null);
    try {
      const record = await stopRemoteRecording();
      finishedRef.current = true;
      clientRef.current?.close();
      onCompleted(record);
    } catch (err) {
      // O servidor estorna e destrói a sessão quando a conclusão falha
      finishedRef.current = true;
      clientRef.current?.close();
      setState('error');
      setMessage(`${describeRequestError(err)} O crédito não foi cobrado; abra o navegador remoto de novo para gravar.`);
    } finally {
      stoppingRef.current = false;
    }
  }, [onCompleted]);
  const stopRef = useRef(stop);
  stopRef.current = stop;

  // Abre a sessão do registro e liga o canal; ao sair, destrói a sessão no servidor
  useEffect(() => {
    let cancelled = false;
    finishedRef.current = false;
    deferredCloser.cancel();
    setState('opening');
    setMessage(null);
    (async () => {
      try {
        const opened = await openSession(recordId);
        if (cancelled) return;
        setMaxRecordingMs(opened.maxRecordingMs || 120_000);
        setCurrentUrl(opened.currentUrl);
        setUrlInput(opened.currentUrl);
        remoteSizeRef.current = { w: opened.viewport.width, h: opened.viewport.height };
        const token = getStoredToken();
        if (!token) return;
        const client = new RemoteBrowserClient(remoteSocketUrl(API_BASE_URL), {
          onReady: (info) => {
            remoteSizeRef.current = { w: info.viewport.width, h: info.viewport.height };
            setCurrentUrl(info.url);
            setState(info.recording ? 'recording' : 'ready');
            if (info.recording) setRecordingStartedAt((t) => t ?? Date.now());
          },
          onFrame: (header, jpeg) => {
            remoteSizeRef.current = { w: header.w, h: header.h };
            void drawFrame(jpeg);
          },
          onNotice: (notice: RemoteNotice) => {
            if (notice.type === 'navigated') {
              setCurrentUrl(notice.url);
              setUrlInput(notice.url);
            } else if (notice.type === 'blocked') setMessage(notice.message);
            else if (notice.type === 'recording-limit') {
              setMessage(`A gravação chegou ao limite de ${formatClock(notice.maxDurationMs)} e está sendo concluída.`);
              void stopRef.current();
            } else if (!finishedRef.current && !stoppingRef.current) {
              setState('ended');
              setMessage(`O navegador remoto foi encerrado: ${notice.reason}. Nada foi cobrado.`);
            }
          },
          onClose: (code) => {
            if (finishedRef.current || stoppingRef.current) return;
            setState('ended');
            setMessage((current) =>
              current ??
              (code === REMOTE_CLOSE.unauthorized
                ? 'Sua sessão no Veridit terminou ou mudou de organização. O navegador remoto foi encerrado.'
                : code === REMOTE_CLOSE.notFound
                  ? 'O navegador remoto não está mais aberto (tempo limite ou encerrado).'
                  : 'A conexão com o navegador remoto caiu.')
            );
          },
        });
        clientRef.current = client;
        client.connect(token);
      } catch (err) {
        if (cancelled) return;
        setState('error');
        setMessage(describeRequestError(err));
      }
    })();
    const onPageHide = () => {
      if (!finishedRef.current) closeRemoteSessionOnExit();
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onPageHide);
      clientRef.current?.close();
      clientRef.current = null;
      if (!finishedRef.current) deferredCloser.schedule();
    };
  }, [recordId, attempt, drawFrame]);

  // Relógio da gravação
  useEffect(() => {
    if (state !== 'recording' || recordingStartedAt === null) return;
    const timer = window.setInterval(() => setElapsedMs(Date.now() - recordingStartedAt), 250);
    return () => window.clearInterval(timer);
  }, [state, recordingStartedAt]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === screenRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const start = async () => {
    setMessage(null);
    setNoCredits(false);
    try {
      const started = await startRemoteRecording();
      if (started.maxRecordingMs) setMaxRecordingMs(started.maxRecordingMs);
      setRecordingStartedAt(Date.now());
      setElapsedMs(0);
      setState('recording');
    } catch (err) {
      setNoCredits(err instanceof ApiError && err.code === 'INSUFFICIENT_CREDITS');
      setMessage(describeRequestError(err));
    }
  };

  const cancel = async () => {
    finishedRef.current = true;
    clientRef.current?.close();
    try {
      await closeRemoteSession();
    } catch {
      // já encerrada no servidor (tempo limite): nada a desfazer
    }
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    onCancel();
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void screenRef.current?.requestFullscreen().catch(() => setMessage('O navegador não permitiu a tela cheia.'));
    keySinkRef.current?.focus();
  };

  const interactive = state === 'ready' || state === 'recording';
  const send = (payload: object) => {
    if (interactive) clientRef.current?.send(payload);
  };
  const remotePoint = (event: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return mapPointToRemote(event.clientX, event.clientY, rect, remoteSizeRef.current.w, remoteSizeRef.current.h);
  };

  // Rolagem: ouvinte nativo (passive: false) para não rolar a página do Veridit
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      send({
        type: 'wheel',
        ...remotePoint(event),
        deltaX: wheelDeltaInPixels(event.deltaX, event.deltaMode, remoteSizeRef.current.h),
        deltaY: wheelDeltaInPixels(event.deltaY, event.deltaMode, remoteSizeRef.current.h),
        modifiers: modifiersOf(event),
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  });

  const onMouseDown = (event: React.MouseEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    keySinkRef.current?.focus();
    const button = mouseButtonOf(event.button);
    pressedButtonRef.current = button;
    send({ type: 'mouse', action: 'down', ...remotePoint(event), button, clickCount: event.detail || 1, modifiers: modifiersOf(event) });
  };
  const onMouseUp = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const button = mouseButtonOf(event.button);
    pressedButtonRef.current = 'none';
    send({ type: 'mouse', action: 'up', ...remotePoint(event), button, clickCount: event.detail || 1, modifiers: modifiersOf(event) });
  };
  const onMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const now = performance.now();
    if (now - lastMoveRef.current < 33) return; // até ~30 movimentos por segundo
    lastMoveRef.current = now;
    send({ type: 'mouse', action: 'move', ...remotePoint(event), button: pressedButtonRef.current, clickCount: 0, modifiers: modifiersOf(event) });
  };
  const onKey = (action: 'down' | 'up') => (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const decision = decideKey(event.nativeEvent, action);
    if (decision.kind === 'local') return;
    event.preventDefault();
    send(decision.message);
  };
  const onPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    if (text) send({ type: 'text', text: text.slice(0, 10_000) });
  };
  const onInput = (event: React.FormEvent<HTMLTextAreaElement>) => {
    const sink = event.currentTarget;
    if (sink.value) {
      send({ type: 'text', text: sink.value });
      sink.value = '';
    }
  };

  const remaining = Math.max(0, maxRecordingMs - elapsedMs);
  const aspect = `${remoteSizeRef.current.w} / ${remoteSizeRef.current.h}`;

  return (
    <div style={{ border: '1px solid #111827', padding: '1.5rem', backgroundColor: '#ffffff' }} aria-live="polite">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
        <div style={{ fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#111827' }}>
          Navegador remoto do Veridit · alta integridade
        </div>
        {state === 'recording' && (
          <span style={{ fontFamily: 'monospace', fontSize: '0.85rem', color: '#991b1b' }}>
            ● Gravando {formatClock(elapsedMs)} / {formatClock(maxRecordingMs)} (restam {formatClock(remaining)})
          </span>
        )}
      </div>
      <p style={{ fontSize: '0.8rem', color: '#4b5563', margin: '0 0 0.75rem' }}>
        Este navegador roda no servidor do Veridit, com o IP e o horário dele. Navegue até o que quer registrar e clique em
        Gravar; em Parar, o vídeo é concluído como prova. O que você digita vai só para o site aberto e não é guardado pelo
        Veridit; ao fechar, o navegador e os dados dele são apagados. O crédito é cobrado só quando a gravação é concluída.
      </p>

      {message && (
        <div role="alert" style={{ backgroundColor: state === 'error' || state === 'ended' ? '#fee2e2' : '#fef3c7', color: state === 'error' || state === 'ended' ? '#991b1b' : '#92400e', padding: '0.6rem 0.9rem', fontSize: '0.85rem', marginBottom: '0.75rem' }}>
          {message}
          {noCredits && (
            <button type="button" onClick={onOpenWallet} style={{ marginLeft: '0.5rem', background: 'none', border: 'none', padding: 0, color: 'inherit', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}>
              Ir para a carteira
            </button>
          )}
        </div>
      )}

      <div
        ref={screenRef}
        style={
          fullscreen
            ? { backgroundColor: '#111827', display: 'flex', flexDirection: 'column', height: '100vh', padding: '0.5rem', boxSizing: 'border-box' }
            : {}
        }
      >
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.5rem' }}>
          <button type="button" style={disabled(smallButton, !interactive)} disabled={!interactive} onClick={() => send({ type: 'back' })}>← Voltar</button>
          <button type="button" style={disabled(smallButton, !interactive)} disabled={!interactive} onClick={() => send({ type: 'reload' })}>Recarregar</button>
          <form
            style={{ flex: 1, display: 'flex', gap: '0.4rem', minWidth: 240 }}
            onSubmit={(event) => {
              event.preventDefault();
              const url = urlInput.trim();
              if (url) send({ type: 'navigate', url: /^https?:\/\//i.test(url) ? url : `https://${url}` });
            }}
          >
            <input
              value={urlInput}
              onChange={(event) => setUrlInput(event.target.value)}
              disabled={!interactive}
              aria-label="Endereço no navegador remoto"
              style={{ flex: 1, padding: '0.35rem 0.5rem', border: '1px solid #d1d5db', fontSize: '0.8rem', minWidth: 0 }}
            />
            <button type="submit" style={disabled(smallButton, !interactive)} disabled={!interactive}>Ir</button>
          </form>
          <button type="button" style={smallButton} onClick={toggleFullscreen}>{fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}</button>
          {fullscreen && state === 'ready' && <button type="button" style={recordButton} onClick={start}>● Gravar</button>}
          {fullscreen && state === 'recording' && (
            <button type="button" style={primaryButton} onClick={() => void stop()}>■ Parar {formatClock(elapsedMs)}</button>
          )}
        </div>

        <div style={{ position: 'relative', flex: fullscreen ? 1 : undefined, display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 0 }}>
          <canvas
            ref={canvasRef}
            width={1280}
            height={720}
            onMouseDown={onMouseDown}
            onMouseUp={onMouseUp}
            onMouseMove={onMouseMove}
            onContextMenu={(event) => event.preventDefault()}
            style={{
              width: fullscreen ? 'auto' : '100%',
              height: fullscreen ? '100%' : 'auto',
              maxWidth: '100%',
              aspectRatio: aspect,
              backgroundColor: '#111827',
              outline: focused ? '2px solid #2563eb' : '1px solid #d1d5db',
              cursor: interactive ? 'default' : 'wait',
              display: 'block',
            }}
          />
          {/* Recebe o teclado (acentos, IME e colar) sem mostrar nada */}
          <textarea
            ref={keySinkRef}
            aria-label="Teclado do navegador remoto"
            onKeyDown={onKey('down')}
            onKeyUp={onKey('up')}
            onPaste={onPaste}
            onInput={onInput}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0, border: 0, padding: 0, resize: 'none' }}
          />
          {state === 'opening' && (
            <div style={{ position: 'absolute', color: '#e5e7eb', fontSize: '0.9rem' }}>Abrindo o navegador remoto…</div>
          )}
        </div>
      </div>
      <div style={{ fontSize: '0.7rem', color: '#6b7280', margin: '0.3rem 0 1rem', wordBreak: 'break-all' }}>
        {focused ? 'Teclado ligado ao navegador remoto.' : 'Clique na tela remota para usar o teclado.'} {currentUrl && <>· Página: {currentUrl}</>}
      </div>

      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        {state === 'ready' && <button type="button" style={recordButton} onClick={start}>● Gravar</button>}
        {state === 'recording' && <button type="button" style={primaryButton} onClick={() => void stop()}>■ Parar e concluir</button>}
        {state === 'stopping' && <button type="button" style={disabled(primaryButton, true)} disabled>Concluindo…</button>}
        {(state === 'ended' || state === 'error') && (
          <button type="button" style={primaryButton} onClick={() => setAttempt((n) => n + 1)}>Abrir de novo</button>
        )}
        <button type="button" style={disabled(baseButton, state === 'stopping')} disabled={state === 'stopping'} onClick={cancel}>
          {state === 'recording' ? 'Cancelar gravação' : 'Gravar depois'}
        </button>
      </div>
    </div>
  );
};
