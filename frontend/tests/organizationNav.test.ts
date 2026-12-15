import { describe, expect, it } from 'vitest';
import { showOrganizationItem } from '../src/services/organizationNav';

describe('showOrganizationItem (D68, D108)', () => {
  it('aparece numa organização de equipe', () => {
    expect(showOrganizationItem({ personal: false })).toBe(true);
  });

  it('não aparece na organização pessoal', () => {
    expect(showOrganizationItem({ personal: true })).toBe(false);
  });

  it('não aparece sem organização ativa (sessão carregando)', () => {
    expect(showOrganizationItem(null)).toBe(false);
    expect(showOrganizationItem(undefined)).toBe(false);
  });
});
