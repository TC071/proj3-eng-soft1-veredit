/**
 * Regra de visibilidade do item "Organização" no menu (Navbar e Sidebar).
 * S: função pura só dessa regra, sem React; as duas barras a usam, então não divergem.
 */

/** Só o que a regra precisa da organização ativa (I: não depende do tipo inteiro da sessão). */
export interface OrganizationVisibilityInput {
  personal: boolean;
}

/** D68: a organização pessoal não tem membros nem gestão, então o item não aparece nela. */
export function showOrganizationItem(activeOrganization: OrganizationVisibilityInput | null | undefined): boolean {
  return !!activeOrganization && !activeOrganization.personal;
}
