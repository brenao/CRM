/** CNPJ com letras: valor de cada caractere = código ASCII - 48 (Receita Federal). O banco repete esta conferência. */
export const limparCnpj = (v: string) => v.toUpperCase().replace(/[^0-9A-Z]/g, '');
export function digitosCnpj(base: string) {
  let s = base;
  for (let n = 12; n < 14; n++) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += (s.charCodeAt(i) - 48) * (((n - 1 - i) % 8) + 2);
    const r = soma % 11;
    s += r < 2 ? 0 : 11 - r;
  }
  return s.slice(12);
}
export const cnpjValido = (v: string) => /^[0-9A-Z]{12}\d{2}$/.test(v) && !/^(.)\1{13}$/.test(v) && digitosCnpj(v.slice(0, 12)) === v.slice(12);
