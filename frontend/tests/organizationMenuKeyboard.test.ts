import { describe, expect, it } from 'vitest';
import { nextMenuState, type MenuKeyboardState } from '../src/components/organizationMenuKeyboard';

const closed: MenuKeyboardState = { open: false, activeIndex: -1 };
const openAt = (activeIndex: number): MenuKeyboardState => ({ open: true, activeIndex });

describe('nextMenuState: abrir o menu (D108)', () => {
  it.each(['ArrowDown', 'Enter', ' '])('%s abre na organização ativa', (key) => {
    const result = nextMenuState(closed, key, 4, 2);
    expect(result.state).toEqual(openAt(2));
    expect(result.action).toEqual({ type: 'none' });
    expect(result.handled).toBe(true);
  });

  it('↑ também abre na organização ativa', () => {
    expect(nextMenuState(closed, 'ArrowUp', 4, 1).state).toEqual(openAt(1));
  });

  it('sem organização ativa na lista: ↓ abre no primeiro e ↑ no último', () => {
    expect(nextMenuState(closed, 'ArrowDown', 4).state).toEqual(openAt(0));
    expect(nextMenuState(closed, 'ArrowUp', 4).state).toEqual(openAt(3));
    expect(nextMenuState(closed, 'ArrowDown', 4, 9).state).toEqual(openAt(0));
  });

  it('fechado, outras teclas não são tratadas', () => {
    for (const key of ['Escape', 'a', 'Tab', 'Home']) {
      const result = nextMenuState(closed, key, 4, 0);
      expect(result.state).toEqual(closed);
      expect(result.handled).toBe(false);
    }
  });
});

describe('nextMenuState: mover o destaque', () => {
  it('↓ e ↑ andam um item', () => {
    expect(nextMenuState(openAt(1), 'ArrowDown', 4).state).toEqual(openAt(2));
    expect(nextMenuState(openAt(2), 'ArrowUp', 4).state).toEqual(openAt(1));
  });

  it('↓ no último volta para o primeiro', () => {
    expect(nextMenuState(openAt(3), 'ArrowDown', 4).state).toEqual(openAt(0));
  });

  it('↑ no primeiro volta para o último', () => {
    expect(nextMenuState(openAt(0), 'ArrowUp', 4).state).toEqual(openAt(3));
  });

  it('com um item só, ↓ e ↑ ficam nele', () => {
    expect(nextMenuState(openAt(0), 'ArrowDown', 1).state).toEqual(openAt(0));
    expect(nextMenuState(openAt(0), 'ArrowUp', 1).state).toEqual(openAt(0));
  });

  it('Home e End vão para as pontas', () => {
    expect(nextMenuState(openAt(2), 'Home', 4).state).toEqual(openAt(0));
    expect(nextMenuState(openAt(0), 'End', 4).state).toEqual(openAt(3));
  });

  it('sem destaque (índice fora da lista): ↓ vai ao primeiro e ↑ ao último', () => {
    expect(nextMenuState(openAt(-1), 'ArrowDown', 4).state).toEqual(openAt(0));
    expect(nextMenuState(openAt(-1), 'ArrowUp', 4).state).toEqual(openAt(3));
    expect(nextMenuState(openAt(7), 'ArrowDown', 4).state).toEqual(openAt(0));
  });

  it('a movimentação é tratada (o componente chama preventDefault)', () => {
    expect(nextMenuState(openAt(0), 'ArrowDown', 4).handled).toBe(true);
  });
});

describe('nextMenuState: escolher e fechar', () => {
  it('Enter escolhe o item destacado e fecha', () => {
    const result = nextMenuState(openAt(2), 'Enter', 4);
    expect(result.action).toEqual({ type: 'select', index: 2 });
    expect(result.state).toEqual(closed);
    expect(result.handled).toBe(true);
  });

  it('Espaço também escolhe', () => {
    expect(nextMenuState(openAt(1), ' ', 4).action).toEqual({ type: 'select', index: 1 });
  });

  it('Enter sem item destacado só fecha', () => {
    const result = nextMenuState(openAt(-1), 'Enter', 4);
    expect(result.action).toEqual({ type: 'close' });
    expect(result.state).toEqual(closed);
  });

  it('Esc fecha sem escolher (o foco volta ao botão)', () => {
    const result = nextMenuState(openAt(2), 'Escape', 4);
    expect(result.action).toEqual({ type: 'close' });
    expect(result.state).toEqual(closed);
    expect(result.handled).toBe(true);
  });

  it('Tab fecha sem segurar o foco', () => {
    const result = nextMenuState(openAt(2), 'Tab', 4);
    expect(result.state).toEqual(closed);
    expect(result.action).toEqual({ type: 'none' });
    expect(result.handled).toBe(false);
  });

  it('aberto, outras teclas não mudam nada', () => {
    const result = nextMenuState(openAt(1), 'x', 4);
    expect(result.state).toEqual(openAt(1));
    expect(result.handled).toBe(false);
  });
});

describe('nextMenuState: lista vazia', () => {
  it('abre sem destaque', () => {
    expect(nextMenuState(closed, 'ArrowDown', 0, 0).state).toEqual(openAt(-1));
    expect(nextMenuState(closed, 'ArrowUp', 0).state).toEqual(openAt(-1));
  });

  it('↓, ↑, Home e End continuam sem destaque', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
      expect(nextMenuState(openAt(-1), key, 0).state).toEqual(openAt(-1));
    }
  });

  it('Enter não escolhe nada, só fecha', () => {
    expect(nextMenuState(openAt(-1), 'Enter', 0).action).toEqual({ type: 'close' });
  });
});
