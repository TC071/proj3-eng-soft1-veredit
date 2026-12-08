import { describe, expect, it } from 'vitest';
import { EvidenceRecord } from '../../src/modules/records/domain/EvidenceRecord';
import { writeManifestInfo } from '../../src/modules/records/domain/EvidenceManifest';
import { RecordsController } from '../../src/modules/records/infra/RecordsController';
import { ListRecordsUseCase } from '../../src/modules/records/usecases/ListRecordsUseCase';
import { GetEvidenceFileUseCase } from '../../src/modules/records/usecases/GetEvidenceFileUseCase';
import { GetManifestFileUseCase } from '../../src/modules/records/usecases/GetManifestFileUseCase';

const unused: any = new Proxy({}, { get: () => () => { throw new Error('não deveria ser chamado'); } });

/** Registro concluído do escritório, com arquivo e manifesto: o 404 só pode vir da regra da D79. */
function completedRecord(): EvidenceRecord {
  const record = new EvidenceRecord({
    id: 'reg-escritorio', userId: 'ana', organizationId: 'escritorio', targetUrl: 'https://exemplo.com',
    status: 'COMPLETED', captureType: 'SCREENSHOT', title: 'Do escritório',
    filePath: 'evidence_reg.png', sha256Hash: 'a'.repeat(64),
  });
  writeManifestInfo(record, { filePath: 'manifest_reg.json', sha256: 'b'.repeat(64) });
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
  const storage: any = { read: async (path: string) => Buffer.from(`conteúdo de ${path}`) };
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
    unused
  );
}

async function call(handler: 'getEvidenceFile' | 'getManifestFile', organizationId: string) {
  const req: any = { params: { recordId: 'reg-escritorio' }, user: { userId: 'ana', organizationId } };
  const res: any = { statusCode: 200, headers: {} };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: unknown) => { res.body = body; return res; };
  res.setHeader = (k: string, v: string) => { res.headers[k] = v; };
  res.send = (body: unknown) => { res.body = body; return res; };
  await controller()[handler](req, res);
  return res;
}

/** E-04 e E-05 (D79, D80): baixar o arquivo e o manifesto exige que o usuário veja o registro. */
describe('RecordsController: arquivo e manifesto (E-04)', () => {
  for (const handler of ['getEvidenceFile', 'getManifestFile'] as const) {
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
