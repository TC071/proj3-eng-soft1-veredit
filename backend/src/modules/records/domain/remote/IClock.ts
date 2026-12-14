/** Relógio injetável (spike D01), para testar tempo limite sem esperar. */
export interface IClock {
  nowMs(): number;
}

export const systemClock: IClock = { nowMs: () => Date.now() };
