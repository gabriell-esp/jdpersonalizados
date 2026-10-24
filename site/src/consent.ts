// Consentimento de cookies.
//
// A escolha fica no navegador do visitante e vale para os scripts de terceiros:
// enquanto nao houver autorizacao, nada de rastreamento e carregado. Antes
// disso o pixel subia em toda visita, sem perguntar - o que a LGPD nao permite.

export type ConsentChoice = {
  necessary: true;
  analytics: boolean;
  marketing: boolean;
  decidedAt: string;
  version: number;
};

/** Mudar a versao faz o aviso aparecer de novo (ex.: ao incluir uma categoria). */
export const CONSENT_VERSION = 1;
const STORAGE_KEY = 'jd_cookie_consent';

export function readConsent(): ConsentChoice | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as ConsentChoice;
    if (parsed.version !== CONSENT_VERSION) return null;

    return parsed;
  } catch {
    return null;
  }
}

export function saveConsent(choice: { analytics: boolean; marketing: boolean }): ConsentChoice {
  const value: ConsentChoice = {
    necessary: true,
    analytics: choice.analytics,
    marketing: choice.marketing,
    decidedAt: new Date().toISOString(),
    version: CONSENT_VERSION,
  };

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Navegador sem armazenamento: a escolha vale so para esta visita
  }

  return value;
}

export function clearConsent() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // sem armazenamento, nada a limpar
  }
}
