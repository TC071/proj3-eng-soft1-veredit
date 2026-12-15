import { Response } from 'express';
import { AuthenticatedRequest } from '../../../shared/infra/authMiddleware';
import { CreateOrganizationUseCase } from '../usecases/CreateOrganizationUseCase';
import { ListMyOrganizationsUseCase } from '../usecases/ListMyOrganizationsUseCase';
import { ListMembersUseCase } from '../usecases/ListMembersUseCase';
import { AddMemberUseCase } from '../usecases/AddMemberUseCase';
import { ChangeMemberRoleUseCase } from '../usecases/ChangeMemberRoleUseCase';
import { RemoveMemberUseCase } from '../usecases/RemoveMemberUseCase';
import { RenameOrganizationUseCase } from '../usecases/RenameOrganizationUseCase';
import {
  AccountNotFoundError,
  AlreadyMemberError,
  ConcurrentMembershipChangeError,
  LastAdminError,
  MemberNotFoundError,
  NotOrganizationAdminError,
  OrganizationNotFoundError,
  PersonalOrganizationError,
  PersonalOrganizationRenameError,
} from '../domain/OrganizationErrors';
import { ID_PATTERN } from './ids';


/** E-02 (N1): rotas de organizações e membros. Todas exigem login. */
export class OrganizationsController {
  constructor(
    private readonly createOrganizationUseCase: CreateOrganizationUseCase,
    private readonly listMyOrganizationsUseCase: ListMyOrganizationsUseCase,
    private readonly listMembersUseCase: ListMembersUseCase,
    private readonly addMemberUseCase: AddMemberUseCase,
    private readonly changeMemberRoleUseCase: ChangeMemberRoleUseCase,
    private readonly removeMemberUseCase: RemoveMemberUseCase,
    private readonly renameOrganizationUseCase: RenameOrganizationUseCase
  ) {}

  public create = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'criar a organização', async () => {
      const organization = await this.createOrganizationUseCase.execute({ userId: req.user!.userId, name: req.body.name });
      res.status(201).json({ message: 'Organização criada.', organization });
    });
  };

  public listMine = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'listar as organizações', async () => {
      const organizations = await this.listMyOrganizationsUseCase.execute(req.user!.userId);
      res.status(200).json({ organizations });
    });
  };

  /** D107: PATCH /:organizationId com { name }. Responde no formato de GET /organizations. */
  public rename = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'renomear a organização', async () => {
      const organization = await this.renameOrganizationUseCase.execute({
        organizationId: this.organizationId(req),
        userId: req.user!.userId,
        name: req.body.name,
      });
      res.status(200).json({ message: 'Organização renomeada.', organization });
    });
  };

  public listMembers = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'listar os membros', async () => {
      const organizationId = this.organizationId(req);
      const members = await this.listMembersUseCase.execute({ organizationId, userId: req.user!.userId });
      res.status(200).json({ members });
    });
  };

  public addMember = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'adicionar o membro', async () => {
      const member = await this.addMemberUseCase.execute({
        organizationId: this.organizationId(req),
        userId: req.user!.userId,
        email: req.body.email,
        role: req.body.role,
      });
      res.status(201).json({ message: 'Membro adicionado.', member });
    });
  };

  public changeRole = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'mudar o papel', async () => {
      const member = await this.changeMemberRoleUseCase.execute({
        organizationId: this.organizationId(req),
        userId: req.user!.userId,
        memberId: this.memberId(req),
        role: req.body.role,
      });
      res.status(200).json({ message: 'Papel atualizado.', member });
    });
  };

  public removeMember = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    await this.handle(res, 'remover o membro', async () => {
      await this.removeMemberUseCase.execute({
        organizationId: this.organizationId(req),
        userId: req.user!.userId,
        memberId: this.memberId(req),
      });
      res.status(204).end();
    });
  };

  private organizationId(req: AuthenticatedRequest): string {
    const id = req.params.organizationId;
    if (!ID_PATTERN.test(id)) throw new OrganizationNotFoundError();
    return id;
  }

  private memberId(req: AuthenticatedRequest): string {
    const id = req.params.userId;
    if (!ID_PATTERN.test(id)) throw new MemberNotFoundError();
    return id;
  }

  private async handle(res: Response, action: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (err: any) {
      const status =
        err instanceof PersonalOrganizationRenameError
          ? 400
          : err instanceof OrganizationNotFoundError || err instanceof MemberNotFoundError || err instanceof AccountNotFoundError
          ? 404
          : err instanceof NotOrganizationAdminError
            ? 403
            : err instanceof AlreadyMemberError ||
                err instanceof PersonalOrganizationError ||
                err instanceof LastAdminError ||
                err instanceof ConcurrentMembershipChangeError
              ? 409
              : 500;
      // C-03: erro inesperado (do banco, por exemplo) não vai para o cliente
      if (status === 500) console.error(`Erro ao ${action}:`, err);
      const error = status === 500 ? `Não foi possível ${action}.` : err.message;
      // D76/D107: a recusa por papel leva o mesmo código das rotas com `authorize`
      res.status(status).json(status === 403 ? { error, code: 'FORBIDDEN_OPERATION' } : { error });
    }
  }
}
