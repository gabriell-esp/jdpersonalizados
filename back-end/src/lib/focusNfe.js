const DEFAULT_BASE_URL = "https://api.focusnfe.com.br/v2";

function focusConfig() {
  return {
    baseUrl: String(process.env.FOCUS_NFE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    token: String(process.env.FOCUS_NFE_TOKEN || "").trim(),
  };
}

function assertFocusConfigured() {
  const config = focusConfig();

  if (!config.token) {
    const error = new Error("Token da Focus NFe nao configurado.");
    error.statusCode = 503;
    throw error;
  }

  return config;
}

async function focusRequest(path, { method = "GET", body, query } = {}) {
  const config = assertFocusConfigured();
  const url = new URL(`${config.baseUrl}/${String(path).replace(/^\/+/, "")}`);

  Object.entries(query || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.token}:`).toString("base64")}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  const data = text ? JSON.parse(text) : {};

  if (!response.ok) {
    const error = new Error(data?.mensagem || data?.message || data?.erro || `Erro Focus NFe ${response.status}`);
    error.statusCode = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

function emitInvoice(type, reference, payload, options = {}) {
  return focusRequest(type, {
    method: "POST",
    query: {
      ref: reference,
      completa: options.completa ? 1 : undefined,
      forma_emissao: options.forma_emissao,
    },
    body: payload,
  });
}

function consultInvoice(type, reference, options = {}) {
  return focusRequest(`${type}/${encodeURIComponent(reference)}`, {
    query: { completa: options.completa ? 1 : undefined },
  });
}

function cancelInvoice(type, reference, justificativa) {
  return focusRequest(`${type}/${encodeURIComponent(reference)}`, {
    method: "DELETE",
    body: { justificativa },
  });
}

module.exports = {
  cancelInvoice,
  consultInvoice,
  emitInvoice,
};
