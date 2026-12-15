import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError, apiRequest, fetchEvidenceBlobUrl, fetchManifestBlobUrl, fetchReportBlobUrl, fetchZipBlobUrl, getStoredToken } from '../services/api';
import { ROUTES } from '../routes';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../services/permissions';
import { RecordSharingPanel } from '../components/RecordSharingPanel';
import { VideoRecorderPanel } from '../components/VideoRecorderPanel';
import { RemoteRecordingPanel } from '../components/RemoteRecordingPanel';
import { ScreenshotCapturePanel } from '../components/ScreenshotCapturePanel';
import { IntegrityBadge } from '../components/IntegrityBadge';
import { isRecordingSupported } from '../hooks/screenRecorder';
import { isFrameCaptureSupported } from '../hooks/screenFrameGrabber';
import { collectionDescription, collectionPeriod, integrityLevelOf, isAwaitingUserCapture } from '../services/recordDisplay';
import {
  BrowserCapabilities,
  INTEGRITY_TEXTS,
  IntegrityLevel,
  ServerCaptureMode,
  decideCaptureOption,
  isMobileDevice,
  preferredIntegrityLevel,
  startButtonLabel,
  userCaptureCustody,
} from '../services/captureOptions';

/** E-05 (D80, D83): OWNER se o usuário capturou; SHARED se o registro foi compartilhado com ele (só lê e baixa). */
type RecordAccess = 'OWNER' | 'SHARED';

interface RecordItem {
  id: string;
  targetUrl: string;
  status: 'PENDING' | 'CAPTURING' | 'COMPLETED' | 'FAILED';
  captureType: string;
  /** D116: alta (coleta pelo servidor) ou baixa (coleta pelo navegador do usuário). */
  integrityLevel?: IntegrityLevel;
  /** Título (Apêndice A). Registros anteriores ao C-15 não têm. */
  title?: string;
  internalReference?: string;
  sha256Hash?: string;
  serverIp?: string;
  capturedAt?: string;
  /** Início e fim da captura (Apêndice A). Registros anteriores ao C-15 não têm. */
  startedAt?: string;
  finishedAt?: string;
  createdAt: string;
  /** E-05 (D83). Ausente em backends anteriores ao E-05: tratado como OWNER. */
  access?: RecordAccess;
  metadata?: {
    /** Resultado da tentativa de captura (C-02): código HTTP, URL final e motivo da falha */
    capture?: {
      httpStatus?: number;
      httpStatusText?: string;
      finalUrl?: string;
      failureReason?: string;
      /** D98/D118: coleta feita no navegador do usuário e enviada; D117: gravação no navegador remoto. */
      source?: 'CLIENT_UPLOAD' | 'REMOTE_BROWSER';
      /** D100: IP de onde o envio chegou. */
      uploadedFromIp?: string;
      /** D100: duração declarada da gravação, em ms. */
      durationMs?: number;
    };
    /** Manifesto da coleta (C-09): o hash dele é registrado */
    manifest?: { sha256: string };
  };
}

interface RecordDetails {
  record: RecordItem & {
    filePath?: string;
    httpHeaders?: Record<string, string>;
  };
  /** E-05 (D82): com SHARED, a pessoa só lê e baixa. */
  access?: RecordAccess;
  isIntegrityValid: boolean;
  isManifestIntegrityValid?: boolean;
  /** Só é prova garantida se concluiu, a página respondeu 2xx e o arquivo confere com o hash (D10) */
  isEvidenceGuaranteed?: boolean;
  evidenceWarning?: string;
  responsibleUser: { id: string; name: string | null };
  evidenceSummary: { imageCount: number; videoCount: number };
}

const UNTITLED = 'Sem título';

/** Data e hora em UTC, coerentes com os metadados de auditoria (D07). */
const formatUtc = (value?: string) =>
  value
    ? `${new Date(value).toLocaleDateString('pt-BR', { timeZone: 'UTC' })} ${new Date(value).toLocaleTimeString('pt-BR', { timeZone: 'UTC' })}`
    : '—';

const plural = (count: number, singular: string, pluralForm: string) =>
  `${count} ${count === 1 ? singular : pluralForm}`;

/** F7: etiqueta dos registros compartilhados com o usuário (acesso só de leitura). */
const SharedBadge: React.FC = () => (
  <span
    title="Registro compartilhado com você: você pode ver e baixar, mas não capturar nem editar."
    style={{
      display: 'inline-block',
      padding: '0.1rem 0.45rem',
      border: '1px solid #1e40af',
      color: '#1e40af',
      backgroundColor: '#eff6ff',
      fontSize: '0.65rem',
      fontWeight: 700,
      letterSpacing: '0.06em',
      textTransform: 'uppercase',
      whiteSpace: 'nowrap'
    }}
  >
    Compartilhado comigo
  </span>
);

/** Registro criado cuja coleta é feita pela tela do usuário (D98, D116-D118). */
interface UserCaptureRecord {
  id: string;
  title: string;
  captureType: 'SCREENSHOT' | 'VIDEO';
  integrityLevel: IntegrityLevel;
}

/** O que o navegador consegue fazer (lido uma vez). */
function readBrowserCapabilities(): BrowserCapabilities {
  return {
    displayCapture: isFrameCaptureSupported(),
    screenRecording: isRecordingSupported(),
    mobile: typeof navigator !== 'undefined' && isMobileDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0),
  };
}

/** A organização ativa mudou no meio da captura (E-09): a captura para em vez de seguir com outro token. */
class OrganizationChangedError extends Error {}

interface DashboardProps {
  /** Tela definida pela rota: /capturar, /registros ou /registros/:recordId */
  view: 'capture' | 'records' | 'details';
}

export const DashboardPage: React.FC<DashboardProps> = ({ view }) => {
  const navigate = useNavigate();
  const { recordId } = useParams<{ recordId: string }>();
  const { activeOrganization, canDo, lockOrganization, balance, refreshBalance } = useAuth();
  const organizationId = activeOrganization?.id;
  // F4: o papel decide o que aparece; o backend continua recusando com 403 (D75)
  const canCapture = canDo('records:capture');
  const canAnnotate = canDo('records:annotate');
  const canShare = canDo('records:share');
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [recordsTab, setRecordsTab] = useState<'all' | 'mine' | 'shared'>('all');
  const [targetUrl, setTargetUrl] = useState('');
  const [title, setTitle] = useState('');
  const [captureType, setCaptureType] = useState<'SCREENSHOT' | 'VIDEO'>('SCREENSHOT');
  // D116: nível de integridade escolhido na criação (padrão: alta)
  const [integrityLevel, setIntegrityLevel] = useState<IntegrityLevel>('HIGH');
  const [serverModes, setServerModes] = useState<ServerCaptureMode[] | null>(null);
  const browserCaps = useMemo(readBrowserCapabilities, []);
  const [reference, setReference] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [insufficientCredits, setInsufficientCredits] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<RecordDetails | null>(null);
  const [activeStep, setActiveStep] = useState<number>(0);
  // URL local (blob:) do PNG da evidência, baixado com o token (ADR 5)
  const [evidenceUrl, setEvidenceUrl] = useState<string | null>(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [evidenceError, setEvidenceError] = useState('');
  const [recordsError, setRecordsError] = useState('');
  const [detailsError, setDetailsError] = useState('');
  // C-13: edição do título e da referência interna na tela de detalhes
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editReference, setEditReference] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  // REQ 09 (D98, D103): registro VIDEO recém-criado, com o painel de gravação aberto na nova captura
  const [videoRecord, setVideoRecord] = useState<UserCaptureRecord | null>(null);
  const [videoNotice, setVideoNotice] = useState('');
  // D105: painel de gravação aberto nos detalhes de um registro VIDEO pendente ou que falhou
  const [showDetailsRecorder, setShowDetailsRecorder] = useState(false);

  // Organização travada enquanto o painel grava ou envia: o envio usa o token da organização do registro
  const lockOrganizationRef = useRef(lockOrganization);
  lockOrganizationRef.current = lockOrganization;
  const unlockForVideoRef = useRef<(() => void) | null>(null);
  const handleRecorderBusy = useCallback((busy: boolean) => {
    if (busy && !unlockForVideoRef.current) {
      unlockForVideoRef.current = lockOrganizationRef.current();
    } else if (!busy && unlockForVideoRef.current) {
      unlockForVideoRef.current();
      unlockForVideoRef.current = null;
    }
  }, []);

  // Só a resposta do pedido mais recente vale: depois de uma troca de organização, a lista
  // (ou o erro) da organização anterior que chegar atrasada é descartada
  const latestRecordsRequest = useRef(0);

  const fetchRecords = async () => {
    const requestId = ++latestRecordsRequest.current;
    try {
      const data = await apiRequest('/records');
      if (requestId !== latestRecordsRequest.current) return;
      setRecords(data.records || []);
      setRecordsError('');
    } catch (err: any) {
      if (requestId !== latestRecordsRequest.current) return;
      // Não esconder a falha: sem isso a tela dizia "Nenhum registro encontrado"
      setRecordsError(err.message || 'Não foi possível carregar os registros.');
    }
  };

  // Recarrega a lista ao trocar de organização: os registros são da organização ativa (D79)
  useEffect(() => {
    fetchRecords();
  }, [organizationId]);

  // D116: combinações que este servidor oferece (ex.: navegador remoto desligado)
  useEffect(() => {
    if (view !== 'capture' || !canCapture) return;
    let active = true;
    apiRequest('/records/capture-modes')
      .then((data) => {
        if (active) setServerModes(Array.isArray(data.modes) ? data.modes : null);
      })
      .catch(() => {
        if (active) setServerModes(null);
      });
    return () => {
      active = false;
    };
  }, [view, canCapture, organizationId]);

  const captureOption = decideCaptureOption(captureType, integrityLevel, serverModes, browserCaps);
  // Painel aberto: a cadeia mostrada é a do registro criado, não a do formulário
  const custodyType = videoRecord?.captureType ?? captureType;
  const custodyLevel = videoRecord?.integrityLevel ?? integrityLevel;
  const custody = userCaptureCustody(custodyType, custodyLevel);
  const chooseCaptureType = (type: 'SCREENSHOT' | 'VIDEO') => {
    setCaptureType(type);
    setIntegrityLevel(preferredIntegrityLevel(type, serverModes, browserCaps));
  };
  // A lista do servidor chegou depois da escolha: se a combinação ficou indisponível, volta ao padrão
  useEffect(() => {
    if (!decideCaptureOption(captureType, integrityLevel, serverModes, browserCaps).available) {
      setIntegrityLevel(preferredIntegrityLevel(captureType, serverModes, browserCaps));
    }
  }, [serverModes]);

  // E-09: trocou de organização (ou voltou para a pessoal, D72) nos detalhes de um registro da
  // anterior: o registro não é mais acessível, então volta para o livro de registros
  const initialOrganizationId = useRef(organizationId);
  useEffect(() => {
    if (!initialOrganizationId.current) {
      initialOrganizationId.current = organizationId;
      return;
    }
    if (view === 'details' && organizationId && organizationId !== initialOrganizationId.current) {
      navigate(ROUTES.records, { replace: true });
    }
  }, [organizationId, view, navigate]);

  // O painel da nova captura foi aberto para um registro da organização anterior: fecha
  const videoRecordOrganization = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (videoRecord && organizationId !== videoRecordOrganization.current) {
      setVideoRecord(null);
      setVideoNotice('A organização ativa mudou. O registro ficou pendente na organização anterior; conclua a coleta pelos detalhes dele lá.');
    }
  }, [organizationId, videoRecord]);

  // /registros/:recordId: carrega os detalhes do registro indicado no endereço
  useEffect(() => {
    if (view === 'details' && recordId) {
      loadDetails(recordId);
    }
  }, [view, recordId]);

  // Libera a URL blob anterior quando a evidência muda ou a tela é desmontada
  useEffect(() => {
    return () => {
      if (evidenceUrl) URL.revokeObjectURL(evidenceUrl);
    };
  }, [evidenceUrl]);

  // REQ 08 + REQ 11: Iniciar e concluir captura de prova digital
  const handleStartCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUrl || !title.trim()) return;
    // D116: combinação fora do ar ou sem suporte no navegador: nem cria o registro (ficaria PENDING sem uso)
    if (!captureOption.available) {
      setError(captureOption.reason ?? 'Esta opção de coleta não está disponível.');
      return;
    }

    setError('');
    setVideoNotice('');
    setInsufficientCredits(false);
    setLoading(true);
    setActiveStep(1); // Pedido recebido

    // E-09: o registro nasce na organização ativa (D79) e a captura usa o mesmo token. O seletor
    // fica travado durante a captura; se a organização mudar mesmo assim (volta forçada para a
    // pessoal, D72, ou troca em outra aba), a captura para com um aviso claro
    const unlockOrganization = lockOrganization();
    const startToken = getStoredToken();
    const organizationChanged = () => getStoredToken() !== startToken;

    try {
      // 1. REQ 08 / REQ 09: Iniciar registro de conteúdo (tela ou vídeo)
      const createRes = await apiRequest('/records', {
        method: 'POST',
        body: JSON.stringify({ targetUrl, title, captureType, integrityLevel, internalReference: reference }),
      });

      const recordId = createRes.record.id;
      if (organizationChanged()) {
        throw new OrganizationChangedError(
          'A organização ativa mudou durante a captura. O registro foi iniciado na organização anterior, ' +
            'mas a página não foi capturada. Volte para aquela organização e tente de novo.'
        );
      }
      if (captureType === 'VIDEO' || integrityLevel === 'LOW') {
        // D98, D116-D118: a coleta é feita pelo painel (gravação local, quadro de tela ou navegador
        // remoto). Só a captura de tela em alta chama /capture (as outras responderiam 400)
        videoRecordOrganization.current = organizationId;
        setVideoRecord({ id: recordId, title, captureType, integrityLevel });
        setTargetUrl('');
        setTitle('');
        setReference('');
        await fetchRecords();
        return;
      }

      setActiveStep(2); // Página acessada pelo servidor

      setTimeout(() => {
        setActiveStep(3); // Capturando tela...
      }, 800);

      // 2. REQ 11: Executar captura headless e calcular SHA-256
      await apiRequest(`/records/${recordId}/capture`, {
        method: 'POST',
      });

      setActiveStep(4); // Hash SHA-256 calculado

      setTargetUrl('');
      setTitle('');
      setReference('');
      refreshBalance();
      navigate(ROUTES.recordDetails(recordId));
    } catch (err: any) {
      const noCredits = err instanceof ApiError && err.code === 'INSUFFICIENT_CREDITS';
      setInsufficientCredits(noCredits);
      setError(
        !(err instanceof OrganizationChangedError) && organizationChanged()
          ? 'A organização ativa mudou durante a captura e ela foi interrompida. Confira o livro de registros e tente de novo.'
          : err.message || 'Erro ao realizar captura da prova.'
      );
      refreshBalance();
      await fetchRecords();
    } finally {
      unlockOrganization();
      setLoading(false);
      setActiveStep(0);
    }
  };

  // REQ 09: vídeo enviado e registro concluído na nova captura
  const handleVideoCompleted = () => {
    const id = videoRecord?.id;
    setVideoRecord(null);
    refreshBalance();
    fetchRecords();
    if (id) navigate(ROUTES.recordDetails(id));
  };

  // D105: desistiu antes de enviar; o registro continua PENDING e pode ser gravado pelos detalhes
  const handleVideoCancelled = () => {
    setVideoRecord(null);
    setVideoNotice(
      'O registro ficou no livro de registros sem cobrança. Para concluir a coleta depois, abra os detalhes dele.'
    );
    fetchRecords();
  };

  // D105: vídeo gravado e enviado a partir dos detalhes de um registro pendente
  const handleDetailsVideoCompleted = () => {
    setShowDetailsRecorder(false);
    refreshBalance();
    fetchRecords();
    if (selectedRecord) loadDetails(selectedRecord.record.id);
  };

  /** D98, D116-D118: o painel de coleta certo para a combinação do registro. */
  const renderUserCapturePanel = (rec: UserCaptureRecord, onCompleted: () => void, onCancel: () => void) => {
    const common = {
      recordId: rec.id,
      onCompleted,
      onCancel,
      onOpenWallet: () => navigate(ROUTES.wallet),
      onBusyChange: handleRecorderBusy,
    };
    if (rec.captureType === 'SCREENSHOT') return <ScreenshotCapturePanel key={rec.id} {...common} />;
    if (rec.integrityLevel === 'HIGH') return <RemoteRecordingPanel key={rec.id} {...common} />;
    return <VideoRecorderPanel key={rec.id} {...common} />;
  };

  // C-09: baixa o manifesto da coleta (JSON), com o token no cabeçalho
  const handleDownloadManifest = async () => {
    if (!selectedRecord) return;
    try {
      const url = await fetchManifestBlobUrl(selectedRecord.record.id);
      const link = document.createElement('a');
      link.href = url;
      link.download = `manifesto_${selectedRecord.record.id}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      alert(err.message || 'Não foi possível baixar o manifesto.');
    }
  };

  // REQ 13: Visualizar detalhes do registro e integridade (a tela é aberta pela rota)
  const handleViewDetails = (id: string) => navigate(ROUTES.recordDetails(id));

  const loadDetails = async (id: string) => {
    setSelectedRecord(null);
    setShowDetailsRecorder(false);
    setDetailsError('');
    try {
      const data: RecordDetails = await apiRequest(`/records/${id}`);
      setSelectedRecord(data);
      await loadEvidence(data);
    } catch (err: any) {
      // Inclui registro inexistente ou de outro usuário (o backend responde 404 nos dois casos)
      setDetailsError(err.message || 'Não foi possível carregar o registro.');
    }
  };

  const startEditing = () => {
    if (!selectedRecord) return;
    setEditTitle(selectedRecord.record.title || '');
    setEditReference(selectedRecord.record.internalReference || '');
    setEditError('');
    setEditing(true);
  };

  // C-13: PATCH só altera título e referência; nenhum dos dois entra no hash, então a prova não muda
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord || !editTitle.trim()) return;

    setSavingEdit(true);
    setEditError('');
    try {
      const res = await apiRequest(`/records/${selectedRecord.record.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: editTitle, internalReference: editReference }),
      });
      setSelectedRecord({
        ...selectedRecord,
        record: {
          ...selectedRecord.record,
          title: res.record.title,
          internalReference: res.record.internalReference,
        },
      });
      setEditing(false);
    } catch (err: any) {
      setEditError(err.message || 'Não foi possível salvar as alterações.');
    } finally {
      setSavingEdit(false);
    }
  };

  // Carrega o PNG da evidência com autenticação (a tag <img> sozinha não envia o JWT)
  const loadEvidence = async (details: RecordDetails) => {
    setEvidenceUrl(null);
    setEvidenceError('');

    if (details.record.status !== 'COMPLETED') {
      setEvidenceError('Esta captura não foi concluída, então não há imagem da evidência.');
      return;
    }

    setEvidenceLoading(true);
    try {
      setEvidenceUrl(await fetchEvidenceBlobUrl(details.record.id));
    } catch (err: any) {
      setEvidenceError(err.message || 'Não foi possível carregar a evidência.');
    } finally {
      setEvidenceLoading(false);
    }
  };

  // Baixa o arquivo original da evidência (PNG ou WebM — o mesmo cujo SHA-256 foi registrado)
  const handleDownloadEvidence = () => {
    if (!evidenceUrl || !selectedRecord) return;
    const isVideo = selectedRecord.record.captureType === 'VIDEO';
    const link = document.createElement('a');
    link.href = evidenceUrl;
    link.download = `evidencia_${selectedRecord.record.id}.${isVideo ? 'webm' : 'png'}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  // REQ 14: gera e baixa o relatório PDF com os campos do Apêndice A e hashes verificados
  const handleDownloadReport = async () => {
    if (!selectedRecord) return;
    try {
      const url = await fetchReportBlobUrl(selectedRecord.record.id);
      const link = document.createElement('a');
      link.href = url;
      link.download = `relatorio_${selectedRecord.record.id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(err.message || 'Não foi possível gerar o relatório PDF.');
    }
  };

  // REQ 15: baixa o pacote ZIP contendo a evidência, o manifesto JSON e o relatório PDF
  const handleDownloadZip = async () => {
    if (!selectedRecord) return;
    try {
      const url = await fetchZipBlobUrl(selectedRecord.record.id);
      const link = document.createElement('a');
      link.href = url;
      link.download = `registro_${selectedRecord.record.id}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(err.message || 'Não foi possível gerar o arquivo ZIP.');
    }
  };

  // D10 / C-02: "AUTENTICADO" e "Garantida" só quando o backend confirma (2xx + concluída + hash confere)
  const guaranteed = selectedRecord?.isEvidenceGuaranteed === true;
  const isFailed = selectedRecord?.record.status === 'FAILED';
  const captureInfo = selectedRecord?.record.metadata?.capture;
  const manifestInfo = selectedRecord?.record.metadata?.manifest;
  const statusLabel = guaranteed ? 'AUTENTICADO' : isFailed ? 'FALHOU' : 'NÃO GARANTIDO';
  const statusColor = guaranteed ? '#15803d' : isFailed ? '#991b1b' : '#b45309';
  const sealColor = guaranteed ? '#991b1b' : '#9ca3af';
  const isShared = selectedRecord?.access === 'SHARED';
  // D105: registro VIDEO que não chegou a ser enviado (desistência, falha, sem crédito) pode ser gravado de novo
  // D116-D118: o mesmo vale para o quadro de tela em baixa integridade
  const detailsLevel = selectedRecord ? integrityLevelOf(selectedRecord.record) : 'HIGH';
  const canRecordVideo =
    canCapture &&
    !isShared &&
    !!selectedRecord &&
    (selectedRecord.record.captureType === 'VIDEO' || detailsLevel === 'LOW') &&
    (selectedRecord.record.status === 'PENDING' || selectedRecord.record.status === 'FAILED');
  // D98/D100: vídeo gravado no navegador do usuário; início/fim/duração vêm da gravação declarada
  const detailsPeriod = selectedRecord ? collectionPeriod(selectedRecord.record) : undefined;
  const isClientUpload = detailsPeriod?.clientUpload === true;
  // D118: no quadro de tela enviado, início e fim são o mesmo instante declarado
  const isClientScreenshot = isClientUpload && selectedRecord?.record.captureType === 'SCREENSHOT';
  const recordedStart = detailsPeriod?.start;
  const recordedEnd = detailsPeriod?.end;

  return (
    <div className="page" style={{ maxWidth: '1200px', margin: '2.5rem auto' }}>
      {/* =========================================================================
          TELA 7: DETALHES DO REGISTRO COM HASHES E SELO VERMELHO (REQ 13)
         ========================================================================= */}
      {view === 'details' && !selectedRecord ? (
        <div style={{ textAlign: 'center', padding: '4rem 0', color: detailsError ? '#991b1b' : '#6b7280' }}>
          <p style={{ fontSize: '1.1rem', marginBottom: '1.5rem' }}>
            {detailsError ? `Não foi possível abrir o registro: ${detailsError}` : 'Carregando registro...'}
          </p>
          {detailsError && (
            <button
              onClick={() => navigate(ROUTES.records)}
              style={{
                padding: '0.75rem 1.5rem',
                backgroundColor: '#ffffff',
                border: '1px solid #111827',
                color: '#111827',
                fontSize: '0.75rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                cursor: 'pointer'
              }}
            >
              ← Voltar ao livro de registros
            </button>
          )}
        </div>
      ) : view === 'details' && selectedRecord ? (
        <div>
          {/* Breadcrumb e Ações */}
          <div className="toolbar" style={{
            borderBottom: '1px solid #111827',
            paddingBottom: '1rem',
            marginBottom: '2rem'
          }}>
            <div style={{ fontSize: '0.85rem', color: '#6b7280' }}>
              <span
                onClick={() => navigate(ROUTES.records)}
                style={{ cursor: 'pointer', textDecoration: 'underline', color: '#111827' }}
              >
                Livro de registros
              </span>{' '}
              / Nº {selectedRecord.record.id.substring(0, 8)}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem' }}>
              <button
                onClick={handleDownloadEvidence}
                disabled={!evidenceUrl}
                title={evidenceUrl ? 'Baixar o PNG original da evidência' : 'Evidência indisponível'}
                style={{
                  padding: '0.6rem 1.2rem',
                  backgroundColor: evidenceUrl ? '#111827' : '#e5e7eb',
                  border: '1px solid #111827',
                  color: evidenceUrl ? '#ffffff' : '#6b7280',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  cursor: evidenceUrl ? 'pointer' : 'not-allowed'
                }}
              >
                ↓ Baixar evidência ({selectedRecord.record.captureType === 'VIDEO' ? 'WebM' : 'PNG'})
              </button>
              {manifestInfo && (
                <button
                  onClick={handleDownloadManifest}
                  title="Baixar o manifesto da coleta (URL, código HTTP, data/hora UTC, IP, navegador, cabeçalhos e SHA-256 do PNG)"
                  style={{
                    padding: '0.6rem 1.2rem',
                    backgroundColor: '#ffffff',
                    border: '1px solid #111827',
                    color: '#111827',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    cursor: 'pointer'
                  }}
                >
                  ↓ Baixar manifesto (JSON)
                </button>
              )}
              {selectedRecord.record.status === 'COMPLETED' && (
                <>
                  <button
                    onClick={handleDownloadReport}
                    title="Gerar e baixar o relatório PDF do registro (Apêndice A + hashes SHA-256)"
                    style={{
                      padding: '0.6rem 1.2rem',
                      backgroundColor: '#ffffff',
                      border: '1px solid #111827',
                      color: '#111827',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      cursor: 'pointer'
                    }}
                  >
                    ↓ Relatório (PDF)
                  </button>
                  <button
                    onClick={handleDownloadZip}
                    title="Baixar o pacote .ZIP completo (evidência, manifesto JSON e relatório PDF)"
                    style={{
                      padding: '0.6rem 1.2rem',
                      backgroundColor: '#ffffff',
                      border: '1px solid #111827',
                      color: '#111827',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      cursor: 'pointer'
                    }}
                  >
                    ↓ Baixar .ZIP
                  </button>
                </>
              )}
              {canRecordVideo && !showDetailsRecorder && (
                <button
                  onClick={() => setShowDetailsRecorder(true)}
                  style={{
                    padding: '0.6rem 1.2rem',
                    backgroundColor: '#111827',
                    border: '1px solid #111827',
                    color: '#ffffff',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase'
                  }}
                >
                  {selectedRecord.record.captureType === 'VIDEO'
                    ? detailsLevel === 'HIGH'
                      ? '● Gravar no navegador remoto'
                      : '● Gravar vídeo'
                    : '● Capturar a tela'}
                </button>
              )}
              {canCapture && !isShared && (
                <button
                  onClick={() => navigate(ROUTES.capture)}
                  style={{
                    padding: '0.6rem 1.2rem',
                    backgroundColor: '#ffffff',
                    border: '1px solid #111827',
                    color: '#111827',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase'
                  }}
                >
                  + Nova Captura
                </button>
              )}
            </div>
          </div>

          <div className="split split--details">
            {/* Coluna da Esquerda: Mockup da Página Capturada e Hashes */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <span style={{ display: 'inline-block', width: '8px', height: '8px', backgroundColor: statusColor }}></span>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.1em', color: statusColor, textTransform: 'uppercase' }}>
                  {statusLabel}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem', marginBottom: '0.35rem' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#6b7280' }}>
                  Registro Nº {selectedRecord.record.id.substring(0, 8)}
                  <IntegrityBadge level={detailsLevel} />
                  {isShared && <SharedBadge />}
                </span>
                {/* D82: quem recebeu o registro só lê; D77: editar segue o papel de captura */}
                {!editing && canAnnotate && !isShared && (
                  <button
                    type="button"
                    onClick={startEditing}
                    style={{ background: 'none', border: 'none', padding: 0, color: '#111827', fontSize: '0.8rem', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}
                  >
                    Editar título e referência
                  </button>
                )}
              </div>

              {editing ? (
                <form onSubmit={handleSaveEdit} style={{ border: '1px solid #111827', padding: '1.25rem', marginBottom: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {editError && (
                    <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '0.6rem 0.85rem', borderLeft: '3px solid #991b1b', fontSize: '0.85rem' }}>
                      {editError}
                    </div>
                  )}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.08em', marginBottom: '0.35rem', color: '#111827', textTransform: 'uppercase' }}>
                      Título do registro
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={editTitle}
                      maxLength={200}
                      onChange={(e) => setEditTitle(e.target.value)}
                      style={{ width: '100%', padding: '0.5rem 0', border: 'none', borderBottom: '1px solid #111827', backgroundColor: 'transparent', color: '#000000', fontSize: '1rem', outline: 'none' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.08em', marginBottom: '0.35rem', color: '#111827', textTransform: 'uppercase' }}>
                      Referência interna (opcional)
                    </label>
                    <input
                      type="text"
                      value={editReference}
                      maxLength={120}
                      onChange={(e) => setEditReference(e.target.value)}
                      style={{ width: '100%', padding: '0.5rem 0', border: 'none', borderBottom: '1px solid #d1d5db', backgroundColor: 'transparent', color: '#000000', fontSize: '0.9rem', outline: 'none' }}
                    />
                  </div>
                  <p style={{ fontSize: '0.75rem', color: '#6b7280', margin: 0 }}>
                    O título e a referência não fazem parte da prova: alterá-los não muda a imagem nem o hash SHA-256.
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                    <button
                      type="submit"
                      disabled={savingEdit}
                      style={{ padding: '0.6rem 1.2rem', backgroundColor: '#111827', border: '1px solid #111827', color: '#ffffff', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', cursor: 'pointer', opacity: savingEdit ? 0.7 : 1 }}
                    >
                      {savingEdit ? 'Salvando...' : 'Salvar'}
                    </button>
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={() => setEditing(false)}
                      style={{ padding: '0.6rem 1.2rem', backgroundColor: '#ffffff', border: '1px solid #111827', color: '#111827', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', cursor: 'pointer' }}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : (
                <h1 style={{ fontSize: '2.5rem', fontWeight: 400, color: selectedRecord.record.title ? '#000000' : '#9ca3af', fontStyle: selectedRecord.record.title ? 'normal' : 'italic', marginBottom: '0.5rem', overflowWrap: 'anywhere' }}>
                  {selectedRecord.record.title || UNTITLED}
                </h1>
              )}

              <div style={{ fontSize: '0.95rem', color: '#4b5563', marginBottom: selectedRecord.record.internalReference ? '0.75rem' : '2rem', wordBreak: 'break-all' }}>
                {selectedRecord.record.targetUrl}
              </div>

              {selectedRecord.record.internalReference && (
                <div style={{ fontSize: '0.85rem', color: '#111827', marginBottom: '2rem', overflowWrap: 'anywhere' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#6b7280', marginRight: '0.5rem' }}>
                    Referência interna
                  </span>
                  {selectedRecord.record.internalReference}
                </div>
              )}

              {!guaranteed && (
                <div style={{
                  backgroundColor: isFailed ? '#fee2e2' : '#fef3c7',
                  color: isFailed ? '#991b1b' : '#92400e',
                  borderLeft: `3px solid ${isFailed ? '#991b1b' : '#b45309'}`,
                  padding: '0.75rem 1rem',
                  marginBottom: '1.5rem',
                  fontSize: '0.85rem',
                  overflowWrap: 'anywhere'
                }}>
                  <strong>{isFailed ? 'Captura falhou. ' : 'Prova não garantida. '}</strong>
                  {selectedRecord.evidenceWarning || 'Não foi possível confirmar a validade desta captura.'}
                </div>
              )}

              {canRecordVideo && showDetailsRecorder && (
                <div style={{ marginBottom: '1.5rem' }}>
                  {renderUserCapturePanel(
                    {
                      id: selectedRecord.record.id,
                      title: selectedRecord.record.title || UNTITLED,
                      captureType: selectedRecord.record.captureType === 'VIDEO' ? 'VIDEO' : 'SCREENSHOT',
                      integrityLevel: detailsLevel,
                    },
                    handleDetailsVideoCompleted,
                    () => {
                      setShowDetailsRecorder(false);
                      // A gravação remota cancelada marca o registro como FAILED (crédito estornado)
                      loadDetails(selectedRecord.record.id);
                    }
                  )}
                </div>
              )}

              {/* Moldura de Navegador para a Imagem */}
              <div style={{ border: '1px solid #111827', marginBottom: '0.5rem' }}>
                <div style={{
                  backgroundColor: '#f3f4f6',
                  borderBottom: '1px solid #111827',
                  padding: '0.5rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  fontSize: '0.75rem',
                  color: '#4b5563'
                }}>
                  <span style={{ flexShrink: 0 }}>□ □</span>
                  <span
                    title={selectedRecord.record.targetUrl}
                    style={{ color: '#111827', fontWeight: 500, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    {selectedRecord.record.targetUrl}
                  </span>
                </div>

                <div style={{ maxHeight: '420px', overflowY: 'auto', backgroundColor: '#ffffff' }}>
                  {evidenceUrl ? (
                    selectedRecord.record.captureType === 'VIDEO' ? (
                      <video
                        src={evidenceUrl}
                        controls
                        style={{ width: '100%', display: 'block', backgroundColor: '#000000' }}
                      />
                    ) : (
                      <img
                        src={evidenceUrl}
                        alt="Evidência Capturada"
                        style={{ width: '100%', display: 'block' }}
                      />
                    )
                  ) : (
                    <div style={{ padding: '3rem 1.5rem', textAlign: 'center', fontSize: '0.85rem', color: evidenceError ? '#991b1b' : '#6b7280' }}>
                      {evidenceLoading ? 'Carregando evidência...' : evidenceError || 'Evidência indisponível.'}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ fontSize: '0.75rem', color: '#6b7280', marginBottom: '2.5rem' }}>
                {collectionDescription(selectedRecord.record)} · Custódia Digital Imutável
              </div>

              {/* Tabela de Arquivos e Integridade (Figma Tela 7) */}
              <div style={{ borderTop: '2px solid #111827', paddingTop: '1.5rem' }}>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 400, marginBottom: '1rem', color: '#000000' }}>
                  Arquivos e integridade
                </h3>

                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #111827' }}>
                      <th style={{ padding: '0.5rem 0', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' }}>ARQUIVO</th>
                      <th style={{ padding: '0.5rem 0', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' }}>STATUS</th>
                      <th style={{ padding: '0.5rem 0', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' }}>HASH SHA-256</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                      <td style={{ padding: '0.75rem 0', fontWeight: 600 }}>{selectedRecord.record.captureType === 'VIDEO' ? 'gravacao.webm' : 'captura.png'}</td>
                      <td style={{ padding: '0.75rem 0', color: selectedRecord.isIntegrityValid ? '#15803d' : '#991b1b', fontWeight: 600 }}>
                        {selectedRecord.isIntegrityValid ? '✓ Íntegro' : selectedRecord.record.sha256Hash ? '✗ Inválido' : '— Sem arquivo'}
                      </td>
                      <td style={{ padding: '0.75rem 0', fontFamily: 'monospace', fontSize: '0.75rem', wordBreak: 'break-all', color: '#111827' }}>
                        {selectedRecord.record.sha256Hash || '—'}
                      </td>
                    </tr>
                    {manifestInfo && (
                      <tr style={{ borderBottom: '1px solid #e5e7eb' }}>
                        <td style={{ padding: '0.75rem 0', fontWeight: 600 }}>manifest.json</td>
                        <td style={{ padding: '0.75rem 0', color: selectedRecord.isManifestIntegrityValid ? '#15803d' : '#991b1b', fontWeight: 600 }}>
                          {selectedRecord.isManifestIntegrityValid ? '✓ Íntegro' : '✗ Inválido'}
                        </td>
                        <td style={{ padding: '0.75rem 0', fontFamily: 'monospace', fontSize: '0.75rem', wordBreak: 'break-all', color: '#111827' }}>
                          {manifestInfo.sha256}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* E-09 (E-08, N2, ADR 11): compartilhamento explícito pelo responsável na organização de equipe */}
              {canShare && !isShared && activeOrganization && !activeOrganization.personal && (
                <RecordSharingPanel recordId={selectedRecord.record.id} />
              )}
            </div>

            {/* Coluna da Direita: Selo Vermelho de Autenticidade e Metadados Legais */}
            <div className="aside" style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center'
            }}>
              {/* O Selo Vermelho Autêntico do Veridit (Estilo Tela 7 do Figma) */}
              <div style={{
                width: '160px',
                height: '160px',
                borderRadius: '50%',
                border: `3px double ${sealColor}`,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                color: sealColor,
                margin: '1rem 0 2.5rem',
                transform: 'rotate(-5deg)',
                boxShadow: `0 0 0 1px ${sealColor} inset`
              }}>
                <span style={{ fontSize: '0.65rem', fontWeight: 700, letterSpacing: '0.15em', textTransform: 'uppercase' }}>
                  VERIDIT
                </span>
                <span style={{ fontSize: '0.55rem', letterSpacing: '0.08em', margin: '2px 0' }}>
                  {guaranteed ? 'REGISTRO AUTÊNTICO' : 'NÃO AUTENTICADO'}
                </span>
                <span style={{ fontSize: '1.25rem', fontFamily: 'serif', fontWeight: 700, margin: '2px 0' }}>
                  Nº {selectedRecord.record.id.substring(0, 4)}
                </span>
                <span style={{ fontSize: '0.55rem', letterSpacing: '0.12em', textTransform: 'uppercase' }}>
                  SHA-256
                </span>
              </div>

              {/* Tabela de Metadados Chave-Valor */}
              <div style={{ width: '100%', fontSize: '0.85rem' }}>
                {/* Campos do Apêndice A (REQ 13): id, título, início, fim, tipo, dados e responsável */}
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280', flexShrink: 0 }}>ID do registro:</span>
                  <strong style={{ fontFamily: 'monospace', fontSize: '0.75rem', color: '#111827', textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {selectedRecord.record.id}
                  </strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280', flexShrink: 0 }}>Título:</span>
                  <strong style={{ color: selectedRecord.record.title ? '#111827' : '#9ca3af', fontStyle: selectedRecord.record.title ? 'normal' : 'italic', textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {selectedRecord.record.title || UNTITLED}
                  </strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280', flexShrink: 0 }}>{isClientScreenshot ? 'Momento da captura (UTC, declarado):' : isClientUpload ? 'Início da gravação (UTC, declarado):' : 'Início (UTC):'}</span>
                  <strong style={{ color: '#111827', textAlign: 'right' }}>{formatUtc(recordedStart)}</strong>
                </div>

                {!isClientScreenshot && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280', flexShrink: 0 }}>{isClientUpload ? 'Fim da gravação (UTC, declarado):' : 'Fim (UTC):'}</span>
                  <strong style={{ color: '#111827', textAlign: 'right' }}>{formatUtc(recordedEnd)}</strong>
                </div>
                )}

                {isClientUpload && (
                  <>
                    {!isClientScreenshot && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                      <span style={{ color: '#6b7280', flexShrink: 0 }}>Duração da gravação (declarada):</span>
                      <strong style={{ color: '#111827', textAlign: 'right' }}>
                        {typeof captureInfo?.durationMs === 'number' ? `${(captureInfo.durationMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s` : '—'}
                      </strong>
                    </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                      <span style={{ color: '#6b7280', flexShrink: 0 }}>Recebimento do envio (UTC):</span>
                      <strong style={{ color: '#111827', textAlign: 'right' }}>{formatUtc(selectedRecord.record.finishedAt)}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                      <span style={{ color: '#6b7280', flexShrink: 0 }}>Modo de coleta:</span>
                      <strong style={{ color: '#b45309', textAlign: 'right' }}>Navegador do usuário (não neutro, D98)</strong>
                    </div>
                  </>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280', flexShrink: 0 }}>Usuário responsável:</span>
                  <strong style={{ color: '#111827', textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {selectedRecord.responsibleUser.name || 'Usuário removido'}
                  </strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280', flexShrink: 0 }}>Referência interna:</span>
                  <strong style={{ color: '#111827', textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {selectedRecord.record.internalReference || '—'}
                  </strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280', flexShrink: 0 }}>Nível de integridade:</span>
                  <span style={{ textAlign: 'right', maxWidth: '70%' }}>
                    <IntegrityBadge level={detailsLevel} withExplanation />
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280' }}>Tipo de dado:</span>
                  <strong style={{ color: '#111827' }}>{selectedRecord.record.captureType === 'VIDEO' ? 'Vídeo de navegação' : 'Captura de tela'}</strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280', flexShrink: 0 }}>Dados registrados:</span>
                  <strong style={{ color: '#111827', textAlign: 'right' }}>
                    {plural(selectedRecord.evidenceSummary.imageCount, 'imagem', 'imagens')} · {plural(selectedRecord.evidenceSummary.videoCount, 'vídeo', 'vídeos')}
                  </strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280' }}>Data da coleta (UTC):</span>
                  <strong style={{ color: '#111827' }}>
                    {selectedRecord.record.capturedAt
                      ? new Date(selectedRecord.record.capturedAt).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
                      : 'N/A'}
                  </strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280' }}>Hora da coleta (UTC):</span>
                  <strong style={{ color: '#111827' }}>
                    {selectedRecord.record.capturedAt
                      ? new Date(selectedRecord.record.capturedAt).toLocaleTimeString('pt-BR', { timeZone: 'UTC' }) + ' UTC'
                      : 'N/A'}
                  </strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280' }}>Código HTTP:</span>
                  <strong style={{ fontFamily: 'monospace', color: isClientUpload || (captureInfo?.httpStatus && captureInfo.httpStatus >= 200 && captureInfo.httpStatus <= 299) ? '#111827' : '#991b1b' }}>
                    {isClientUpload
                      ? 'Não se aplica'
                      : captureInfo?.httpStatus
                      ? `${captureInfo.httpStatus}${captureInfo.httpStatusText ? ` ${captureInfo.httpStatusText}` : ''}`
                      : 'Não registrado'}
                  </strong>
                </div>

                {captureInfo?.finalUrl && captureInfo.finalUrl !== selectedRecord.record.targetUrl && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                    <span style={{ color: '#6b7280', flexShrink: 0 }}>URL final:</span>
                    <strong style={{ color: '#111827', textAlign: 'right', overflowWrap: 'anywhere' }}>
                      {captureInfo.finalUrl}
                    </strong>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280' }}>{isClientUpload ? 'IP do envio (cliente):' : 'IP do servidor:'}</span>
                  <strong style={{ fontFamily: 'monospace', color: '#111827' }}>
                    {(isClientUpload ? captureInfo?.uploadedFromIp : selectedRecord.record.serverIp) || '—'}
                  </strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.6rem 0', borderBottom: '1px solid #e5e7eb' }}>
                  <span style={{ color: '#6b7280' }}>Validade Probatória:</span>
                  <strong style={{ color: guaranteed ? '#15803d' : '#991b1b' }}>
                    {guaranteed ? 'Garantida (SHA-256)' : 'Não garantida'}
                  </strong>
                </div>
              </div>

              {selectedRecord.record.sha256Hash && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(selectedRecord.record.sha256Hash || '');
                  alert('Hash SHA-256 copiado para a área de transferência!');
                }}
                style={{
                  marginTop: '2rem',
                  background: 'none',
                  border: 'none',
                  color: '#111827',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  textDecoration: 'underline',
                  cursor: 'pointer'
                }}
              >
                Copiar hash da captura
              </button>
              )}
            </div>
          </div>
        </div>
      ) : view === 'records' ? (
        /* =========================================================================
           TELA 6: LISTAGEM DE REGISTROS (LIVRO DE REGISTROS - REQ 12)
           ========================================================================= */
        <div>
          <div className="toolbar" style={{
            borderBottom: '1px solid #111827',
            paddingBottom: '1rem',
            marginBottom: '2rem'
          }}>
            <div>
              <h1 style={{ fontSize: '2.5rem', fontWeight: 400, color: '#000000', marginBottom: '0.25rem' }}>
                Livro de registros
              </h1>
              <p style={{ color: '#6b7280', fontSize: '0.875rem' }}>
                Consulte todas as evidências registradas sob custódia digital.
              </p>
            </div>

            {canCapture && (
              <button
                onClick={() => navigate(ROUTES.capture)}
                style={{
                  padding: '0.75rem 1.5rem',
                  backgroundColor: '#000000',
                  color: '#ffffff',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase'
                }}
              >
                + Nova Captura
              </button>
            )}
          </div>

          {!recordsError && records.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', marginBottom: '1.25rem', borderBottom: '1px solid #e5e7eb' }}>
              {([
                { key: 'all', label: `Todos (${records.length})` },
                { key: 'mine', label: `Meus registros (${records.filter((r) => r.access !== 'SHARED').length})` },
                { key: 'shared', label: `Compartilhadas comigo (${records.filter((r) => r.access === 'SHARED').length})` },
              ] as const).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRecordsTab(tab.key)}
                  style={{
                    background: 'none',
                    border: 'none',
                    borderBottom: recordsTab === tab.key ? '2px solid #000000' : '2px solid transparent',
                    padding: '0.5rem 0',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: recordsTab === tab.key ? '#000000' : '#6b7280',
                    cursor: 'pointer',
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {recordsError ? (
            <div style={{ textAlign: 'center', padding: '4rem 0', color: '#991b1b' }}>
              <p style={{ fontSize: '1.1rem', marginBottom: '1rem' }}>
                Não foi possível carregar o livro de registros: {recordsError}
              </p>
              <button
                onClick={fetchRecords}
                style={{
                  padding: '0.75rem 1.5rem',
                  backgroundColor: '#ffffff',
                  border: '1px solid #111827',
                  color: '#111827',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  cursor: 'pointer'
                }}
              >
                Tentar novamente
              </button>
            </div>
          ) : records.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '4rem 0', color: '#6b7280' }}>
              <p style={{ fontSize: '1.1rem', marginBottom: '1rem' }}>Nenhum registro encontrado no livro.</p>
              {canCapture ? (
                <button
                  onClick={() => navigate(ROUTES.capture)}
                  style={{
                    padding: '0.75rem 1.5rem',
                    backgroundColor: '#000000',
                    color: '#ffffff',
                    border: 'none',
                    fontWeight: 600
                  }}
                >
                  Registrar primeira prova
                </button>
              ) : (
                <p style={{ fontSize: '0.85rem' }}>
                  Aqui aparecem os registros compartilhados com você nesta organização.
                </p>
              )}
            </div>
          ) : (
            <div className="table-scroll" style={{ border: '1px solid #111827' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f9fafb', borderBottom: '1px solid #111827', textAlign: 'left' }}>
                    <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700, letterSpacing: '0.05em' }}>TÍTULO</th>
                    <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700, letterSpacing: '0.05em' }}>ENDEREÇO DA PÁGINA</th>
                    <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700, letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>INÍCIO (UTC)</th>
                    <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700, letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>FIM (UTC)</th>
                    <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700, letterSpacing: '0.05em' }}>STATUS</th>
                    <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700, letterSpacing: '0.05em', textAlign: 'right' }}>AÇÃO</th>
                  </tr>
                </thead>
                <tbody>
                  {records
                    .filter((rec) =>
                      recordsTab === 'mine'
                        ? rec.access !== 'SHARED'
                        : recordsTab === 'shared'
                          ? rec.access === 'SHARED'
                          : true
                    )
                    .map((rec) => (
                    <tr
                      key={rec.id}
                      onClick={() => handleViewDetails(rec.id)}
                      style={{
                        borderBottom: '1px solid #e5e7eb',
                        cursor: 'pointer',
                        transition: 'background 0.15s'
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f9fafb')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#ffffff')}
                    >
                      <td style={{ padding: '1rem 1.25rem', fontWeight: 600 }}>
                        <div
                          title={rec.title || UNTITLED}
                          style={{ maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: rec.title ? '#111827' : '#9ca3af', fontStyle: rec.title ? 'normal' : 'italic' }}
                        >
                          {rec.title || UNTITLED}
                        </div>
                        <div
                          title={rec.internalReference}
                          style={{ fontWeight: 400, fontSize: '0.75rem', color: '#6b7280', marginTop: '0.2rem', maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        >
                          Nº {rec.id.substring(0, 8)}{rec.internalReference ? ` · ${rec.internalReference}` : ''}
                        </div>
                        <div style={{ marginTop: '0.35rem', display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <IntegrityBadge level={integrityLevelOf(rec)} />
                          {rec.access === 'SHARED' && <SharedBadge />}
                        </div>
                      </td>
                      <td style={{ padding: '1rem 1.25rem', color: '#111827', maxWidth: '380px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {rec.targetUrl}
                      </td>
                      <td style={{ padding: '1rem 1.25rem', color: '#4b5563', whiteSpace: 'nowrap' }}>
                        {formatUtc(collectionPeriod(rec).start)}
                      </td>
                      <td style={{ padding: '1rem 1.25rem', color: '#4b5563', whiteSpace: 'nowrap' }}>
                        {formatUtc(collectionPeriod(rec).end)}
                      </td>
                      <td style={{ padding: '1rem 1.25rem', whiteSpace: 'nowrap' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: rec.status === 'COMPLETED' ? '#15803d' : rec.status === 'FAILED' ? '#991b1b' : '#b45309'
                        }}>
                          {rec.status === 'COMPLETED'
                            ? '● Concluído'
                            : rec.status === 'FAILED'
                              ? '● Falhou'
                              : isAwaitingUserCapture(rec)
                                ? rec.captureType === 'VIDEO'
                                  ? '● Aguardando gravação'
                                  : '● Aguardando captura'
                                : '● Em andamento'}
                        </span>
                      </td>
                      <td style={{ padding: '1rem 1.25rem', textAlign: 'right', fontWeight: 600, color: '#000000', whiteSpace: 'nowrap' }}>
                        Ver detalhes →
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : !canCapture ? (
        /* F4: o perfil de consulta não captura (D75). O backend também recusaria com 403. */
        <div style={{ textAlign: 'center', padding: '4rem 0', color: '#4b5563' }}>
          <p style={{ fontSize: '1.1rem', marginBottom: '0.5rem', color: '#111827' }}>
            Seu papel nesta organização não permite capturar registros.
          </p>
          <p style={{ fontSize: '0.9rem', marginBottom: '1.5rem' }}>
            {activeOrganization?.role
              ? `Em "${activeOrganization.personal ? 'Pessoal' : activeOrganization.name}" você tem o papel ${ROLE_LABELS[activeOrganization.role]}: pode consultar e baixar os registros. `
              : ''}
            Para capturar, peça ao administrador outro papel ou troque de organização.
          </p>
          <button
            onClick={() => navigate(ROUTES.records)}
            style={{
              padding: '0.75rem 1.5rem',
              backgroundColor: '#000000',
              color: '#ffffff',
              border: 'none',
              fontWeight: 700,
              fontSize: '0.8rem',
              letterSpacing: '0.08em',
              textTransform: 'uppercase'
            }}
          >
            Ver livro de registros →
          </button>
        </div>
      ) : (
        /* =========================================================================
           TELA 5: NOVA CAPTURA E CADEIA DE CUSTÓDIA (REQ 08 e 11)
           ========================================================================= */
        <div className="split split--capture">
          {/* Coluna da Esquerda: Formulário de Coleta */}
          <div>
            <span style={{
              display: 'block',
              fontSize: '0.75rem',
              fontWeight: 700,
              letterSpacing: '0.12em',
              color: '#111827',
              marginBottom: '1rem',
              textTransform: 'uppercase'
            }}>
              NOVA CAPTURA
            </span>

            <h1 style={{
              fontSize: '3.25rem',
              lineHeight: 1.15,
              fontWeight: 400,
              color: '#000000',
              marginBottom: '2.5rem'
            }}>
              O que você quer <span style={{ color: '#991b1b', fontStyle: 'italic', fontWeight: 600 }}>registrar?</span>
            </h1>

            {balance === 0 && !error && (
              <div style={{
                backgroundColor: '#fef3c7',
                color: '#92400e',
                padding: '0.75rem 1rem',
                borderLeft: '3px solid #b45309',
                marginBottom: '1.5rem',
                fontSize: '0.85rem',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.5rem 1rem',
              }}>
                <span>Saldo atual: 0 créditos. Cada captura de tela ou vídeo enviado custa 1 crédito.</span>
                <button
                  type="button"
                  onClick={() => navigate(ROUTES.wallet)}
                  style={{ background: 'none', border: 'none', padding: 0, color: '#92400e', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', fontSize: '0.8rem' }}
                >
                  Ir para a carteira →
                </button>
              </div>
            )}

            {error && (
              <div style={{
                backgroundColor: '#fee2e2',
                color: '#991b1b',
                padding: '0.75rem 1rem',
                borderLeft: '3px solid #991b1b',
                marginBottom: '1.5rem',
                fontSize: '0.85rem'
              }}>
                <div>{error}</div>
                {insufficientCredits && (
                  <button
                    type="button"
                    onClick={() => navigate(ROUTES.wallet)}
                    style={{
                      marginTop: '0.5rem',
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: '#991b1b',
                      fontWeight: 700,
                      textDecoration: 'underline',
                      cursor: 'pointer',
                      fontSize: '0.8rem',
                    }}
                  >
                    Abrir carteira de créditos →
                  </button>
                )}
              </div>
            )}

            {videoNotice && !videoRecord && (
              <div role="status" style={{
                backgroundColor: '#f3f4f6',
                color: '#111827',
                padding: '0.75rem 1rem',
                borderLeft: '3px solid #111827',
                marginBottom: '1.5rem',
                fontSize: '0.85rem'
              }}>
                {videoNotice}
              </div>
            )}

            {videoRecord ? (
              <div>
                <p style={{ fontSize: '0.85rem', color: '#4b5563', marginBottom: '1rem', overflowWrap: 'anywhere' }}>
                  Registro <strong style={{ color: '#111827' }}>{videoRecord.title}</strong> criado (
                  {INTEGRITY_TEXTS[videoRecord.integrityLevel].title.toLowerCase()}).{' '}
                  {videoRecord.captureType === 'SCREENSHOT'
                    ? 'Agora capture a tela e envie a imagem para concluir.'
                    : videoRecord.integrityLevel === 'HIGH'
                      ? 'Navegue no navegador remoto até o que quer registrar e grave.'
                      : 'Agora grave a tela e envie o vídeo para concluir.'}
                </p>
                {renderUserCapturePanel(videoRecord, handleVideoCompleted, handleVideoCancelled)}
              </div>
            ) : (
            <form onSubmit={handleStartCapture} style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
              {/* URL */}
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', marginBottom: '0.5rem', color: '#111827', textTransform: 'uppercase' }}>
                  ENDEREÇO DA PÁGINA
                </label>
                <input
                  type="url"
                  required
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="https://exemplo.com.br/conteudo-a-preservar"
                  style={{
                    width: '100%',
                    padding: '0.6rem 0',
                    border: 'none',
                    borderBottom: '1px solid #111827',
                    backgroundColor: 'transparent',
                    color: '#000000',
                    fontSize: '1.05rem',
                    outline: 'none'
                  }}
                />
              </div>

              {/* Título do registro (Apêndice A, REQ 08) — não entra no hash */}
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', marginBottom: '0.5rem', color: '#111827', textTransform: 'uppercase' }}>
                  TÍTULO DO REGISTRO
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  maxLength={200}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Publicação ofensiva no perfil da empresa"
                  style={{
                    width: '100%',
                    padding: '0.6rem 0',
                    border: 'none',
                    borderBottom: '1px solid #111827',
                    backgroundColor: 'transparent',
                    color: '#000000',
                    fontSize: '1.05rem',
                    outline: 'none'
                  }}
                />
              </div>

              {/* Formato */}
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', marginBottom: '0.75rem', color: '#111827', textTransform: 'uppercase' }}>
                  FORMATO
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => chooseCaptureType('SCREENSHOT')}
                    onKeyDown={(e) => e.key === 'Enter' && chooseCaptureType('SCREENSHOT')}
                    style={{
                      border: '1px solid #111827',
                      backgroundColor: captureType === 'SCREENSHOT' ? '#111827' : '#ffffff',
                      color: captureType === 'SCREENSHOT' ? '#ffffff' : '#111827',
                      padding: '1rem',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>Captura de tela</span>
                      <span>{captureType === 'SCREENSHOT' ? '●' : '○'}</span>
                    </div>
                    <p style={{ fontSize: '0.75rem', color: captureType === 'SCREENSHOT' ? '#9ca3af' : '#6b7280' }}>
                      Imagem da página (inteira, na alta integridade).
                    </p>
                  </div>

                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => chooseCaptureType('VIDEO')}
                    onKeyDown={(e) => e.key === 'Enter' && chooseCaptureType('VIDEO')}
                    style={{
                      border: '1px solid #111827',
                      backgroundColor: captureType === 'VIDEO' ? '#111827' : '#ffffff',
                      color: captureType === 'VIDEO' ? '#ffffff' : '#111827',
                      padding: '1rem',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>Vídeo de navegação</span>
                      <span>{captureType === 'VIDEO' ? '●' : '○'}</span>
                    </div>
                    <p style={{ fontSize: '0.75rem', color: captureType === 'VIDEO' ? '#9ca3af' : '#6b7280' }}>
                      Gravação da navegação, até 2 min, em WebM.
                    </p>
                  </div>
                </div>
              </div>

              {/* D116: nível de integridade */}
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', marginBottom: '0.75rem', color: '#111827', textTransform: 'uppercase' }}>
                  NÍVEL DE INTEGRIDADE
                </label>
                <div role="radiogroup" aria-label="Nível de integridade" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  {(['HIGH', 'LOW'] as IntegrityLevel[]).map((level) => {
                    const option = decideCaptureOption(captureType, level, serverModes, browserCaps);
                    const selected = integrityLevel === level;
                    const choose = () => option.available && setIntegrityLevel(level);
                    return (
                      <div
                        key={level}
                        role="radio"
                        aria-checked={selected}
                        aria-disabled={!option.available}
                        tabIndex={option.available ? 0 : -1}
                        onClick={choose}
                        onKeyDown={(e) => e.key === 'Enter' && choose()}
                        style={{
                          border: `1px solid ${option.available ? '#111827' : '#d1d5db'}`,
                          backgroundColor: selected && option.available ? '#111827' : '#ffffff',
                          color: !option.available ? '#9ca3af' : selected ? '#ffffff' : '#111827',
                          padding: '1rem',
                          cursor: option.available ? 'pointer' : 'not-allowed',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                          <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{INTEGRITY_TEXTS[level].title}</span>
                          <span>{selected && option.available ? '●' : '○'}</span>
                        </div>
                        <p style={{ fontSize: '0.75rem', color: selected && option.available ? '#d1d5db' : '#6b7280', margin: 0 }}>
                          {INTEGRITY_TEXTS[level].description}
                        </p>
                        {!option.available && option.reason && (
                          <p style={{ fontSize: '0.75rem', color: '#92400e', marginTop: '0.5rem', marginBottom: 0 }}>Indisponível: {option.reason}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Referência Interna */}
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', marginBottom: '0.4rem', color: '#111827', textTransform: 'uppercase' }}>
                  REFERÊNCIA INTERNA (OPCIONAL)
                </label>
                <input
                  type="text"
                  value={reference}
                  maxLength={120}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Ex.: Processo nº 0001234-56.2026, cliente ou pasta"
                  style={{
                    width: '100%',
                    padding: '0.5rem 0',
                    border: 'none',
                    borderBottom: '1px solid #d1d5db',
                    backgroundColor: 'transparent',
                    color: '#000000',
                    fontSize: '0.9rem',
                    outline: 'none'
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={loading || !captureOption.available}
                title={captureOption.available ? undefined : captureOption.reason}
                style={{
                  marginTop: '1rem',
                  padding: '1.1rem',
                  backgroundColor: '#000000',
                  color: '#ffffff',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  opacity: loading || !captureOption.available ? 0.6 : 1
                }}
              >
                {startButtonLabel(captureType, integrityLevel, loading)}
              </button>
            </form>
            )}
          </div>

          {/* Coluna da Direita: Cadeia de Custódia (Figma Tela 5) */}
          <div className="aside" style={{ paddingTop: '0.5rem' }}>
            <span style={{
              display: 'block',
              fontSize: '0.75rem',
              fontWeight: 700,
              letterSpacing: '0.12em',
              color: '#6b7280',
              marginBottom: '0.5rem',
              textTransform: 'uppercase'
            }}>
              {loading ? 'EM ANDAMENTO' : 'SISTEMA DE AUDITORIA'}
            </span>

            <h2 style={{ fontSize: '2rem', fontWeight: 400, color: '#000000', marginBottom: '1.5rem' }}>
              Cadeia de custódia
            </h2>

            {custody ? (
            /* D98, D116-D118: a coleta depende do usuário (navegador dele ou o navegador remoto) */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', borderTop: '1px solid #e5e7eb', paddingTop: '1.5rem' }}>
              {custody.steps.map((label, index) => {
                const done = index === 0 && !!videoRecord;
                return (
                  <div key={label} style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                    <span style={{ color: done ? '#15803d' : '#9ca3af' }}>■</span>
                    <span style={{ fontSize: '0.85rem', color: '#111827', fontWeight: done ? 600 : 400 }}>{label}</span>
                  </div>
                );
              })}
              <p style={{
                fontSize: '0.75rem',
                color: custodyLevel === 'LOW' ? '#92400e' : '#166534',
                backgroundColor: custodyLevel === 'LOW' ? '#fef3c7' : '#f0fdf4',
                padding: '0.6rem 0.75rem',
                borderLeft: `3px solid ${custodyLevel === 'LOW' ? '#b45309' : '#166534'}`
              }}>
                {custody.note}
              </p>
            </div>
            ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', borderTop: '1px solid #e5e7eb', paddingTop: '1.5rem' }}>
              <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                <span style={{ color: activeStep >= 1 ? '#15803d' : '#9ca3af' }}>■</span>
                <span style={{ fontSize: '0.85rem', color: '#111827', fontWeight: activeStep >= 1 ? 600 : 400 }}>
                  Pedido recebido pelo serviço de registros
                </span>
              </div>

              <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                <span style={{ color: activeStep >= 2 ? '#15803d' : '#9ca3af' }}>■</span>
                <span style={{ fontSize: '0.85rem', color: '#111827', fontWeight: activeStep >= 2 ? 600 : 400 }}>
                  Página acessada em navegador headless isolado
                </span>
              </div>

              <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                <span style={{ color: activeStep >= 3 ? '#991b1b' : '#9ca3af' }}>
                  {activeStep === 3 ? '□' : '■'}
                </span>
                <span style={{
                  fontSize: '0.85rem',
                  color: activeStep === 3 ? '#991b1b' : '#111827',
                  fontWeight: activeStep === 3 ? 700 : 400
                }}>
                  {activeStep === 3 ? 'Capturando tela da página... (agora)' : 'Captura de tela realizada'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                <span style={{ color: activeStep >= 4 ? '#15803d' : '#9ca3af' }}>■</span>
                <span style={{ fontSize: '0.85rem', color: '#111827', fontWeight: activeStep >= 4 ? 600 : 400 }}>
                  Cálculo do Hash SHA-256 e integridade probatória
                </span>
              </div>
            </div>
            )}

            <div style={{ marginTop: '3.5rem', borderTop: '1px solid #e5e7eb', paddingTop: '1.5rem' }}>
              <span
                onClick={() => navigate(ROUTES.records)}
                style={{
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  color: '#000000',
                  textDecoration: 'underline',
                  cursor: 'pointer'
                }}
              >
                Ver livro de registros ({records.length}) →
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
