// Validacao e formatacao de CPF/CNPJ (digito verificador conforme Receita Federal).

function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

function isValidCpf(value) {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11) return false;
  // Rejeita sequencias repetidas (00000000000, 11111111111, ...)
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  for (const [length, position] of [[9, 10], [10, 11]]) {
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += Number(cpf[i]) * (position - i);
    }
    const remainder = (sum * 10) % 11;
    const digit = remainder === 10 ? 0 : remainder;
    if (digit !== Number(cpf[length])) return false;
  }

  return true;
}

function isValidCnpj(value) {
  const cnpj = onlyDigits(value);
  if (cnpj.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(cnpj)) return false;

  const weightsFirst = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weightsSecond = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  for (const weights of [weightsFirst, weightsSecond]) {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += Number(cnpj[i]) * weights[i];
    }
    const remainder = sum % 11;
    const digit = remainder < 2 ? 0 : 11 - remainder;
    if (digit !== Number(cnpj[weights.length])) return false;
  }

  return true;
}

function formatCpf(value) {
  const cpf = onlyDigits(value).slice(0, 11);
  return cpf
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

function formatCnpj(value) {
  const cnpj = onlyDigits(value).slice(0, 14);
  return cnpj
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

// Valida e devolve o documento formatado. O documento e opcional: quando vazio
// a venda passa (nem todo cliente de balcao informa CPF).
function normalizeCustomerDocument(type, value) {
  const digits = onlyDigits(value);
  const isCnpj = String(type).toLowerCase() === "cnpj";

  if (!digits) return { ok: true, document: "", type: isCnpj ? "cnpj" : "cpf" };

  if (isCnpj) {
    if (!isValidCnpj(digits)) return { ok: false, message: "CNPJ invalido. Confira os numeros digitados." };
    return { ok: true, document: formatCnpj(digits), type: "cnpj" };
  }

  if (!isValidCpf(digits)) return { ok: false, message: "CPF invalido. Confira os numeros digitados." };
  return { ok: true, document: formatCpf(digits), type: "cpf" };
}

module.exports = {
  formatCnpj,
  formatCpf,
  isValidCnpj,
  isValidCpf,
  normalizeCustomerDocument,
  onlyDigits,
};
