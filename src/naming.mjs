function titleCase(value) {
  return value
    .split(/[-_.\s]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

export function slugify(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'custom-provider';
}

export function suggestProviderNames(baseUrl, existingIds = []) {
  const url = new URL(baseUrl);
  const host = url.hostname.replace(/^www\./i, '');
  const hostParts = host.split('.').filter(Boolean);
  const meaningfulHost = hostParts.find((part) => !['api', 'llm', 'ai', 'model', 'models', 'gateway'].includes(part))
    ?? hostParts[0]
    ?? 'custom';
  const pathPart = url.pathname
    .split('/')
    .filter(Boolean)
    .find((part) => !['v1', 'api', 'models'].includes(part.toLowerCase()));

  const candidates = [
    { id: slugify(meaningfulHost), name: titleCase(meaningfulHost) },
    pathPart ? { id: slugify(pathPart), name: titleCase(pathPart) } : null,
    { id: slugify(`${meaningfulHost}-api`), name: `${titleCase(meaningfulHost)} API` },
    { id: 'custom', name: 'Custom Provider' },
  ].filter(Boolean);

  const used = new Set(existingIds);
  const seen = new Set();
  return candidates.map((candidate) => {
    let id = candidate.id;
    let suffix = 2;
    while (used.has(id) || seen.has(id)) id = `${candidate.id}-${suffix++}`;
    seen.add(id);
    return { ...candidate, id };
  });
}

export function uniqueProviderId(value, existingIds = []) {
  const base = slugify(value);
  const used = new Set(existingIds);
  let id = base;
  let suffix = 2;
  while (used.has(id)) id = `${base}-${suffix++}`;
  return id;
}
