# Архитектура Independent PiP

## Решение
Лёгкий модульный монолит по функциям с явными зависимостями и контрактами. DDD не применяется: пока нет сложных доменных правил, агрегатов или независимых bounded contexts. PDD не вводится как фреймворк; evidence-first цикл и критерии готовности описаны в [AGENTS.md](../AGENTS.md).

Никакой сборки, контейнера DI и внешних runtime-зависимостей. Worker загружает обычные локальные скрипты через `importScripts`; внедряемые в страницу скрипты работают в ISOLATED world. Каждый модуль изолирует внутреннее состояние в IIFE и отдаёт замороженный namespace/factory.

## Модули и направление зависимостей
- `protocol.js` — контракт сообщений, UUID-валидация, порядок инъекции. Не вызывает Chrome API.
- `background.js` — composition root: создаёт зависимости, регистрирует listeners, не содержит логику поиска/drag/UI.
- `background/windows.js` — владение PiP-окном, session bindings, последовательность жестов; не ищет видео.
- `background/discovery.js` — доступные вкладки, ограниченный по времени поиск, сортировка результатов; не запускает видео.
- `background/playback.js` — запуск PiP и явное открытие picker; зависит от window ownership и контракта инъекции.
- `background/messages.js` — единственный runtime router; зависит от discovery/playback/windows.
- `background/menus.js` — native action menu, зависит только от playback и Chrome API настроек.
- `pip-frame.js` — обнаружение отдельно доступных iframe и открытие/закрытие их нативного PiP. Document PiP остаётся только в верхнем документе.
- `media.js` — обход DOM/open shadow/same-origin iframe, допустимость видео, WeakMap UUID.
- `pip-view.js` — DOM/стили; `pip-drag.js` — жесты/очередь; `pip.js` — запуск, управление исходным видео и lifecycle окна.
- `pip-capture.js` — немое видеозеркало, смена дорожек при повторе и освобождение только своего захвата. Дорожки `MediaStream` страницы не останавливает.
- `pip-source-overlay.js` — опциональная накладка на исходном видео; не меняет DOM-узел и воспроизведение источника.
- `picker-client.js` — транспорт сообщений; `picker.js` — DOM, статусы, выбор пользователя.
- `local-video.js` — выбирает один `File` в picker, держит один Blob URL и запускает Document PiP из клика в том же документе. Только доверенная страница picker может передать worker снимок окон для привязки своего локального PiP.
- `settings.js` — нормализация/валидация настроек; `options.*` — форма редактирования.

Циклические зависимости запрещены. Chrome API передаётся worker-модулям явно. Единственный worker namespace для собранных возможностей — `IndependentPiPWorker`; внутренние Map и локальные handlers не становятся ambient globals.

## Потоки
1. Значок и хоткей по умолчанию запускают playback → синхронно начатый `executeScript` → media → pip. При готовом источнике запрос PiP не откладывается за `await` или `Promise.then`. При холодном старте неизвестный режим значка читается внутри уже запущенной инъекции; если жест к этому моменту истёк, открывается выбор.
2. При неоднозначном выборе `chrome.action.openPopup` использует временный popup только исходной вкладки. Worker запоминает этот override в `storage.session` до установки и снимает при завершении или следующем старте. Обычная вкладка остаётся запасным вариантом (в том числе до Chrome 127). Запрос доступа к сайтам и выбор локального файла работают в обычной вкладке.
3. Picker list → client → messages → discovery → определения injected modules + список media. Поиск не включает play/PiP. Результаты сгруппированы по вкладкам, текущая всегда первая. Диагностика отделяет найденное, но недоступное видео от непроверенных фреймов.
4. Picker select → немедленный sendMessage → messages → playback.openTab → конкретный UUID. Для видео из отдельного iframe также передаются `documentId` фрейма и верхнего документа; навигация не перенаправляет выбор на новый плеер. Устаревший выбор не закрывает рабочее окно.
5. Pointer drag → PiP requestAnimationFrame → latest-position coalescing → сериализованный worker windows → проверенное chrome.windows.update. Start/end — барьеры, release отправляет конечную позицию. Playback rate не меняется.

## Lifecycle и ошибки picker
MV3 worker может остановиться в любой момент. Глобальные переменные не считаются durable storage. Binding своего PiP — в storage.session; настройки — в storage.local; нет искусственного keepalive.

Поиск ведётся максимум шестью concurrent workers, до двух секунд на вкладку и с общим бюджетом шесть секунд. Текущая вкладка и audible-вкладки идут первыми. Недоступная/замороженная/закрытая вкладка не блокирует здоровые; неполный результат помечается `incomplete`. Таймаут не отменяет Chrome executeScript: поздний результат игнорируется, инъекция только определяет функции и не начинает playback.
Для iframe Chrome возвращает результаты инъекции одной пачкой. Если дочерний renderer не отвечает, могут быть потеряны результаты других iframe той же вкладки; результаты верхнего документа и других вкладок сохраняются, список помечается как частичный.

После закрытия message channel клиент один раз повторяет только list. После повторного сбоя показывает понятное восстановительное действие, а не сырой текст Chrome. Select/open/toggle не повторяются: ответ мог потеряться уже после выполнения команды. Каждый принятый router запрос завершается `{ok:true,...}` или `{ok:false,message}`; неизвестные и чужие сообщения возвращают false.

## Безопасность и неизменные ограничения
- Исходный video не отсоединяется, src не загружается во второй декодер, аудио остаётся у сайта. Mirror muted и содержит только video tracks. Cleanup закрывает только собственные ресурсы.
- Required: activeTab, scripting, storage, contextMenus. Меню добавляется только в контекст action, не на сайты. HTTP/HTTPS host access остаётся optional, с отдельным пользовательским согласием.
- Проверяются sender.id/URL, nonce/gesture/sequence, child-tab opener и принадлежность нового window. Нельзя двигать исходные/посторонние окна.
- Нет DRM/policy/opt-out bypass. Cross-origin iframe проверяется только после выдачи доступа к сайтам и в пределах разрешений Chrome; закрытый Shadow DOM недоступен. Document PiP требует верхнего документа и secure context; нативный режим не обещает custom controls/captions.
- Заголовки/стандартные VTT cues вставляются как текст. DOM-субтитры сайтов и VOT — отдельные будущие задачи.

## Доказательства
Node unit tests проверяют модульные контракты и ограничение повторов. Реальные Chrome integration tests проверяют video/PiP, жесты, lifecycle и остановку worker во время list; frozen renderer воспроизводится через CDP Page.setWebLifecycleState. Native menu registration и реальные эффекты callbacks проверяются отдельно от физического клика по меню Windows.

Точные версии, результаты и SHA-256 — в version-specific verification JSON. Headless не доказывает физическую плавность, меню Windows или global hotkey. Изолированный тестовый профиль не заменяет Reload установленного расширения в пользовательском Chrome.

Справка: [Document PiP](https://developer.chrome.com/docs/web-platform/document-picture-in-picture), [MV3 lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle), [contextMenus](https://developer.chrome.com/docs/extensions/reference/api/contextMenus).