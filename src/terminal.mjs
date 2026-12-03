const colorEnabled = Boolean(process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== 'dumb');

export function paint(value, code) {
  if (!colorEnabled) return value;
  return `\u001b[${code}m${value}\u001b[0m`;
}

export function printBanner() {
  const lines = [
    '   ____                 ______          __',
    '  / __ \\____  ___  ____/ / __ \\___  ____/ /__',
    ' / / / / __ \\/ _ \\/ __  / /_/ / _ \\/ __  / _ \\',
    '/ /_/ / /_/ /  __/ /_/ / ____/  __/ /_/ /  __/',
    '\\____/ .___/\\___/\\__,_/_/    \\___/\\__,_/\\___/',
    '    /_/                 PROVIDER MANAGER',
  ];
  console.log(`\n${paint(lines.join('\n'), '36;1')}`);
  console.log(paint('  Поиск моделей  |  Добавление провайдеров  |  Очистка конфига\n', '90'));
}

export function printMenu() {
  console.log(paint('  +----------------------------------+', '90'));
  console.log(`  ${paint('1', '36;1')}  Добавить провайдера`);
  console.log(`  ${paint('2', '36;1')}  Удалить провайдера`);
  console.log(`  ${paint('3', '36;1')}  Список провайдеров`);
  console.log(`  ${paint('4', '36;1')}  Выход`);
  console.log(paint('  +----------------------------------+\n', '90'));
}

export function printProviderTable(providers) {
  const entries = Object.entries(providers ?? {});
  if (!entries.length) {
    console.log(paint('Провайдеры не настроены.', '90'));
    return;
  }

  const rows = entries.map(([id, provider]) => ({
    id,
    name: String(provider?.name ?? id),
    models: Object.keys(provider?.models ?? {}).length,
  }));
  const numberWidth = String(rows.length).length;
  const idWidth = Math.min(32, Math.max(8, ...rows.map((row) => row.id.length)));
  const nameWidth = Math.min(32, Math.max(8, ...rows.map((row) => row.name.length)));
  const idTitle = 'ID';
  const nameTitle = 'НАЗВАНИЕ';
  const modelTitle = 'МОДЕЛЕЙ';
  const header = `${'#'.padEnd(numberWidth)}  ${idTitle.padEnd(idWidth)}  ${nameTitle.padEnd(nameWidth)}  ${modelTitle}`;
  console.log(`\n${paint(header, '1')}`);
  console.log(paint(`${'-'.repeat(numberWidth)}  ${'-'.repeat(idWidth)}  ${'-'.repeat(nameWidth)}  ${'-'.repeat(modelTitle.length)}`, '90'));
  rows.forEach((row, index) => {
    console.log(`${String(index + 1).padEnd(numberWidth)}  ${row.id.slice(0, idWidth).padEnd(idWidth)}  ${row.name.slice(0, nameWidth).padEnd(nameWidth)}  ${row.models}`);
  });
  console.log('');
}
