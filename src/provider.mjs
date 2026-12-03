import { configKeyReference } from './config.mjs';
import { modelToConfig } from './models.mjs';
import { uniqueProviderId } from './naming.mjs';

const OPENAI_COMPATIBLE_PACKAGE = '@opencode/ai/providers/openai-compatible';

export function selectNewModels(models, existingModels = {}) {
  return models.filter((model) => !Object.hasOwn(existingModels, model.id));
}

export function buildProvider({
  providerId,
  displayName,
  baseUrl,
  keyReference,
  models,
  existing = {},
}) {
  const existingModels = existing.models && typeof existing.models === 'object' ? existing.models : {};
  const newModels = Object.fromEntries(models.map((model) => [model.id, modelToConfig(model)]));

  return {
    ...existing,
    name: displayName || existing.name || providerId,
    package: existing.package || OPENAI_COMPATIBLE_PACKAGE,
    settings: {
      ...(existing.settings && typeof existing.settings === 'object' ? existing.settings : {}),
      baseURL: baseUrl,
      apiKey: keyReference,
    },
    models: {
      ...existingModels,
      ...newModels,
    },
  };
}

export function addProviderToConfig(config, options) {
  const providers = config.providers && typeof config.providers === 'object' && !Array.isArray(config.providers)
    ? config.providers
    : {};
  const requestedId = options.providerId || options.displayName || 'custom-provider';
  const providerId = options.providerId
    ? uniqueProviderId(options.providerId, Object.keys(providers).filter((id) => id !== options.providerId))
    : uniqueProviderId(requestedId, Object.keys(providers));
  const existing = providers[providerId] ?? {};
  const provider = buildProvider({ ...options, providerId, existing });

  return {
    providerId,
    provider,
    config: {
      ...config,
      $schema: config.$schema || 'https://opencode.ai/config.json',
      providers: {
        ...providers,
        [providerId]: provider,
      },
    },
    addedModels: options.models.map((model) => model.id),
    skippedModels: Object.keys(existing.models ?? {}).filter((id) => options.models.some((model) => model.id === id)),
  };
}

export function makeKeyReference(keyFile) {
  return configKeyReference(keyFile);
}
