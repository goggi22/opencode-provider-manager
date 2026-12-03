const DEFAULT_TIMEOUT = 15_000;

export function normalizeBaseUrl(value) {
  const input = String(value ?? '').trim();
  if (!input) throw new Error('Base URL не может быть пустым');

  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Base URL должен быть полноценным URL, например https://api.example.com/v1');
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Base URL должен использовать http или https');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('Base URL не должен содержать логин, пароль, query-параметры или fragment');
  }

  url.pathname = url.pathname.replace(/\/+(?:models)?\/?$/, (match) => {
    return /models/i.test(match) ? '/' : match;
  });
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString().replace(/\/$/, '');
}

function modelEndpointCandidates(baseUrl) {
  const base = new URL(baseUrl);
  const candidates = [];

  const add = (pathname) => {
    const url = new URL(base);
    url.pathname = pathname.replace(/\/+/g, '/');
    url.search = '';
    url.hash = '';
    const value = url.toString().replace(/\/$/, '');
    if (!candidates.includes(value)) candidates.push(value);
  };

  if (/\/models$/i.test(base.pathname)) {
    add(base.pathname);
    return candidates;
  }

  add(`${base.pathname}/models`);
  if (!/\/v1$/i.test(base.pathname)) add(`${base.pathname}/v1/models`);
  if (!base.pathname) add('/v1/models');
  return candidates;
}

function getModelArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.models)) return payload.models;
  if (Array.isArray(payload?.result)) return payload.result;
  return [];
}

function numberFrom(...values) {
  for (const value of values) {
    const number = Number(value);
    if (Number.isFinite(number) && number > 0) return Math.floor(number);
  }
  return undefined;
}

function normalizeModel(item) {
  if (typeof item === 'string') {
    return { id: item, name: item, raw: item };
  }
  if (!item || typeof item !== 'object') return null;

  const id = item.id ?? item.model ?? item.model_id ?? item.name;
  if (typeof id !== 'string' || !id.trim()) return null;

  const capabilities = item.capabilities && typeof item.capabilities === 'object'
    ? item.capabilities
    : {};
  const context = numberFrom(
    item.context_length,
    item.contextLength,
    item.max_model_len,
    item.max_context_length,
    item.limits?.context,
    item.limit?.context,
  );
  const output = numberFrom(
    item.max_output_tokens,
    item.max_output_length,
    item.limits?.output,
    item.limit?.output,
  );

  return {
    id: id.trim(),
    name: String(item.display_name ?? item.name ?? id).trim(),
    family: typeof item.family === 'string' ? item.family : undefined,
    context,
    output,
    capabilities,
    raw: item,
  };
}

export function extractModels(payload) {
  const models = getModelArray(payload)
    .map(normalizeModel)
    .filter(Boolean);
  const unique = new Map();
  for (const model of models) {
    if (!unique.has(model.id)) unique.set(model.id, model);
  }
  return [...unique.values()].sort((left, right) => left.id.localeCompare(right.id));
}

export function modelToConfig(model) {
  const entry = {
    modelID: model.id,
    name: model.name || model.id,
  };
  if (model.family) entry.family = model.family;
  if (model.context && model.output) {
    entry.limit = { context: model.context, output: model.output };
  }
  return entry;
}

export function rankModels(models) {
  const excluded = /(?:embed|embedding|rerank|moderation|tts|whisper|transcri|image|audio|vision-only|search)/i;
  const preferred = /(?:coder|code|instruct|reason|chat|sonnet|opus|gpt|claude|gemini|qwen|deepseek|llama|mistral)/i;

  return [...models]
    .map((model) => {
      let score = 0;
      if (excluded.test(model.id)) score -= 100;
      if (preferred.test(model.id)) score += 20;
      if (/(?:coder|code)/i.test(model.id)) score += 10;
      if (model.context) score += Math.min(model.context / 100_000, 10);
      return { model, score };
    })
    .sort((left, right) => right.score - left.score || left.model.id.localeCompare(right.model.id))
    .map(({ model }) => model);
}

export async function fetchModels({ baseUrl, apiKey, timeout = DEFAULT_TIMEOUT, fetchImpl = globalThis.fetch }) {
  if (typeof fetchImpl !== 'function') throw new Error('В текущей версии Node.js отсутствует fetch');
  if (!apiKey?.trim()) throw new Error('API key не может быть пустым');

  const errors = [];
  for (const endpoint of modelEndpointCandidates(normalizeBaseUrl(baseUrl))) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey.trim()}`,
        },
        signal: controller.signal,
      });
      const text = await response.text();
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }

      if (!response.ok) {
        const detail = typeof payload?.error?.message === 'string'
          ? payload.error.message
          : `HTTP ${response.status}`;
        errors.push(`${new URL(endpoint).pathname}: ${detail}`);
        continue;
      }

      const models = extractModels(payload);
      if (!models.length) {
        errors.push(`${new URL(endpoint).pathname}: ответ не содержит моделей`);
        continue;
      }
      return { endpoint, models, payload };
    } catch (error) {
      errors.push(`${new URL(endpoint).pathname}: ${error.name === 'AbortError' ? 'таймаут' : error.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`не удалось получить список моделей (${errors.join('; ')})`);
}
