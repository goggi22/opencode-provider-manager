import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { applyEdits, modify, parse, printParseErrorCode } from 'jsonc-parser';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';

const CONFIG_SCHEMA = 'https://opencode.ai/config.json';

export function parseJsonc(source, filePath = 'opencode.jsonc') {
  const errors = [];
  const value = parse(source, errors, { allowTrailingComma: true, disallowComments: false });
  if (errors.length) {
    const first = errors[0];
    throw new Error(`не удалось разобрать ${filePath}: ${printParseErrorCode(first.error)} (позиция ${first.offset})`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`не удалось разобрать ${filePath}: корень конфигурации должен быть JSON-объектом`);
  }
  return value;
}

export function readConfig(filePath) {
  const absolutePath = resolve(filePath);
  if (!existsSync(absolutePath)) {
    return {
      path: absolutePath,
      config: { $schema: CONFIG_SCHEMA },
      exists: false,
    };
  }

  return {
    path: absolutePath,
    config: parseJsonc(readFileSync(absolutePath, 'utf8'), absolutePath),
    exists: true,
  };
}

export function findConfigCandidates({ cwd = process.cwd(), home = homedir() } = {}) {
  const directories = [];
  let directory = resolve(cwd);
  while (true) {
    directories.push(directory);
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  const projectCandidates = [
    ...directories.map((item) => join(item, '.opencode', 'opencode.jsonc')),
    ...directories.map((item) => join(item, '.opencode', 'opencode.json')),
    ...directories.map((item) => join(item, 'opencode.jsonc')),
    ...directories.map((item) => join(item, 'opencode.json')),
  ];
  const configHome = process.env.XDG_CONFIG_HOME || join(home, '.config');
  const globalCandidates = [
    join(configHome, 'opencode', 'opencode.jsonc'),
    join(configHome, 'opencode', 'opencode.json'),
  ];

  return { projectCandidates, globalCandidates };
}

export function findConfig({ cwd = process.cwd(), home = homedir(), global = false } = {}) {
  const candidates = findConfigCandidates({ cwd, home });
  const ordered = global
    ? candidates.globalCandidates
    : [...candidates.projectCandidates, ...candidates.globalCandidates];
  return ordered.find((filePath) => existsSync(filePath)) ?? ordered[0];
}

export function writeConfig(filePath, config, { backup = true } = {}) {
  const absolutePath = resolve(filePath);
  mkdirSync(dirname(absolutePath), { recursive: true });

  if (backup && existsSync(absolutePath)) {
    copyFileSync(absolutePath, `${absolutePath}.bak`);
  }

  const temporaryPath = `${absolutePath}.tmp-${process.pid}`;
  let content;
  if (existsSync(absolutePath)) {
    content = readFileSync(absolutePath, 'utf8');
    const original = parseJsonc(content, absolutePath);
    const formattingOptions = {
      insertSpaces: true,
      tabSize: 2,
      eol: content.includes('\r\n') ? '\r\n' : '\n',
    };

    if (config.$schema && config.$schema !== original.$schema) {
      content = applyEdits(content, modify(content, ['$schema'], config.$schema, { formattingOptions }));
    }
    content = applyEdits(content, modify(content, ['providers'], config.providers, { formattingOptions }));
  } else {
    content = `${JSON.stringify(config, null, 2)}\n`;
  }
  writeFileSync(temporaryPath, content, 'utf8');
  renameSync(temporaryPath, absolutePath);
}

export function writeSecretFile(filePath, secret) {
  const absolutePath = resolve(filePath);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, `${secret.trim()}\n`, { encoding: 'utf8', mode: 0o600 });
  if (process.platform !== 'win32') chmodSync(absolutePath, 0o600);
  return absolutePath;
}

export function defaultKeyFile(providerId, home = homedir()) {
  const configHome = process.env.XDG_CONFIG_HOME || join(home, '.config');
  return join(configHome, 'opencode', 'provider-keys', `${providerId}.key`);
}

export function configKeyReference(keyFile) {
  const absolutePath = resolve(keyFile);
  const home = resolve(homedir());
  const relativePath = relative(home, absolutePath);
  if (relativePath === '' || (relativePath !== '..' && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath))) {
    const suffix = relativePath ? `/${relativePath.replaceAll('\\', '/')}` : '';
    return `{file:~${suffix}}`;
  }
  return `{file:${absolutePath.replaceAll('\\', '/')}}`;
}
