import React, { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL, apiRequest, describeRequestError, getStoredToken } from '../services/api';
import { RemoteBrowserClient, RemoteNotice, remoteSocketUrl } from '../spike/RemoteBrowserClient';
import { decideKey, mapPointToRemote, modifiersOf, mouseButtonOf, wheelDeltaInPixels } from '../spike/remoteInput';
import { MetricsSnapshot, RemoteMetrics } from '../spike/remoteMetrics';

type Status = 'idle' | 'opening' | 'connected' | 'closed';

interface RecordingInfo {
  filePath: string;
  durationMs: number;
  bytes: number;
  framesWritten: number;
  visitedUrls: { url: string; atUtc: string }[];
}

const box: React.CSSProperties = { border: '1px solid #e5e7eb', borderRadius: 6, padding: '0.5rem 0.75rem', fontSize: '0.8rem' };
const button: React.CSSProperties = { padding: '0.35rem 0.7rem', border: '1px solid #111', background: '#fff', borderRadius: 4, cursor: 'pointer' };

/**
 * Spike D01 (roteiro R6): navegador que roda no servidor e que o usuário controla por esta tela.
 * Fora da Navbar e da sidebar: acesso só digitando /spike/navegador-remoto.
 * S: só exibe e liga os eventos do DOM às funções puras de spike/ e ao cliente do canal.
 */
export const RemoteBrowserSpikePage: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const keySinkRef = useRef<HTMLTextAreaElement>(null);
  const clientRef = useRef<RemoteBrowserClient | null>(null);
  const metricsRef = useRef(new RemoteMetrics());
  const remoteSizeRef = useRef({ w: 1280, h: 720 });
  const pressedButtonRef = useRef<'none' | 'left' | 'middle' | 'right'>('none');
  const lastMoveRef = useRef(0);
  const drawingRef = useRef(false);
  const pendingFrameRef = useRef<Blob | null>(null);

  const [status, setStatus] = useState<Status>('idle');
  const [urlInput, setUrlInput] = useState('https://pt.wikipedia.org/wiki/Brasil');
  const [currentUrl, setCurrentUrl] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [lastRecording, setLastRecording] = useState<RecordingInfo | null>(null);
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);

  // Desenha só o quadro mais novo; quadros que chegam durante a decodificação substituem o pendente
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
    } finally {
      drawingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setMetrics(metricsRef.current.snapshot()), 500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => clientRef.current?.close(), []);

  const connect = useCallback(() => {
    const token = getStoredToken();
    if (!token) return;
    clientRef.current?.close();
    const client = new RemoteBrowserClient(remoteSocketUrl(API_BASE_URL), {
      onReady: (info) => {
        setStatus('connected');
        setCurrentUrl(info.url);
        remoteSizeRef.current = { w: info.viewport.width, h: info.viewport.height };
      },
      onFrame: (header, jpeg, bytes) => {
        remoteSizeRef.current = { w: header.w, h: header.h };
        metricsRef.current.frameReceived(bytes);
        void drawFrame(jpeg);
      },
      onNotice: (notice: RemoteNotice) => {
        if (notice.type === 'navigated') {
          setCurrentUrl(notice.url);
        } else if (notice.type === 'blocked') {
          setMessage(notice.message);
        } else {
          setMessage(`Sessão encerrada: ${notice.reason}.`);
          setRecording(false);
        }
      },
      onPong: (rtt) => setRttMs(Math.round(rtt)),
      onClose: (code, reason) => {
        setStatus('closed');
        if (code !== 1000 && code !== 1005) setMessage((m) => m ?? `Canal fechado (${code} ${reason}).`);
      },
    });
    clientRef.current = client;
    client.connect(token);
  }, [drawFrame]);

  const openSession = async () => {
    setMessage(null);
    setStatus('opening');
    try {
      await apiRequest('/remote-sessions', { method: 'POST', body: JSON.stringify({ url: urlInput }) });
      connect();
    } catch (err) {
      setStatus('idle');
      setMessage(describeRequestError(err));
    }
  };

  const closeSession = async () => {
    clientRef.current?.close();
    clientRef.current = null;
    setRecording(false);
    try {
      await apiRequest('/remote-sessions', { method: 'DELETE' });
    } catch (err) {
      setMessage(describeRequestError(err));
    }
    setStatus('idle');
  };

  const startRecording = async () => {
    setMessage(null);
    try {
      await apiRequest('/remote-sessions/recording', { method: 'POST' });
      setRecording(true);
    } catch (err) {
      setMessage(describeRequestError(err));
    }
  };

  const stopRecording = async () => {
    try {
      const result = (await apiRequest('/remote-sessions/recording', { method: 'DELETE' })) as RecordingInfo;
      setLastRecording(result);
    } catch (err) {
      setMessage(describeRequestError(err));
    }
    setRecording(false);
  };

  const send = (payload: object, actionKind?: string) => {
    if (actionKind) metricsRef.current.actionSent(actionKind);
    clientRef.current?.send(payload);
  };

  const remotePoint = (event: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return mapPointToRemote(event.clientX, event.clientY, rect, remoteSizeRef.current.w, remoteSizeRef.current.h);
  };

  // Rolagem: listener nativo (passive: false) para impedir a rolagem da página local
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = remotePoint(event);
      send(
        {
          type: 'wheel',
          ...point,
          deltaX: wheelDeltaInPixels(event.deltaX, event.deltaMode, remoteSizeRef.current.h),
          deltaY: wheelDeltaInPixels(event.deltaY, event.deltaMode, remoteSizeRef.current.h),
          modifiers: modifiersOf(event),
        },
        'rolagem'
      );
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  });

  const onMouseDown = (event: React.MouseEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    keySinkRef.current?.focus();
    const button = mouseButtonOf(event.button);
    pressedButtonRef.current = button;
    send({ type: 'mouse', action: 'down', ...remotePoint(event), button, clickCount: event.detail || 1, modifiers: modifiersOf(event) }, 'clique');
  };

  const onMouseUp = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const button = mouseButtonOf(event.button);
    pressedButtonRef.current = 'none';
    send({ type: 'mouse', action: 'up', ...remotePoint(event), button, clickCount: event.detail || 1, modifiers: modifiersOf(event) });
  };

  const onMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const now = performance.now();
    if (now - lastMoveRef.current < 33) return; // no máximo ~30 movimentos por segundo
    lastMoveRef.current = now;
    send({ type: 'mouse', action: 'move', ...remotePoint(event), button: pressedButtonRef.current, clickCount: 0, modifiers: modifiersOf(event) });
  };

  const onKey = (action: 'down' | 'up') => (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const decision = decideKey(event.nativeEvent, action);
    if (decision.kind === 'local') return;
    event.preventDefault();
    send(decision.message, action === 'down' ? 'tecla' : undefined);
  };

  const onPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    if (text) send({ type: 'text', text: text.slice(0, 10_000) }, 'colar');
  };

  // Texto composto que não veio como keydown (IME, alguns acentos): vai como texto e limpa o campo
  const onInput = (event: React.FormEvent<HTMLTextAreaElement>) => {
    const sink = event.currentTarget;
    if (sink.value) {
      send({ type: 'text', text: sink.value }, 'tecla');
      sink.value = '';
    }
  };

  const downloadMetrics = () => {
    const snapshot = metricsRef.current.snapshot();
    const blob = new Blob(
      [JSON.stringify({ geradoEm: new Date().toISOString(), apiBaseUrl: API_BASE_URL, navegador: navigator.userAgent, rttMs, resumo: snapshot, amostras: metricsRef.current.latencies }, null, 2)],
      { type: 'application/json' }
    );
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `metricas-navegador-remoto-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const connected = status === 'connected';
  const fmt = (v: number | null | undefined, unit = 'ms') => (v === null || v === undefined ? '—' : `${Math.round(v)} ${unit}`);

  return (
    <div style={{ padding: '1rem 1.5rem', maxWidth: 1340, margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.2rem', margin: '0 0 0.25rem' }}>Spike: navegador remoto</h1>
      <p style={{ fontSize: '0.8rem', color: '#6b7280', margin: '0 0 0.75rem' }}>
        Experimento descartável (D01). O navegador roda no servidor; tudo o que você digita vai para ele e não é registrado em log.
      </p>

      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.5rem' }}>
        <button style={button} disabled={!connected} onClick={() => send({ type: 'back' }, 'navegação')}>Voltar</button>
        <button style={button} disabled={!connected} onClick={() => send({ type: 'reload' }, 'navegação')}>Recarregar</button>
        <form
          style={{ flex: 1, display: 'flex', gap: '0.4rem', minWidth: 300 }}
          onSubmit={(event) => {
            event.preventDefault();
            if (connected) send({ type: 'navigate', url: urlInput.trim() }, 'navegação');
            else void openSession();
          }}
        >
          <input
            value={urlInput}
            onChange={(event) => setUrlInput(event.target.value)}
            style={{ flex: 1, padding: '0.35rem 0.5rem', border: '1px solid #d1d5db', borderRadius: 4 }}
            aria-label="Endereço"
          />
          <button style={button} type="submit">{connected ? 'Ir' : status === 'opening' ? 'Abrindo…' : 'Abrir sessão'}</button>
        </form>
        {connected && !recording && <button style={button} onClick={startRecording}>● Gravar</button>}
        {connected && recording && <button style={{ ...button, background: '#fee2e2' }} onClick={stopRecording}>■ Parar</button>}
        {(connected || status === 'closed') && <button style={button} onClick={closeSession}>Encerrar</button>}
        {status === 'closed' && <button style={button} onClick={connect}>Reconectar</button>}
      </div>

      <div style={{ fontSize: '0.75rem', color: '#374151', marginBottom: '0.4rem', wordBreak: 'break-all' }}>
        {connected ? <>Página remota: {currentUrl || '—'} {recording && <strong style={{ color: '#b91c1c' }}> · GRAVANDO</strong>}</> : `Estado: ${status}`}
      </div>
      {message && <div style={{ ...box, background: '#fef3c7', marginBottom: '0.5rem' }}>{message}</div>}

      <div style={{ position: 'relative' }}>
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          onMouseDown={onMouseDown}
          onMouseUp={onMouseUp}
          onMouseMove={onMouseMove}
          onContextMenu={(event) => event.preventDefault()}
          style={{
            width: '100%',
            aspectRatio: '16 / 9',
            background: '#111827',
            outline: focused ? '2px solid #2563eb' : '1px solid #d1d5db',
            cursor: connected ? 'default' : 'not-allowed',
            display: 'block',
          }}
        />
        {/* Recebe o teclado (inclusive acentos, IME e colar) sem mostrar nada */}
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
      </div>
      <div style={{ fontSize: '0.7rem', color: '#6b7280', marginTop: '0.25rem' }}>
        {focused ? 'Teclado ligado ao navegador remoto.' : 'Clique na tela remota para usar o teclado.'}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
        <div style={box}>Atraso (ação → quadro): mediana <strong>{fmt(metrics?.medianMs)}</strong> · p95 <strong>{fmt(metrics?.p95Ms)}</strong> · {metrics?.samples ?? 0} amostras</div>
        <div style={box}>Quadros/s: <strong>{metrics?.fps ?? 0}</strong></div>
        <div style={box}>Recebido: <strong>{metrics ? metrics.kbPerSecond.toFixed(0) : 0} KB/s</strong></div>
        <div style={box}>Ida e volta (ping): <strong>{fmt(rttMs)}</strong></div>
        <button style={button} onClick={downloadMetrics}>Baixar métricas (JSON)</button>
      </div>

      {lastRecording && (
        <div style={{ ...box, marginTop: '0.75rem' }}>
          <strong>Última gravação</strong> (no servidor): {lastRecording.filePath} · {(lastRecording.durationMs / 1000).toFixed(1)} s ·{' '}
          {(lastRecording.bytes / 1024).toFixed(0)} KiB · {lastRecording.framesWritten} quadros · {lastRecording.visitedUrls.length} URL(s)
        </div>
      )}
    </div>
  );
};
