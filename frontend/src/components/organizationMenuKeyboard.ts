/**
 * Navegação por teclado do menu do seletor de organização (D108): botão que abre uma lista
 * (padrão "disclosure" com listbox). Diz, para cada tecla, se o menu fica aberto, qual item fica
 * ativo e se a tecla seleciona ou fecha.
 * S: função pura só da navegação, sem React nem DOM; o componente cuida do foco e da troca.
 */

export interface MenuKeyboardState {
  open: boolean;
  /** Item destacado na lista; -1 quando não há nenhum (menu fechado ou lista vazia). */
  activeIndex: number;
}

/**
 * none: só mudou (ou não) o estado. select: escolher o item `index` e fechar.
 * close: fechar sem escolher; o foco volta ao botão.
 */
export type MenuKeyboardAction = { type: 'none' } | { type: 'select'; index: number } | { type: 'close' };

export interface MenuKeyboardResult {
  state: MenuKeyboardState;
  action: MenuKeyboardAction;
  /** A tecla foi tratada pelo menu (o componente chama preventDefault). */
  handled: boolean;
}

const CLOSED: MenuKeyboardState = { open: false, activeIndex: -1 };

const inRange = (index: number, itemCount: number) => index >= 0 && index < itemCount;

/**
 * @param state estado atual do menu
 * @param key `KeyboardEvent.key`
 * @param itemCount quantidade de itens da lista (incluindo "+ Nova organização")
 * @param selectedIndex item que representa a organização ativa; é onde a lista abre (-1 se não houver)
 */
export function nextMenuState(
  state: MenuKeyboardState,
  key: string,
  itemCount: number,
  selectedIndex = -1
): MenuKeyboardResult {
  const none = (next: MenuKeyboardState): MenuKeyboardResult => ({ state: next, action: { type: 'none' }, handled: true });
  const ignored: MenuKeyboardResult = { state, action: { type: 'none' }, handled: false };

  if (!state.open) {
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Enter' && key !== ' ') return ignored;
    if (itemCount <= 0) return none({ open: true, activeIndex: -1 });
    // Abre na organização ativa; sem ela, ↑ começa do fim e as outras teclas do começo
    if (inRange(selectedIndex, itemCount)) return none({ open: true, activeIndex: selectedIndex });
    return none({ open: true, activeIndex: key === 'ArrowUp' ? itemCount - 1 : 0 });
  }

  switch (key) {
    case 'ArrowDown':
      if (itemCount <= 0) return none({ open: true, activeIndex: -1 });
      return none({ open: true, activeIndex: inRange(state.activeIndex, itemCount) ? (state.activeIndex + 1) % itemCount : 0 });
    case 'ArrowUp':
      if (itemCount <= 0) return none({ open: true, activeIndex: -1 });
      return none({
        open: true,
        activeIndex: inRange(state.activeIndex, itemCount) ? (state.activeIndex - 1 + itemCount) % itemCount : itemCount - 1,
      });
    case 'Home':
      return none({ open: true, activeIndex: itemCount > 0 ? 0 : -1 });
    case 'End':
      return none({ open: true, activeIndex: itemCount > 0 ? itemCount - 1 : -1 });
    case 'Enter':
    case ' ':
      if (!inRange(state.activeIndex, itemCount)) return { state: CLOSED, action: { type: 'close' }, handled: true };
      return { state: CLOSED, action: { type: 'select', index: state.activeIndex }, handled: true };
    case 'Escape':
      return { state: CLOSED, action: { type: 'close' }, handled: true };
    case 'Tab':
      // Sai do menu seguindo a ordem normal do Tab: fecha sem impedir o movimento do foco
      return { state: CLOSED, action: { type: 'none' }, handled: false };
    default:
      return ignored;
  }
}
