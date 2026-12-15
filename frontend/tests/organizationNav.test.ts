import { describe, expect, it } from 'vitest';
import { showOrganizationItem } from '../src/services/organizationNav';

describe('showOrganizationItem (D108, D109)', () => {
  it('aparece numa organização de equipe', () => {
    expect(showOrganizationItem({ personal: false })).toBe(true);
  });

  it('aparece também na organização pessoal (a tela explica que ela não tem membros)', () => {
    expect(showOrganizationItem({ personal: true })).toBe(true);
  });

  it('não aparece sem organização ativa (sessão carregando)', () => {
    expect(showOrganizationItem(null)).toBe(false);
    expect(showOrganizationItem(undefined)).toBe(false);
  });
});
