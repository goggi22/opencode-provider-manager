# OpenCode Provider Manager

CLI-утилита для OpenCode V2: принимает Base URL и API key OpenAI-compatible API,
запрашивает `/models`, показывает найденные модели и добавляет выбранные в
`providers` конфигурации.

## Запуск

Нужен Node.js 18+ (рекомендуется актуальный Node.js с встроенным `fetch`). Из
этой директории:

```powershell
npm.cmd install
node bin/opencode-provider-manager.mjs
```

Без аргументов откроется меню с ASCII-шапкой: добавить провайдера, удалить,
посмотреть список или выйти. Меню остаётся открытым после просмотра списка;
таблица показывает номера, по которым можно выбрать провайдера для удаления.
Удаление показывает количество моделей,
предупреждает о найденных ссылках на этот provider и просит подтверждение.
Настройки конфига сохраняются, перед изменением создаётся `.bak`.

По умолчанию автоматически открывается глобальный конфиг:

```text
~/.config/opencode/opencode.jsonc
~/.config/opencode/opencode.json
```

Проектный конфиг можно выбрать флагом `--project`; точный файл — через `--config`:

```powershell
node bin/opencode-provider-manager.mjs --config "$HOME/.config/opencode/opencode.jsonc"
node bin/opencode-provider-manager.mjs --project
```

`--global` также явно выбирает глобальный конфиг.

## Что делает утилита

1. Разбирает JSON и JSONC, включая комментарии и trailing commas.
2. Запрашивает модели у `Base URL + /models`. Если Base URL не оканчивается
   на `/v1`, дополнительно пробует `/v1/models`.
3. Посылает ключ только в заголовке `Authorization: Bearer ...` и не печатает
   его в терминал.
4. Показывает варианты имени и ID провайдера на основе hostname и path.
5. Помечает уже существующие модели и предлагает только новые.
6. Создаёт V2-конфигурацию примерно такого вида:

```jsonc
{
  "providers": {
    "my-gateway": {
      "name": "My Gateway",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "https://gateway.example/v1",
        "apiKey": "{file:~/.config/opencode/provider-keys/my-gateway.key}"
      },
      "models": {
        "my-model": {
          "modelID": "my-model",
          "name": "My Model"
        }
      }
    }
  }
}
```

API key по умолчанию сохраняется отдельно в
`~/.config/opencode/provider-keys/<provider-id>.key`, а в конфиг записывается
`{file:...}`. Перед изменением существующего конфига создаётся `.bak`.
При обновлении JSONC заменяются только поля `providers` и `$schema`; остальные
параметры и комментарии сохраняются.

Если ключ уже задан в окружении, можно не создавать файл ключа:

```powershell
node bin/opencode-provider-manager.mjs --env MY_GATEWAY_API_KEY
```

Для запроса списка моделей всё равно введи API key; `--env` задаёт, откуда
OpenCode получит ключ при последующих вызовах модели.

## Неинтерактивный режим

Для автоматизации лучше не передавать ключ прямо в аргументе командной строки:

```powershell
Get-Content .\key.txt | node bin/opencode-provider-manager.mjs `
  --config "$HOME/.config/opencode/opencode.jsonc" `
  --base-url "https://gateway.example/v1" `
  --api-key-stdin `
  --provider-id gateway `
  --provider-name "Gateway" `
  --models all `
  --yes
```

Проверить результат без записи:

```powershell
node bin/opencode-provider-manager.mjs --dry-run
```

Доступные флаги перечислены через `--help`.

Быстро посмотреть список или удалить конкретный provider:

```powershell
node bin/opencode-provider-manager.mjs --list-providers
node bin/opencode-provider-manager.mjs --remove-provider old-gateway
node bin/opencode-provider-manager.mjs --remove-provider old-gateway --yes
```

При удалении файл API-ключа не удаляется автоматически. Если в конфиге есть
ссылки `model` на удаляемый provider, утилита покажет их перед подтверждением.

## Ограничения

Утилита работает с API, который отдаёт OpenAI-compatible список моделей в
формате `{ "data": [{ "id": "..." }] }` или совместимом формате `models`.
Для нестандартного способа авторизации нужно адаптировать заголовок в
`src/models.mjs`.

## Тесты

```powershell
npm.cmd test
```
