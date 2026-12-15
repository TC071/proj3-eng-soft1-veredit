/**
 * CPF (D62), compartilhado entre módulos (identidade no cadastro, créditos no faturamento da compra).
 * Função pura, sem dependência de módulo: cada módulo continua dono dos próprios dados (ADR 4).
 * Guardado só com os 11 dígitos, para que "123.456.789-09" e "12345678909" sejam o mesmo CPF.
 */
export function normalizeCpf(cpf: string): string {
  return cpf.replace(/\D/g, '');
}

/** Dígitos verificadores (módulo 11). Recusa também os de dígitos repetidos (000.000.000-00). */
export function isValidCpf(cpf: string): boolean {
  const digits = normalizeCpf(cpf);
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const checkDigit = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(digits[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return checkDigit(9) === Number(digits[9]) && checkDigit(10) === Number(digits[10]);
}
