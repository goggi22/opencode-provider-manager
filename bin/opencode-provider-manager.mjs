#!/usr/bin/env node

import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

import {
  defaultKeyFile,
  findConfig,
  readConfig,
  writeConfig,
  writeSecretFile,
} from '../src/config.mjs';
import { fetchModels, normalizeBaseUrl, rankModels } from '../src/models.mjs';
import { suggestProviderNames, uniqueProviderId } from '../src/naming.mjs';
import {
  addProviderToConfig,
  findProviderReferences,
  makeKeyReference,
  removeProviderFromConfig,
  selectNewModels,
} from '../src/provider.mjs';
import { paint, printBanner, printMenu, printProviderTable } from '../src/terminal.mjs';

const HELP = `
OpenCode Provider Manager

Интерактивное меню для обнаружения моделей, настройки и очистки OpenCode providers.

Запуск:
  node bin/opencode-provider-manager.mjs
  node bin/opencode-provider-manager.mjs --config ~/.config/opencode/opencode.jsonc

Опции:
  --config PATH          конфиг, который нужно изменить
  --global               использовать глобальный конфиг (режим по умолчанию)
  --project              использовать конфиг проекта вместо глобального
  --base-url URL         Base URL API (например https://host.example/v1)
  --api-key KEY          API key; для скриптов лучше --api-key-stdin
  --api-key-stdin        прочитать API key из stdin
  --provider-id ID       ID провайдера в ссылке provider/model
  --provider-name NAME   отображаемое имя провайдера
  --env NAME             использовать {env:NAME} вместо файла с ключом
  --key-file PATH        файл, в который сохранить ключ
  --models LIST          IDs через запятую или all
  --remove-provider ID   удалить провайдера из конфига
  --list-providers       показать настроенных провайдеров
  --yes                  пропускать вопросы и подтверждение удаления
  --dry-run              показать результат, не менять файлы
  --no-backup            не создавать .bak перед записью конфига
  --timeout MS           таймаут запроса списка моделей, по умолчанию 15000
  -h, --help             показать эту справку
`;

function parseArgs(argv) {
  const options = { timeout: 15_000 };
  const valueOptions = new Set([
    '--config', '--base-url', '--api-key', '--provider-id', '--provider-name', '--remove-provider',
    '--env', '--key-file', '--models', '--timeout',
  ]);

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--global') options.global = true;
    else if (argument === '--project') options.project = true;
    else if (argument === '--yes') options.yes = true;
    else if (argument === '--dry-run') options.dryRun = true;
    else if (argument === '--api-key-stdin') options.apiKeyStdin = true;
    else if (argument === '--list-providers') options.listProviders = true;
    else if (argument === '--no-backup') options.backup = false;
    else if (valueOptions.has(argument)) {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`для ${argument} нужно значение`);
      options[argument.slice(2).replaceAll('-', '')] = value;
      index += 1;
    } else {
      throw new Error(`неизвестная опция: ${argument}`);
    }
  }

  if (options.timeout) {
    options.timeout = Number(options.timeout);
    if (!Number.isInteger(options.timeout) || options.timeout < 100) {
      throw new Error('--timeout должен быть целым числом не меньше 100');
    }
  }
  if (options.global && options.project) throw new Error('--global и --project нельзя использовать вместе');
  return options;
}

function printHelp() {
  console.log(HELP.trim());
}

function askDefault(rl, question, defaultValue) {
  const suffix = defaultValue ? ` [${defaultValue}]` : '';
  return rl.question(`${question}${suffix}: `).then((answer) => answer.trim() || defaultValue || '');
}

async function readSecret(prompt) {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('для API key без --api-key нужен интерактивный терминал или --api-key-stdin');
  }

  return new Promise((resolveSecret, reject) => {
    let value = '';
    const onData = (chunk) => {
      const text = chunk.toString('utf8');
      for (const character of text) {
        if (character === '\u0003') {
          cleanup();
          reject(new Error('ввод отменён'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          output.write('\n');
          resolveSecret(value);
          return;
        }
        if (character === '\u0008' || character === '\u007f') {
          value = value.slice(0, -1);
        } else {
          value += character;
        }
      }
    };
    const cleanup = () => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
    };

    output.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

async function readApiKey(options) {
  if (options.apiKeyStdin) {
    const chunks = [];
    for await (const chunk of input) chunks.push(chunk);
    const key = Buffer.concat(chunks).toString('utf8').trim();
    if (!key) throw new Error('stdin не содержит API key');
    return key;
  }
  if (options.apikey) return options.apikey.trim();
  return (await readSecret('API key (ввод скрыт): ')).trim();
}

async function chooseProviderName(rl, suggestions, options) {
  if (options.providerid && options.providername) {
    return { id: options.providerid, name: options.providername };
  }

  console.log('\nВарианты имени провайдера:');
  suggestions.forEach((suggestion, index) => {
    console.log(`  ${index + 1}. ${suggestion.name}  (${suggestion.id})`);
  });

  if (options.yes) {
    const selected = suggestions[0];
    return {
      id: options.providerid || selected.id,
      name: options.providername || selected.name,
    };
  }

  const choice = await askDefault(rl, 'Номер варианта или свой ID', '1');
  const selected = suggestions[Number(choice) - 1];
  if (selected && /^\d+$/.test(choice)) {
    const displayName = await askDefault(rl, 'Отображаемое имя', selected.name);
    return { id: selected.id, name: displayName };
  }

  const id = uniqueProviderId(choice, []);
  const displayName = await askDefault(rl, 'Отображаемое имя', titleFromId(id));
  return { id, name: displayName };
}

function titleFromId(id) {
  return id.split('-').filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join(' ') || 'Custom Provider';
}

function printModels(models, existingModels) {
  console.log(`\nНайдено моделей: ${models.length}`);
  models.forEach((model, index) => {
    const status = Object.hasOwn(existingModels, model.id) ? 'уже есть' : 'новая';
    const context = model.context ? `, context ${model.context.toLocaleString('ru-RU')}` : '';
    console.log(`  ${index + 1}. ${model.id}${context} — ${status}`);
  });
}

async function chooseModels(rl, models, existingModels, options) {
  const newModels = selectNewModels(models, existingModels);
  if (!newModels.length) throw new Error('все найденные модели уже есть у этого провайдера');

  if (options.models === 'all' || options.yes) return newModels;
  if (options.models) {
    const requested = new Set(options.models.split(',').map((value) => value.trim()).filter(Boolean));
    const selected = newModels.filter((model) => requested.has(model.id));
    if (!selected.length) throw new Error('--models не совпал ни с одной новой моделью');
    return selected;
  }

  const defaultSelection = newModels.slice(0, Math.min(5, newModels.length));
  const defaultIndexes = defaultSelection.map((model) => models.indexOf(model) + 1).join(',');
  const answer = await askDefault(rl, 'Какие добавить (номера, all)', defaultIndexes);
  if (answer.toLowerCase() === 'all') return newModels;
  const indexes = new Set(answer.split(',').map((value) => Number(value.trim())).filter(Number.isInteger));
  const selected = models.filter((model, index) => indexes.has(index + 1) && !Object.hasOwn(existingModels, model.id));
  if (!selected.length) throw new Error('не выбрана ни одна новая модель');
  return selected;
}

function configForOutput(config) {
  return JSON.stringify(config, null, 2);
}

function hasAddOptions(options) {
  return Boolean(
    options.baseurl || options.apikey || options.apiKeyStdin || options.providerid ||
    options.providername || options.env || options.keyfile || options.models,
  );
}

async function chooseAction(options, prompt) {
  if (options.removeprovider) return 'remove';
  if (options.listProviders) return 'list';
  if (hasAddOptions(options)) return 'add';

  if (!input.isTTY) {
    throw new Error('для интерактивного меню нужен терминал; используй --help для командных флагов');
  }

  printMenu();
  const choice = (await prompt.rl.question('  Выбор [1]: ')).trim() || '1';
  const actions = { '1': 'add', '2': 'remove', '3': 'list', '4': 'exit' };
  if (!actions[choice]) throw new Error('выбери 1, 2, 3 или 4');
  return actions[choice];
}

async function getApiKey(options, prompt, suppliedKey) {
  if (suppliedKey) return suppliedKey;
  if (options.apikey) return options.apikey.trim();

  prompt.rl.close();
  try {
    return await readApiKey(options);
  } finally {
    prompt.rl = createInterface({ input, output });
  }
}

async function addProvider(options, loaded, prompt, suppliedKey) {
  const config = loaded.config;
  const existingProviders = config.providers && typeof config.providers === 'object'
    ? config.providers
    : {};
  const baseUrlInput = options.baseurl || await askDefault(prompt.rl, 'Base URL OpenAI-compatible API', '');
  const baseUrl = normalizeBaseUrl(baseUrlInput);
  const apiKey = await getApiKey(options, prompt, suppliedKey);
  const result = await fetchModels({ baseUrl, apiKey, timeout: options.timeout });
  const models = rankModels(result.models);
  const existingProviderIds = Object.keys(existingProviders);
  const suggestions = suggestProviderNames(baseUrl, existingProviderIds);
  const providerChoice = await chooseProviderName(prompt.rl, suggestions, options);
  const providerId = options.providerid || uniqueProviderId(providerChoice.id, existingProviderIds);
  const existing = existingProviders[providerId] ?? {};

  printModels(models, existing.models ?? {});
  const selectedModels = await chooseModels(prompt.rl, models, existing.models ?? {}, options);
  const keyFile = options.keyfile || defaultKeyFile(providerId, homedir());
  const keyReference = options.env ? `{env:${options.env}}` : makeKeyReference(keyFile);
  const resultConfig = addProviderToConfig(config, {
    providerId,
    displayName: providerChoice.name,
    baseUrl,
    keyReference,
    models: selectedModels,
  });

  console.log(`\nПровайдер: ${paint(resultConfig.providerId, '36;1')} (${providerChoice.name})`);
  console.log(`Моделей добавится: ${selectedModels.length}`);
  console.log(`Ключ: ${options.env ? `{env:${options.env}}` : keyReference}`);

  if (options.dryRun) {
    console.log('\nDry run — конфиг не изменён. Фрагмент providers:');
    console.log(configForOutput({ providers: { [resultConfig.providerId]: resultConfig.provider } }));
    return;
  }

  if (!options.env) writeSecretFile(keyFile, apiKey);
  writeConfig(loaded.path, resultConfig.config, { backup: options.backup !== false });
  loaded.config = resultConfig.config;
  loaded.exists = true;
  console.log(paint(`Готово: ${loaded.path}`, '32;1'));
  if (loaded.exists && options.backup !== false) console.log(`Бэкап: ${loaded.path}.bak`);
  if (!options.env) console.log(`Файл ключа: ${resolve(keyFile)}`);
  console.log(`Модели доступны как: ${resultConfig.providerId}/<model-id>`);
}

function providerEntries(config) {
  return config.providers && typeof config.providers === 'object' && !Array.isArray(config.providers)
    ? config.providers
    : {};
}

async function removeProvider(options, loaded, prompt) {
  const providers = providerEntries(loaded.config);
  const entries = Object.entries(providers);
  if (!entries.length) {
    if (options.removeprovider) throw new Error(`провайдер «${options.removeprovider}» не найден`);
    console.log(paint('Удалять нечего: в этом конфиге нет провайдеров.', '90'));
    return;
  }

  printProviderTable(providers);
  let providerId = options.removeprovider;
  if (!providerId) {
    const answer = (await prompt.rl.question('ID или номер провайдера для удаления: ')).trim();
    const index = /^\d+$/.test(answer) ? Number(answer) - 1 : -1;
    providerId = index >= 0 ? entries[index]?.[0] : answer;
  } else if (/^\d+$/.test(providerId)) {
    providerId = entries[Number(providerId) - 1]?.[0];
  }

  if (!providerId || !Object.hasOwn(providers, providerId)) {
    throw new Error('провайдер не найден; укажи ID или его номер из списка');
  }

  const removed = removeProviderFromConfig(loaded.config, providerId);
  const references = findProviderReferences(loaded.config, providerId);
  console.log(`\nК удалению: ${paint(providerId, '31;1')} — ${removed.removedModels.length} моделей`);
  if (references.length) {
    console.log(paint(`Есть ссылки на модели провайдера: ${references.join(', ')}`, '33'));
    console.log(paint('Они останутся в конфиге и после удаления могут перестать работать.', '33'));
  }

  if (!options.yes) {
    if (!input.isTTY) throw new Error('для удаления без терминала добавь --yes');
    const confirmation = (await prompt.rl.question('Удалить провайдера? [y/N]: ')).trim().toLowerCase();
    if (!['y', 'yes', 'д', 'да'].includes(confirmation)) {
      console.log(paint('Удаление отменено.', '90'));
      return;
    }
  }

  if (options.dryRun) {
    console.log('\nDry run — конфиг не изменён.');
    return;
  }

  writeConfig(loaded.path, removed.config, { backup: options.backup !== false });
  loaded.config = removed.config;
  loaded.exists = true;
  console.log(paint(`Удалён провайдер ${providerId}.`, '32;1'));
  if (loaded.exists && options.backup !== false) console.log(`Бэкап: ${loaded.path}.bak`);
  const apiKeyReference = removed.removedProvider?.settings?.apiKey;
  if (typeof apiKeyReference === 'string' && apiKeyReference.startsWith('{file:')) {
    console.log(paint('Файл API-ключа оставлен без изменений.', '90'));
  }
}

async function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    printHelp();
    return 0;
  }
  if (options.apiKeyStdin && (!options.baseurl || !options.yes)) {
    throw new Error('--api-key-stdin требует --base-url и --yes, чтобы stdin оставался только источником ключа');
  }

  let suppliedKey;
  if (options.apiKeyStdin) suppliedKey = await readApiKey(options);

  const configPath = options.config || findConfig({ global: !options.project });
  const loaded = readConfig(configPath);
  const prompt = { rl: createInterface({ input, output }) };
  printBanner();
  console.log(`  Конфиг: ${loaded.path}${loaded.exists ? '' : ' (будет создан)'}\n`);

  try {
    const interactive = !options.removeprovider && !options.listProviders && !hasAddOptions(options);
    while (true) {
      try {
        const action = await chooseAction(options, prompt);
        if (action === 'exit') return 0;
        if (action === 'add') await addProvider(options, loaded, prompt, suppliedKey);
        if (action === 'remove') await removeProvider(options, loaded, prompt);
        if (action === 'list') printProviderTable(providerEntries(loaded.config));
        if (!interactive) break;
      } catch (error) {
        if (!interactive) throw error;
        console.error(paint(`\nОшибка: ${error.message}`, '31'));
      }
    }
    return 0;
  } finally {
    prompt.rl?.close();
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`Ошибка: ${error.message}`);
  process.exitCode = 1;
});
