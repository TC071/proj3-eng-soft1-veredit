import express, { Express, NextFunction, Request, Response } from 'express';
import { tmpdir } from 'node:os';
import cors from 'cors';
import { pool } from './config/database';
import { env } from './config/env';

// Identity Module Dependencies
import { BcryptPasswordHasher } from './modules/identity/infra/BcryptPasswordHasher';
import { JwtTokenService } from './modules/identity/infra/JwtTokenService';
import { PostgresUserRepository } from './modules/identity/infra/PostgresUserRepository';
import { PostgresOrganizationRepository } from './modules/identity/infra/PostgresOrganizationRepository';
import { OrganizationsController } from './modules/identity/infra/OrganizationsController';
import { createOrganizationsRoutes } from './modules/identity/infra/organizationsRoutes';
import { CreateOrganizationUseCase } from './modules/identity/usecases/CreateOrganizationUseCase';
import { ListMyOrganizationsUseCase } from './modules/identity/usecases/ListMyOrganizationsUseCase';
import { ListMembersUseCase } from './modules/identity/usecases/ListMembersUseCase';
import { AddMemberUseCase } from './modules/identity/usecases/AddMemberUseCase';
import { ChangeMemberRoleUseCase } from './modules/identity/usecases/ChangeMemberRoleUseCase';
import { RemoveMemberUseCase } from './modules/identity/usecases/RemoveMemberUseCase';
import { SessionIssuer } from './modules/identity/usecases/SessionIssuer';
import { GetSessionUseCase } from './modules/identity/usecases/GetSessionUseCase';
import { RenameOrganizationUseCase } from './modules/identity/usecases/RenameOrganizationUseCase';
import { SwitchOrganizationUseCase } from './modules/identity/usecases/SwitchOrganizationUseCase';
import { RegisterUserUseCase } from './modules/identity/usecases/RegisterUserUseCase';
import { LoginUseCase } from './modules/identity/usecases/LoginUseCase';
import { RequestPasswordResetUseCase } from './modules/identity/usecases/RequestPasswordResetUseCase';
import { ResetPasswordUseCase } from './modules/identity/usecases/ResetPasswordUseCase';
import { CryptoResetTokenService } from './modules/identity/infra/CryptoResetTokenService';
import { PostgresPasswordResetTokenRepository } from './modules/identity/infra/PostgresPasswordResetTokenRepository';
import { PostgresEmailOutbox } from './modules/identity/infra/email/PostgresEmailOutbox';
import { PostgresTokenRevocationList } from './modules/identity/infra/PostgresTokenRevocationList';
import { LogoutUseCase } from './modules/identity/usecases/LogoutUseCase';
import { createAuthMiddleware } from './shared/infra/authMiddleware';
import { IdentityController } from './modules/identity/infra/IdentityController';
import { createIdentityRoutes } from './modules/identity/infra/identityRoutes';

// Records Module Dependencies
import { Sha256IntegrityHasher } from './modules/records/infra/Sha256IntegrityHasher';
import { LocalStorageProvider } from './modules/records/infra/LocalStorageProvider';
import { ScreenshotCaptureStrategy } from './modules/records/infra/ScreenshotCaptureStrategy';
import { VideoCaptureStrategy } from './modules/records/infra/VideoCaptureStrategy';
import { PostgresRecordRepository } from './modules/records/infra/PostgresRecordRepository';
import { PublicNetworkUrlPolicy } from './modules/records/infra/PublicNetworkUrlPolicy';
import { ITargetUrlPolicy } from './modules/records/domain/ITargetUrlPolicy';
import { CaptureStrategyRegistry } from './modules/records/domain/ICaptureStrategyRegistry';
import { CreateRecordUseCase } from './modules/records/usecases/CreateRecordUseCase';
import { ListCaptureModesUseCase } from './modules/records/usecases/ListCaptureModesUseCase';
import { CaptureModeCatalog } from './modules/records/domain/CaptureModeCatalog';
import { CaptureEvidenceUseCase } from './modules/records/usecases/CaptureEvidenceUseCase';
import { IngestUploadedVideoUseCase } from './modules/records/usecases/IngestUploadedVideoUseCase';
import { IngestUploadedScreenshotUseCase } from './modules/records/usecases/IngestUploadedScreenshotUseCase';
import { EvidenceCaptureCycle } from './modules/records/domain/EvidenceCaptureCycle';
import { GetRecordDetailsUseCase } from './modules/records/usecases/GetRecordDetailsUseCase';
import { ListRecordsUseCase } from './modules/records/usecases/ListRecordsUseCase';
import { GetEvidenceFileUseCase } from './modules/records/usecases/GetEvidenceFileUseCase';
import { GetManifestFileUseCase } from './modules/records/usecases/GetManifestFileUseCase';
import { UpdateRecordAnnotationsUseCase } from './modules/records/usecases/UpdateRecordAnnotationsUseCase';
import { ShareRecordUseCase } from './modules/records/usecases/ShareRecordUseCase';
import { ListRecordSharesUseCase } from './modules/records/usecases/ListRecordSharesUseCase';
import { RevokeRecordShareUseCase } from './modules/records/usecases/RevokeRecordShareUseCase';
import { PostgresEvidenceShareRepository } from './modules/records/infra/PostgresEvidenceShareRepository';
import { IdentityOrganizationDirectory } from './modules/records/infra/IdentityOrganizationDirectory';
import { IdentityUserDirectory } from './modules/records/infra/IdentityUserDirectory';
import { IdentityRecordingNotifier } from './modules/records/infra/IdentityRecordingNotifier';
import { IdentityScreenCaptureNotifier } from './modules/records/infra/IdentityScreenCaptureNotifier';
import { RecordsController } from './modules/records/infra/RecordsController';
import { createRecordsRoutes } from './modules/records/infra/recordsRoutes';

// Reports Module Dependencies (REQ 14 e REQ 15)
import { SimplePdfReportGenerator } from './modules/reports/infra/SimplePdfReportGenerator';
import { NodeZipPackager } from './modules/reports/infra/NodeZipPackager';
import { GenerateRecordReportUseCase } from './modules/reports/usecases/GenerateRecordReportUseCase';
import { GenerateRecordZipUseCase } from './modules/reports/usecases/GenerateRecordZipUseCase';

// Credits Module Dependencies
import { CAPTURE_COST } from './modules/credits/domain/LedgerEntry';
import { PostgresWalletRepository } from './modules/credits/infra/PostgresWalletRepository';
import { CreditsWalletAdapter } from './modules/records/infra/CreditsWalletAdapter';
import { IdentityMemberDirectory } from './modules/credits/infra/IdentityMemberDirectory';
import { IdentityPaymentConfirmationNotifier } from './modules/credits/infra/IdentityPaymentConfirmationNotifier';
import { IdentityCreditGrantNotifier } from './modules/credits/infra/IdentityCreditGrantNotifier';
import { PostgresCreditPackageCatalog } from './modules/credits/infra/PostgresCreditPackageCatalog';
import { PostgresPurchaseRepository } from './modules/credits/infra/PostgresPurchaseRepository';
import { BrCodePixPayloadBuilder } from './modules/credits/infra/BrCodePixPayloadBuilder';
import { StaticPixGateway } from './modules/credits/infra/StaticPixGateway';
import { PurchasesController } from './modules/credits/infra/PurchasesController';
import { ListCreditPackagesUseCase } from './modules/credits/usecases/ListCreditPackagesUseCase';
import { CreatePurchaseUseCase } from './modules/credits/usecases/CreatePurchaseUseCase';
import { GetPurchaseUseCase } from './modules/credits/usecases/GetPurchaseUseCase';
import { ConfirmPurchaseUseCase } from './modules/credits/usecases/ConfirmPurchaseUseCase';
import { CancelPurchaseUseCase } from './modules/credits/usecases/CancelPurchaseUseCase';
import { ListPurchasesUseCase } from './modules/credits/usecases/ListPurchasesUseCase';
import { GetBalanceUseCase } from './modules/credits/usecases/GetBalanceUseCase';
import { ListStatementUseCase } from './modules/credits/usecases/ListStatementUseCase';
import { GrantCreditsUseCase } from './modules/credits/usecases/GrantCreditsUseCase';
import { CreditsController } from './modules/credits/infra/CreditsController';
import { createCreditsRoutes } from './modules/credits/infra/creditsRoutes';

// D117: navegador remoto (gravação em alta integridade), com REMOTE_BROWSER_ENABLED
import { IAuthTokenVerifier } from './modules/identity/domain/IAuthTokenVerifier';
import { ITokenRevocationList } from './modules/identity/domain/ITokenRevocationList';
import { InMemoryRemoteSessionRegistry, DEFAULT_REMOTE_SESSION_LIMITS } from './modules/records/infra/remote/InMemoryRemoteSessionRegistry';
import { PuppeteerRemoteBrowserLauncher } from './modules/records/infra/remote/PuppeteerRemoteBrowserLauncher';
import { RemoteSessionWsGateway } from './modules/records/infra/remote/RemoteSessionWsGateway';
import { RemoteSessionController } from './modules/records/infra/remote/RemoteSessionController';
import { createRemoteSessionRoutes } from './modules/records/infra/remote/remoteSessionRoutes';
import { OpenRemoteSessionUseCase } from './modules/records/usecases/remote/OpenRemoteSessionUseCase';
import { CloseRemoteSessionUseCase } from './modules/records/usecases/remote/CloseRemoteSessionUseCase';
import { StartRemoteRecordingUseCase } from './modules/records/usecases/remote/StartRemoteRecordingUseCase';
import { CompleteRemoteRecordingUseCase } from './modules/records/usecases/remote/CompleteRemoteRecordingUseCase';
import { RemoteSessionTerminator } from './modules/records/usecases/remote/RemoteSessionTerminator';
import { IIntegrityHasher } from './modules/records/domain/IIntegrityHasher';
import { IStorageProvider } from './modules/records/domain/IStorageProvider';
import { IRecordRepository } from './modules/records/domain/IRecordRepository';
import { ExpireRemoteSessionsUseCase } from './modules/records/usecases/remote/ExpireRemoteSessionsUseCase';
import { AttachRemoteScreenUseCase } from './modules/records/usecases/remote/AttachRemoteScreenUseCase';
import { RelayRemoteInputUseCase } from './modules/records/usecases/remote/RelayRemoteInputUseCase';

/**
 * Fallback oculto (D98): a gravação feita no servidor (Puppeteer + ffmpeg) segue no código, fora do
 * registry público. Para reativar, registre `VIDEO: buildFallbackVideoStrategy(policy)` no registry.
 */
export function buildFallbackVideoStrategy(targetUrlPolicy: ITargetUrlPolicy): VideoCaptureStrategy {
  return new VideoCaptureStrategy(targetUrlPolicy);
}

/** D117: peças do navegador remoto que o server.ts liga ao servidor HTTP (WebSocket) e ao timer. */
export interface RemoteBrowserRuntime {
  gateway: RemoteSessionWsGateway;
  expireSessions: ExpireRemoteSessionsUseCase;
  closeAll: () => Promise<void>;
}

export interface Application {
  app: Express;
  /** Ausente com REMOTE_BROWSER_ENABLED desligado. */
  remoteBrowser?: RemoteBrowserRuntime;
}

/** D117: monta o navegador remoto por injeção (casos de uso só veem interfaces do domínio). */
function buildRemoteBrowser(deps: {
  targetUrlPolicy: ITargetUrlPolicy;
  tokenVerifier: IAuthTokenVerifier;
  revocationList: ITokenRevocationList;
  captureCycle: EvidenceCaptureCycle;
  recordRepository: IRecordRepository;
  integrityHasher: IIntegrityHasher;
  storageProvider: IStorageProvider;
}): { runtime: RemoteBrowserRuntime; controller: RemoteSessionController } {
  const maxRecordingMs = env.remoteBrowser.maxRecordingSeconds * 1000;
  const registry = new InMemoryRemoteSessionRegistry({
    ...DEFAULT_REMOTE_SESSION_LIMITS,
    maxSessions: env.remoteBrowser.maxSessions,
  });
  const launcher = new PuppeteerRemoteBrowserLauncher(deps.targetUrlPolicy, {
    workDir: env.remoteBrowser.workDir ?? tmpdir(),
    maxRecordingMs,
  });
  const terminator = new RemoteSessionTerminator(deps.captureCycle);
  const completeRecording = new CompleteRemoteRecordingUseCase(
    registry,
    deps.captureCycle,
    deps.recordRepository,
    deps.integrityHasher,
    deps.storageProvider,
    terminator
  );
  const closeSession = new CloseRemoteSessionUseCase(registry, terminator);
  const controller = new RemoteSessionController(
    new OpenRemoteSessionUseCase(registry, launcher, deps.targetUrlPolicy, deps.captureCycle, terminator),
    closeSession,
    new StartRemoteRecordingUseCase(registry, deps.captureCycle),
    completeRecording,
    maxRecordingMs
  );
  const gateway = new RemoteSessionWsGateway(
    deps.tokenVerifier,
    deps.revocationList,
    new AttachRemoteScreenUseCase(registry),
    new RelayRemoteInputUseCase(registry, deps.targetUrlPolicy),
    closeSession,
    env.remoteBrowser.sessionCheckSeconds * 1000
  );
  // Encerramento do servidor: descarta gravações (com estorno), fecha os navegadores e apaga os perfis
  const closeAll = async () => {
    await Promise.all(registry.takeAll().map((entry) => terminator.terminate(entry, 'servidor encerrando')));
  };
  return {
    runtime: {
      gateway,
      expireSessions: new ExpireRemoteSessionsUseCase(registry, terminator, completeRecording, maxRecordingMs),
      closeAll,
    },
    controller,
  };
}

/** Aplicação HTTP usada pelos testes (sem o canal WebSocket nem os timers do server.ts). */
export function createApp(): Express {
  return buildApplication().app;
}

export function buildApplication(): Application {
  const app = express();
  // Proxies reversos na frente do backend (TRUST_PROXY); sem proxy, req.ip é o da conexão
  app.set('trust proxy', env.trustProxy);

  app.use(cors());
  app.use(express.json());

  // Health check endpoint
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'Veridit Backend', timestamp: new Date().toISOString() });
  });

  // ==========================================
  // Injeção de Dependências — Identity Module
  // ==========================================
  const passwordHasher = new BcryptPasswordHasher();
  const tokenService = new JwtTokenService();
  const userRepository = new PostgresUserRepository(pool);

  const registerUserUseCase = new RegisterUserUseCase(userRepository, passwordHasher);
  const organizationRepository = new PostgresOrganizationRepository(pool);
  // E-03: login e troca de organização emitem o token com a organização ativa
  const sessionIssuer = new SessionIssuer(organizationRepository, tokenService);
  const loginUseCase = new LoginUseCase(userRepository, passwordHasher, organizationRepository, sessionIssuer);

  // C17 + E-10: validador de JWT com a lista de bloqueio, compartilhado pelos módulos
  const revocationList = new PostgresTokenRevocationList(pool);
  const auth = createAuthMiddleware(tokenService, revocationList);

  // REQ 02 (C04): recuperação de senha, com os e-mails pela caixa de saída do C05
  const emailQueue = new PostgresEmailOutbox(pool);
  const resetTokenRepository = new PostgresPasswordResetTokenRepository(pool);
  const resetTokenService = new CryptoResetTokenService();
  const requestPasswordResetUseCase = new RequestPasswordResetUseCase(
    userRepository,
    resetTokenRepository,
    resetTokenService,
    emailQueue,
    {
      resetPageUrl: `${env.frontendUrl}/redefinir-senha`,
      tokenTtlMinutes: env.passwordResetTtlMinutes,
      maxRequestsPerHour: 3,
    }
  );
  const resetPasswordUseCase = new ResetPasswordUseCase(
    userRepository,
    resetTokenRepository,
    resetTokenService,
    passwordHasher,
    emailQueue
  );

  const identityController = new IdentityController(
    registerUserUseCase,
    loginUseCase,
    requestPasswordResetUseCase,
    resetPasswordUseCase,
    new LogoutUseCase(revocationList),
    new GetSessionUseCase(userRepository, organizationRepository),
    new SwitchOrganizationUseCase(userRepository, organizationRepository, revocationList, sessionIssuer)
  );

  // E-08 (D81): ao remover/sair de uma organização, revoga os compartilhamentos individuais recebidos lá
  const evidenceShareRepository = new PostgresEvidenceShareRepository(pool);

  // E-02 (N1): organizações e membros. Montado antes de /api/identity para não passar pelas rotas de lá
  const organizationsController = new OrganizationsController(
    new CreateOrganizationUseCase(organizationRepository),
    new ListMyOrganizationsUseCase(organizationRepository),
    new ListMembersUseCase(organizationRepository),
    new AddMemberUseCase(organizationRepository, userRepository),
    new ChangeMemberRoleUseCase(organizationRepository),
    new RemoveMemberUseCase(organizationRepository, async (organizationId, userId) => {
      await evidenceShareRepository.revokeAllForUserInOrganization(organizationId, userId);
    }),
    // D107: o mesmo repositório faz a leitura e a renomeação (duas interfaces, princípio I)
    new RenameOrganizationUseCase(organizationRepository, organizationRepository)
  );
  app.use('/api/identity/organizations', createOrganizationsRoutes(organizationsController, auth));

  app.use('/api/identity', createIdentityRoutes(identityController, auth));

  // ==========================================
  // Injeção de Dependências — Credits & Records (E-06, E-07)
  // ==========================================
  const walletRepository = new PostgresWalletRepository(pool);
  const creditWallet = new CreditsWalletAdapter(walletRepository);

  // ==========================================
  // Injeção de Dependências — Records Module
  // ==========================================
  const integrityHasher = new Sha256IntegrityHasher();
  const storageProvider = new LocalStorageProvider(env.evidenceStoragePath);
  const targetUrlPolicy = new PublicNetworkUrlPolicy();
  const captureStrategy = new ScreenshotCaptureStrategy(targetUrlPolicy);
  // D98: o registry público só captura o que o servidor sabe fazer sozinho (SCREENSHOT).
  // VIDEO chega gravado pelo navegador do usuário (IngestUploadedVideoUseCase, POST /records/:id/upload).
  const captureStrategies = new CaptureStrategyRegistry({
    SCREENSHOT: captureStrategy,
  });
  const recordRepository = new PostgresRecordRepository(pool);

  // ADR 4: registros consulta identidade só por este adaptador
  const userDirectory = new IdentityUserDirectory(userRepository);
  // D116: combinações de tipo e nível de integridade que este servidor oferece
  const captureModes = new CaptureModeCatalog(
    env.remoteBrowser.enabled
      ? {}
      : {
          'VIDEO:HIGH':
            'A gravação em alta integridade (navegador remoto do Veridit) está desligada neste servidor. Use a baixa integridade, gravada pelo seu navegador.',
        }
  );
  const createRecordUseCase = new CreateRecordUseCase(recordRepository, targetUrlPolicy, captureModes);
  const recordingNotifier = new IdentityRecordingNotifier(userRepository, emailQueue, env.frontendUrl);
  // REQ 11 (D121): e-mail de captura de tela concluída, nos dois níveis de integridade
  const screenCaptureNotifier = new IdentityScreenCaptureNotifier(userRepository, emailQueue, env.frontendUrl);
  const captureEvidenceUseCase = new CaptureEvidenceUseCase(
    recordRepository,
    captureStrategies,
    integrityHasher,
    storageProvider,
    targetUrlPolicy,
    creditWallet,
    CAPTURE_COST,
    recordingNotifier,
    screenCaptureNotifier
  );
  const ingestUploadedVideoUseCase = new IngestUploadedVideoUseCase(
    recordRepository,
    integrityHasher,
    storageProvider,
    creditWallet,
    CAPTURE_COST,
    recordingNotifier
  );
  // D119: ciclo de trava e cobrança comum aos modos de coleta novos
  const captureCycle = new EvidenceCaptureCycle(
    recordRepository,
    creditWallet,
    CAPTURE_COST,
    recordingNotifier,
    screenCaptureNotifier
  );
  // D118: captura de tela em baixa integridade (POST /records/:id/upload-screenshot)
  const ingestUploadedScreenshotUseCase = new IngestUploadedScreenshotUseCase(
    captureCycle,
    recordRepository,
    integrityHasher,
    storageProvider
  );
  const getRecordDetailsUseCase = new GetRecordDetailsUseCase(
    recordRepository,
    storageProvider,
    integrityHasher,
    userDirectory
  );

  const pdfReportGenerator = new SimplePdfReportGenerator();
  const generateRecordReportUseCase = new GenerateRecordReportUseCase(
    recordRepository,
    storageProvider,
    integrityHasher,
    userDirectory,
    pdfReportGenerator
  );
  const generateRecordZipUseCase = new GenerateRecordZipUseCase(
    recordRepository,
    storageProvider,
    generateRecordReportUseCase,
    new NodeZipPackager()
  );

  const organizationDirectory = new IdentityOrganizationDirectory(organizationRepository, userRepository);
  const recordsController = new RecordsController(
    createRecordUseCase,
    captureEvidenceUseCase,
    getRecordDetailsUseCase,
    new ListRecordsUseCase(recordRepository),
    new GetEvidenceFileUseCase(recordRepository, storageProvider),
    new GetManifestFileUseCase(recordRepository, storageProvider),
    new UpdateRecordAnnotationsUseCase(recordRepository),
    new ShareRecordUseCase(recordRepository, evidenceShareRepository, organizationDirectory),
    new ListRecordSharesUseCase(recordRepository, evidenceShareRepository, organizationDirectory),
    new RevokeRecordShareUseCase(recordRepository, evidenceShareRepository),
    generateRecordReportUseCase,
    generateRecordZipUseCase,
    ingestUploadedVideoUseCase,
    new ListCaptureModesUseCase(captureModes),
    ingestUploadedScreenshotUseCase
  );

  app.use('/api/records', createRecordsRoutes(recordsController, auth));

  // ==========================================
  // Injeção de Dependências — Credits Module (E-06, R4: REQ 05, 06 e 07)
  // ==========================================
  const walletUrl = `${env.frontendUrl}/carteira`;
  const creditsController = new CreditsController(
    new GetBalanceUseCase(walletRepository),
    // ADR 4: créditos consulta os nomes de usuário só por este adaptador
    new ListStatementUseCase(walletRepository, new IdentityMemberDirectory(userRepository)),
    // EM-02: a concessão manda "Créditos concedidos"; o "Pagamento confirmado" é só da compra
    new GrantCreditsUseCase(
      walletRepository,
      new IdentityCreditGrantNotifier(userRepository, organizationRepository, emailQueue, walletUrl)
    ),
    { manualGrantEnabled: env.credits.manualGrantEnabled }
  );

  // R4 (P4): compra simulada com PIX estático gerado aqui mesmo, sem API externa
  const purchaseRepository = new PostgresPurchaseRepository(pool);
  const packageCatalog = new PostgresCreditPackageCatalog(pool);
  const pixGateway = new StaticPixGateway(new BrCodePixPayloadBuilder(), {
    key: env.credits.pixReceiverKey,
    receiverName: env.credits.pixReceiverName,
    receiverCity: env.credits.pixReceiverCity,
  });
  const purchasesController = new PurchasesController(
    new ListCreditPackagesUseCase(packageCatalog),
    new CreatePurchaseUseCase(packageCatalog, purchaseRepository, walletRepository, pixGateway, {
      expirationMinutes: env.credits.purchaseExpirationMinutes,
    }),
    new GetPurchaseUseCase(purchaseRepository, pixGateway),
    // O PostgresWalletRepository aprova e credita na mesma transação (ICreditPurchaseLedger)
    new ConfirmPurchaseUseCase(
      purchaseRepository,
      walletRepository,
      new IdentityPaymentConfirmationNotifier(userRepository, emailQueue, walletUrl)
    ),
    new CancelPurchaseUseCase(purchaseRepository),
    new ListPurchasesUseCase(purchaseRepository)
  );
  app.use(
    '/api/credits',
    createCreditsRoutes(creditsController, purchasesController, auth, {
      manualGrantEnabled: env.credits.manualGrantEnabled,
    })
  );

  // D117: navegador remoto controlado pelo usuário (gravação em alta integridade)
  let remoteBrowser: RemoteBrowserRuntime | undefined;
  if (env.remoteBrowser.enabled) {
    const built = buildRemoteBrowser({
      targetUrlPolicy,
      tokenVerifier: tokenService,
      revocationList,
      captureCycle,
      recordRepository,
      integrityHasher,
      storageProvider,
    });
    app.use('/api/remote-sessions', createRemoteSessionRoutes(built.controller, auth));
    remoteBrowser = built.runtime;
  }

  // C-03: erros que escapam das rotas (ex.: JSON malformado) não devolvem a página de erro
  // padrão do Express, que mostra a pilha de chamadas
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'O corpo da requisição não é um JSON válido.' });
      return;
    }
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: 'O corpo da requisição é grande demais.' });
      return;
    }
    console.error('Erro não tratado:', err);
    res.status(500).json({ error: 'Erro interno do servidor.' });
  });

  return { app, remoteBrowser };
}

