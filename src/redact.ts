/**
 * Mascaramento de dados sensíveis (spec §6.7).
 *
 * Roda ANTES da classificação e ANTES do log: nenhum dado sensível
 * aparece no relatório nem no audit log.
 *
 * Regras:
 * - Cartão: sequência de 13–19 dígitos VALIDADA por Luhn. Um número de
 *   pedido com 16 dígitos que falha no Luhn NÃO é mascarado (evita
 *   falso positivo). Mantém os últimos 4 dígitos.
 * - CPF: ###.###.###-##  →  mascarado, mantendo os 2 últimos dígitos.
 * - CNPJ: ##.###.###/####-##  →  mascarado, mantendo os 2 últimos dígitos.
 * - Código de verificação de 6 dígitos: só quando precedido de
 *   "código (de verificação)", "OTP" ou "token" — um número solto de
 *   6 dígitos pode ser pedido, protocolo ou data.
 * - Telefone com DDD NÃO é mascarado (não é dado sensível neste contexto
 *   e mascará-lo geraria falsos positivos).
 */

export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits) || digits.length === 0) return false;
  let sum = 0;
  let doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48; // '0' = 48
    if (doubleDigit) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}

/** Mascara um número de cartão, mantendo os últimos 4 dígitos. */
export function maskCardNumber(match: string): string {
  const digits = match.replace(/[ -]/g, "");
  if (digits.length < 13 || digits.length > 19) return match;
  if (!luhnValid(digits)) return match;
  const last4 = digits.slice(-4);
  const maskedDigits = "*".repeat(digits.length - 4) + last4;
  // Se o original tinha separadores, reagrupa de 4 em 4; senão, devolve contínuo.
  if (/[ -]/.test(match)) {
    return maskedDigits.replace(/(.{4})(?=.)/g, "$1 ");
  }
  return maskedDigits;
}

const CPF_RE = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
const CNPJ_RE = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g;
const CARD_RE = /\b(?:\d[ -]?){12,18}\d\b/g;
const CODE_RE = /\b(código(?: de verificação)?|otp|token)\s*[:#]?\s*(\d{6})\b/gi;

/** Mascara todos os dados sensíveis de um texto. Função pura. */
export function redact(text: string): string {
  let out = text;
  out = out.replace(CPF_RE, "***.***.***-**");
  out = out.replace(CNPJ_RE, "**.***.***/****-**");
  out = out.replace(CARD_RE, (m) => maskCardNumber(m));
  out = out.replace(CODE_RE, (_m, label: string) => `${label}: ******`);
  return out;
}
