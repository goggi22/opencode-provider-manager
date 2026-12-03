import { configKeyReference } from './config.mjs';
import { modelToConfig } from './models.mjs';
import { uniqueProviderId } from './naming.mjs';

const OPENAI_COMPATIBLE_PACKAGE = '@opencode/ai/providers/openai-compatible';

export function selectNewModels(models, existingModels = {}) {
  return models.filter((model) => !Object.hasOwn(existingModels, model.id));
}

export function removeProviderFromConfig(config, providerId) {
  const providers = config.providers && typeof config.providers === 'object' && !Array.isArray(config.providers)
    ? config.providers
    : {};
  if (!Object.hasOwn(providers, providerId)) {
    throw new Error(`провайдер «${providerId}» не найден`);
  }

  const removedProvider = providers[providerId];
  const remainingProviders = { ...providers };
  delete remainingProviders[providerId];

  const nextConfig = { ...config };
  if (Object.keys(remainingProviders).length) {
    nextConfig.providers = remainingProviders;
  } else {
    delete nextConfig.providers;
  }

  return {
    config: nextConfig,
    removedProvider,
    removedModels: Object.keys(removedProvider?.models ?? {}),
  };
}

export function findProviderReferences(config, providerId) {
  const references = [];
  const visit = (value, path) => {
    if (!value || typeof value !== 'object') return;

    for (const [key, child] of Object.entries(value)) {
      if (key === 'providers') continue;
      const childPath = path ? `${path}.${key}` : key;
      if (key === 'model' && modelUsesProvider(child, providerId)) {
        references.push(childPath);
      } else {
        visit(child, childPath);
      }
    }
  };

  visit(config, '');
  return references;
}

function modelUsesProvider(model, providerId) {
  if (typeof model === 'string') return model.startsWith(`${providerId}/`);
  return Boolean(model && typeof model === 'object' && model.providerID === providerId);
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
