/**
 * Utilitário compartilhado para normalização de sequência de entrada e deteção da rota oculta Admin.
 */

export function normalizeInputSequence(raw: string): string {
  return raw.replace(/\s+/g, '').replace(/[×✕∗]/g, '*').replace(/[=#＃]/g, '#').replace(/÷/g, '/');
}

/** Compatibilidade de assinatura para testes e importadores existentes. */
export const normalizeCalculatorSequence = normalizeInputSequence;

export function isAdminRouteSequence(raw: string): boolean {
  return normalizeInputSequence(raw).includes('*123456789*#');
}
