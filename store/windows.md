# Independent PiP 2.0.0 · Windows manual checks / Ручная проверка в Windows

**Plan, not results.** Use a real Windows desktop, visible Chrome and a dedicated test profile with the extracted ZIP. Do not use personal sessions. For each case record Windows and Chrome versions, ZIP SHA-256, display scale, source type, steps, expected vs actual and pass/fail/blocked/not run. Never include private paths, URLs, accounts or media in public evidence.

**План, не результаты.** Нужны рабочий стол Windows, видимый Chrome и отдельный тестовый профиль с распакованным ZIP. Не использовать личные сеансы. Для каждого случая записать версии Windows и Chrome, SHA-256 архива, масштаб экрана, тип источника, шаги, ожидаемое и фактическое поведение, статус: пройдено / ошибка / заблокировано / не проверено. Не публиковать частные пути, ссылки, аккаунты или медиа.

## Setup / Подготовка

- [ ] Check `chrome://extensions` for version 2.0.0 and errors. Pin the icon, inspect `chrome://extensions/shortcuts` for conflicts. Check first-run guide, dismiss and reopen settings. / Проверить версию и ошибки, закрепить значок, проверить конфликты сочетаний. Закрыть вводную подсказку и снова открыть настройки.
- [ ] Switch through all ten languages and back to Auto. Check open settings, chooser and PiP for clipping or missing strings. Restart Chrome and check persisted choices. / Переключить все десять языков и вернуть автоматический выбор. Проверить обрезку и пропуски в открытых настройках, окне выбора и PiP. После перезапуска проверить сохранение выбора.

## Physical window / Поведение окна

- [ ] Play a short clip with recognizable sound. Toggle by icon and Alt+Shift+P from the source. Change tabs, Alt+Tab to Notepad, minimize and restore Chrome. PiP should remain visible over normal windows; check focus and typing. / Запустить короткий ролик со звуком. Открыть и закрыть PiP значком и Alt+Shift+P с исходной вкладки. Сменить вкладку, перейти в Блокнот, свернуть и восстановить Chrome. Проверить, что PiP виден поверх обычных окон и не мешает вводу.
- [ ] Drag the player, release outside it, resize from edges and corners. Repeat across monitors with different DPI if available, including a monitor to the left. Check hit targets, taskbar boundaries, no stuck drag and no movement of unrelated windows. / Перетащить окно, отпустить за его пределами, изменить размер за края и углы. Если возможно, повторить между мониторами с разным масштабом, включая левый. Проверить попадание по кнопкам, границы панели задач, отсутствие залипания и перемещения чужих окон.
- [ ] Try Standard, Winamp and Media Player Classic for music and video. Check button order, hidden controls, auto-hide, keyboard focus, speed settings and FPS limit in Settings at small and large sizes. / Проверить стандартную тему, Winamp и Media Player Classic для музыки и видео. В маленьком и большом окне проверить порядок, скрытие кнопок, автоскрытие, фокус клавиатуры, скорость и ограничение FPS в настройках.
- [ ] Return to source, close with the player and system buttons separately, then close the source itself. Check for duplicate sound, playback restarts, stale windows or controls affecting another tab. / Вернуться к источнику, по отдельности закрыть кнопкой плеера и системной кнопкой, затем закрыть сам источник. Проверить отсутствие двойного звука, перезапуска, зависших окон и команд на чужой вкладке.

## Sources / Источники

For **each** accessible source check launch, close, return, pause/resume, volume/mute, seek, speed, track controls where available and a single audio output. Note native fallback or unavailable controls separately. Login, region, DRM and network blocks are not passes. / **На каждом** доступном источнике проверить запуск, закрытие, возврат, паузу, громкость и отключение звука, перемотку, скорость, доступные команды треков и отсутствие двойного звука. Отдельно отметить стандартный PiP и недоступные команды. Авторизация, регион, DRM и сетевые ограничения не считаются успехом.

- [ ] YouTube — regular video, Shorts, live / обычное видео, Shorts, эфир.
- [ ] Yandex Music / Яндекс Музыка — track changes, artwork off/on, volume, return / смена трека, обложка до и после согласия, громкость, возврат.
- [ ] Twitch — live and replay / эфир и запись.
- [ ] Vimeo — playback controls / управление воспроизведением.
- [ ] VK Video / VK Видео — switch sources / смена источников.
- [ ] Rutube — playback / воспроизведение.
- [ ] Local MP4 with Chinese characters in its filename, plus an audio file. Try file selection, drag/drop, replacement, resize/reset and keeping the chooser open. No upload or file-system-wide permission. / Локальный MP4 с китайскими символами в имени и аудиофайл. Проверить выбор, перетаскивание, замену, размер и его сброс. Оставить вкладку выбора открытой. Проверить отсутствие отправки файла и запроса доступа ко всей файловой системе.

## Access and lifecycle / Доступ и завершение работы

- [ ] Deny other-tab search and cached icons, then grant separately. Check two tabs and multiple players, revoke in Advanced and retry. Current-tab playback must not require broad access. / Отказать в поиске по вкладкам и доступе к кешу значков, затем разрешить по отдельности. Проверить две вкладки и несколько плееров, отозвать права и повторить. Для текущей вкладки общий доступ не нужен.
- [ ] Compare network requests with web icons and covers off, then each enabled separately and disabled again. Distinguish site requests from extension image loads; check no extension telemetry, file uploads or downloaded code. / Сравнить запросы при выключенных сетевых значках и обложках, с каждой функцией отдельно и после отключения. Отличать запросы сайта от загрузок расширения. Проверить отсутствие телеметрии, отправки файлов и загрузки кода.
- [ ] Deny then enable Media Session on one supported HTTPS host. Reload it, compare an unrelated host, disable and reload. Check broad access alone does not enable site hooks. / Сначала отказать, затем подключить Media Session на одном совместимом HTTPS-хосте. Перезагрузить, сравнить с другим хостом, отключить и перезагрузить. Общий доступ сам по себе не должен включать интеграцию.
- [ ] Allow the service worker to stop with its inspector closed. Retry drag, return, chooser and close. Repeat ten cycles; inspect source listeners and capture tracks for cleanup, check for duplicate actions and extension errors. / Дождаться остановки фонового обработчика с закрытым инспектором. Повторить перетаскивание, возврат, выбор и закрытие. За десять циклов проверить удаление обработчиков, остановку дорожек захвата, отсутствие повторных действий и ошибок расширения.
