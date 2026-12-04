import { beforeEach, describe, expect, it } from 'vitest';
import { CryptoResetTokenService } from '../../src/modules/identity/infra/CryptoResetTokenService';
import { RequestPasswordResetUseCase } from '../../src/modules/identity/usecases/RequestPasswordResetUseCase';
import { FakeEmailQueue, InMemoryResetTokenRepository, InMemoryUserRepository, makeUser } from './fakes';

describe('RequestPasswordResetUseCase', () => {
  let users: InMemoryUserRepository;
  let tokens: InMemoryResetTokenRepository;
  let queue: FakeEmailQueue;
  let useCase: RequestPasswordResetUseCase;
  const tokenService = new CryptoResetTokenService();

  beforeEach(() => {
    users = new InMemoryUserRepository();
    users.users.push(makeUser());
    tokens = new InMemoryResetTokenRepository();
    queue = new FakeEmailQueue();
    useCase = new RequestPasswordResetUseCase(users, tokens, tokenService, queue, {
      resetPageUrl: 'http://localhost:3000/redefinir-senha',
      tokenTtlMinutes: 30,
      maxRequestsPerHour: 3,
    });
  });

  it('e-mail cadastrado: cria o token e enfileira o e-mail com o link', async () => {
    await useCase.execute({ email: 'Maria@Exemplo.com.br', requestedIp: '10.0.0.1' });

    expect(tokens.tokens).toHaveLength(1);
    expect(tokens.tokens[0]).toMatchObject({ userId: 'user-1', requestedIp: '10.0.0.1', usedAt: null });
    expect(queue.messages).toHaveLength(1);
    const message = queue.messages[0];
    expect(message).toMatchObject({ to: 'Maria@Exemplo.com.br', template: 'passwordReset' });
    expect(message.template === 'passwordReset' && message.data.expiresInMinutes).toBe(30);
  });

  it('o banco recebe só o hash: o token do link não aparece em nenhum campo guardado', async () => {
    await useCase.execute({ email: 'Maria@Exemplo.com.br' });

    const message = queue.messages[0];
    if (message.template !== 'passwordReset') throw new Error('template inesperado');
    const url = new URL(message.data.resetUrl);
    expect(url.origin + url.pathname).toBe('http://localhost:3000/redefinir-senha');
    const token = url.searchParams.get('token')!;

    expect(tokens.tokens[0].tokenHash).toBe(tokenService.hash(token));
    expect(JSON.stringify(tokens.tokens)).not.toContain(token);
  });

  it('e-mail não cadastrado: termina igual, sem token e sem e-mail (S1)', async () => {
    await expect(useCase.execute({ email: 'ninguem@exemplo.com.br' })).resolves.toBeUndefined();
    expect(tokens.tokens).toHaveLength(0);
    expect(queue.messages).toHaveLength(0);
  });

  it('encontra a conta sem diferenciar maiúsculas e manda para o e-mail cadastrado (S13)', async () => {
    await useCase.execute({ email: 'maria@exemplo.com.br' });
    expect(queue.messages[0].to).toBe('Maria@Exemplo.com.br');
  });

  it('um pedido novo invalida o link anterior (S6)', async () => {
    await useCase.execute({ email: 'Maria@Exemplo.com.br' });
    await useCase.execute({ email: 'Maria@Exemplo.com.br' });

    expect(tokens.tokens.map((t) => t.usedAt === null)).toEqual([false, true]);
  });

  it('acima de 3 pedidos por hora, não cria token nem e-mail, e volta a aceitar depois (S7)', async () => {
    for (let i = 0; i < 5; i++) await useCase.execute({ email: 'Maria@Exemplo.com.br' });
    expect(tokens.tokens).toHaveLength(3);
    expect(queue.messages).toHaveLength(3);

    tokens.advanceMinutes(61);
    await useCase.execute({ email: 'Maria@Exemplo.com.br' });
    expect(queue.messages).toHaveLength(4);
  });
});
