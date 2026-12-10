import { describe, expect, it } from 'vitest';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { writeManifestInfo } from '../../src/modules/records/domain/EvidenceManifest';
import { RecordsController } from '../../src/modules/records/infra/RecordsController';
import { ListRecordsUseCase } from '../../src/modules/records/usecases/ListRecordsUseCase';
import { GetEvidenceFileUseCase } from '../../src/modules/records/usecases/GetEvidenceFileUseCase';
import { GetManifestFileUseCase } from '../../src/modules/records/usecases/GetManifestFileUseCase';
import { Sha256IntegrityHasher } from '../../src/modules/records/infra/Sha256IntegrityHasher';
import { SimplePdfReportGenerator } from '../../src/modules/reports/infra/SimplePdfReportGenerator';
import { NodeZipPackager } from '../../src/modules/reports/infra/NodeZipPackager';
import { GenerateRecordReportUseCase } from '../../src/modules/reports/usecases/GenerateRecordReportUseCase';
import { GenerateRecordZipUseCase } from '../../src/modules/reports/usecases/GenerateRecordZipUseCase';

const unused: any = new Proxy({}, { get: () => () => { throw new Error('não deveria ser chamado'); } });

const hasher = new Sha256IntegrityHasher();
const EVIDENCE_BYTES = Buffer.from('conteúdo de evidence_reg.png');
const MANIFEST_BYTES = Buffer.from('conteúdo de manifest_reg.json');

/** Registro concluído do escritório, com arquivo e manifesto: o 404 só pode vir da regra da D79. */
function completedRecord(): EvidenceRecord {
  const record = new EvidenceRecord({
    id: 'reg-escritorio', userId: 'ana', organizationId: 'escritorio', targetUrl: 'https://exemplo.com',
    status: 'COMPLETED', captureType: 'SCREENSHOT', title: 'Do escritório',
    filePath: 'evidence_reg.png', sha256Hash: hasher.calculateHash(EVIDENCE_BYTES),
  });
  writeManifestInfo(record, { filePath: 'manifest_reg.json', sha256: hasher.calculateHash(MANIFEST_BYTES) });
  return record;
}

function controller() {
  const record = completedRecord();
  // Mesma regra do repositório (D80): da organização ativa e capturado pelo usuário
  const repo: any = {
    findAccessible: async (id: string, actor: { userId: string; organizationId: string }) =>
      id === record.id && actor.organizationId === record.organizationId && actor.userId === record.userId
        ? { record, access: 'OWNER' }
        : null,
  };
  const files: Record<string, Buffer> = {
    'evidence_reg.png': EVIDENCE_BYTES,
    'manifest_reg.json': MANIFEST_BYTES,
  };
  const storage: any = {
    exists: async (path: string) => Boolean(files[path]),
    read: async (path: string) => files[path],
  };
  const userDirectory: any = {
    findUserName: async () => 'Dra. Ana',
    findUserProfile: async () => ({ name: 'Dra. Ana', cpf: '12345678901', oab: 'BA 1234' }),
  };
  const reportUseCase = new GenerateRecordReportUseCase(
    repo,
    storage,
    hasher,
    userDirectory,
    new SimplePdfReportGenerator()
  );
  const zipUseCase = new GenerateRecordZipUseCase(repo, storage, reportUseCase, new NodeZipPackager());
  return new RecordsController(
    unused,
    unused,
    unused,
    new ListRecordsUseCase(repo),
    new GetEvidenceFileUseCase(repo, storage),
    new GetManifestFileUseCase(repo, storage),
    unused,
    unused,
    unused,
    unused,
    reportUseCase,
    zipUseCase
  );
}

async function call(handler: 'getEvidenceFile' | 'getManifestFile' | 'getReport' | 'getZip', organizationId: string) {
  const req: any = { params: { recordId: 'reg-escritorio' }, user: { userId: 'ana', organizationId } };
  const res: any = { statusCode: 200, headers: {} };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: unknown) => { res.body = body; return res; };
  res.setHeader = (k: string, v: string) => { res.headers[k] = v; };
  res.send = (body: unknown) => { res.body = body; return res; };
  await controller()[handler](req, res);
  return res;
}

/** E-04, E-05, REQ 14 e REQ 15: baixar arquivo, manifesto, PDF e ZIP exige que o usuário veja o registro. */
describe('RecordsController: arquivo, manifesto, relatório PDF e ZIP (E-04, REQ 14, REQ 15)', () => {
  for (const handler of ['getEvidenceFile', 'getManifestFile', 'getReport', 'getZip'] as const) {
    it(`${handler}: a dona, com outra organização ativa, recebe 404 sem ler o arquivo`, async () => {
      const res = await call(handler, 'pessoal-ana');
      expect(res.statusCode).toBe(404);
      expect(Buffer.isBuffer(res.body)).toBe(false);
    });

    it(`${handler}: com a organização do registro ativa, baixa`, async () => {
      const res = await call(handler, 'escritorio');
      expect(res.statusCode).toBe(200);
      expect(Buffer.isBuffer(res.body)).toBe(true);
    });
  }
});
