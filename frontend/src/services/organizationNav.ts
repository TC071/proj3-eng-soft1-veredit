/**
 * Regra de visibilidade do item "Organização" no menu (Navbar e Sidebar).
 * S: função pura só dessa regra, sem React; as duas barras a usam, então não divergem.
 */

/** Só o que a regra precisa da organização ativa (I: não depende do tipo inteiro da sessão). */
export interface OrganizationVisibilityInput {
  personal: boolean;
}

/**
 * D109: o item aparece para todo membro de qualquer organização, inclusive a pessoal. O que muda é o
 * conteúdo da tela: a lista de membros para todos, as opções de edição só para o administrador de uma
 * organização de equipe, e na pessoal uma explicação (ela não tem membros nem configurações, D68).
 * Só fica escondido enquanto a sessão ainda não carregou a organização ativa.
 */
export function showOrganizationItem(activeOrganization: OrganizationVisibilityInput | null | undefined): boolean {
  return !!activeOrganization;
}
