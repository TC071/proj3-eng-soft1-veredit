import { beforeEach, describe, expect, it } from 'vitest';
import { InvalidResetTokenError } from '../../src/modules/identity/domain/InvalidResetTokenError';
import { CryptoResetTokenService } from '../../src/modules/identity/infra/CryptoResetTokenService';
import { RequestPasswordResetUseCase } from '../../src/modules/identity/usecases/RequestPasswordResetUseCase';
import { ResetPasswordUseCase } from '../../src/modules/identity/usecases/ResetPasswordUseCase';
import {
  FakeEmailQueue,
  FakePasswordHasher,
  InMemoryResetTokenRepository,
  InMemoryRevocationList,
  InMemoryUserRepository,
  makeUser,
} from './fakes';

describe('ResetPasswordUseCase', () => {
  let users: InMemoryUserRepository;
  let tokens: InMemoryResetTokenRepository;
  let queue: FakeEmailQueue;
  let request: RequestPasswordResetUseCase;
  let reset: ResetPasswordUseCase;
  let revocationList: InMemoryRevocationList;
  const tokenService = new CryptoResetTokenService();
  const changedAt = new Date('2026-12-04T18:30:00.000Z');

  /** Pede um link e devolve o token que foi no e-mail. */
  async function requestToken(): Promise<string> {
    await request.execute({ email: 'Maria@Exemplo.com.br' });
    const message = queue.messages[queue.messages.length - 1];
    if (message.template !== 'passwordReset') throw new Error('template inesperado');
    return new URL(message.data.resetUrl).searchParams.get('token')!;
  }

  beforeEach(() => {
    users = new InMemoryUserRepository();
    users.users.push(makeUser());
    tokens = new InMemoryResetTokenRepository();
    queue = new FakeEmailQueue();
    request = new RequestPasswordResetUseCase(users, tokens, tokenService, queue, {
      resetPageUrl: 'http://localhost:3000/redefinir-senha',
      tokenTtlMinutes: 30,
      maxRequestsPerHour: 3,
    });
    revocationList = new InMemoryRevocationList();
    reset = new ResetPasswordUseCase(users, tokens, tokenService, new FakePasswordHasher(), queue, revocationList, () => changedAt);
  });

  it('troca a senha e enfileira o aviso de senha alterada (S12)', async () => {
    const token = await requestToken();

    await reset.execute({ token, newPassword: 'nova-senha-123' });

    expect(users.users[0].passwordHash).toBe('hashed:nova-senha-123');
    expect(queue.messages[queue.messages.length - 1]).toEqual({
      to: 'Maria@Exemplo.com.br',
      template: 'passwordChanged',
      data: { name: 'Maria Souza', changedAt: '2026-12-04T18:30:00.000Z' },
    });
  });

  it('o mesmo link não funciona duas vezes (S5)', async () => {
    const token = await requestToken();
    await reset.execute({ token, newPassword: 'nova-senha-123' });

    await expect(reset.execute({ token, newPassword: 'outra-senha-456' })).rejects.toThrow(InvalidResetTokenError);
    expect(users.users[0].passwordHash).toBe('hashed:nova-senha-123');
  });

  it('link expirado é recusado (S4)', async () => {
    const token = await requestToken();
    tokens.advanceMinutes(31);

    await expect(reset.execute({ token, newPassword: 'nova-senha-123' })).rejects.toThrow(InvalidResetTokenError);
    expect(users.users[0].passwordHash).toBe('hashed:senha-antiga');
  });

  it('link inexistente é recusado com a mensagem e o código estáveis', async () => {
    const erro = await reset.execute({ token: 'nao-existe', newPassword: 'nova-senha-123' }).catch((e) => e);
    expect(erro).toBeInstanceOf(InvalidResetTokenError);
    expect(erro.message).toBe('Link inválido ou expirado. Peça um novo.');
    expect(erro.code).toBe('INVALID_OR_EXPIRED_TOKEN');
    expect(queue.messages).toHaveLength(0);
  });

  it('um link substituído por um pedido mais novo não funciona mais (S6)', async () => {
    const antigo = await requestToken();
    const novo = await requestToken();

    await expect(reset.execute({ token: antigo, newPassword: 'nova-senha-123' })).rejects.toThrow(InvalidResetTokenError);
    await expect(reset.execute({ token: novo, newPassword: 'nova-senha-123' })).resolves.toBeUndefined();
  });

  it('depois da troca, nenhum link pendente continua valendo (S6)', async () => {
    const token = await requestToken();
    await reset.execute({ token, newPassword: 'nova-senha-123' });

    expect(tokens.tokens.every((t) => t.usedAt !== null)).toBe(true);
  });

  it('derruba as sessões abertas do usuário: tokens emitidos até a troca deixam de valer (D48)', async () => {
    const token = await requestToken();
    await reset.execute({ token, newPassword: 'nova-senha-123' });

    const userId = users.users[0].id;
    expect(revocationList.cutoffs.get(userId)).toEqual(changedAt);
    expect(await revocationList.isRevoked({ jti: 'a', userId, issuedAt: new Date(changedAt.getTime() - 60_000) })).toBe(true);
    expect(await revocationList.isRevoked({ jti: 'b', userId, issuedAt: new Date(changedAt.getTime() + 1000) })).toBe(false);
  });

  it('link inválido não derruba sessão nenhuma', async () => {
    await expect(reset.execute({ token: 'inexistente', newPassword: 'nova-senha-123' })).rejects.toBeInstanceOf(InvalidResetTokenError);
    expect(revocationList.cutoffs.size).toBe(0);
  });
});
