# Independent PiP 2.0.0 · Privacy practices / Анкета и модерация

Draft for the developer, not a signed certification. / Проект ответов, а не подписанная декларация. [Privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [User Data FAQ, §§ 3, 10, 14](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) · [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

**Privacy policy URL:** https://github.com/xtalia/independent-pip/blob/main/PRIVACY.md

## Single purpose / Единственная цель

Display and control a user-selected video or audio source in a floating Picture-in-Picture player while the user works in other windows.

Показывать выбранное видео или аудиоплеер в плавающем окне «Картинка в картинке» и управлять воспроизведением из этого окна.

## Permission justifications / Обоснования разрешений

| Permission | English | Русский |
|---|---|---|
| `activeTab` | Temporarily access the current tab after the user invokes the extension to identify and control its player without persistent access to all sites. | Временно получить доступ к активной вкладке по команде пользователя, чтобы найти плеер и управлять им без постоянного доступа ко всем сайтам. |
| `scripting` | Run packaged player discovery, PiP and control scripts in authorized tabs. Register packaged page-load scripts only on hosts explicitly enabled for Media Session, so site commands can be connected when registered. | Запускать встроенные скрипты поиска, показа PiP и управления на разрешённых страницах. Только на выбранных хостах подключать скрипты при загрузке страницы, чтобы получить команды Media Session в момент их регистрации сайтом. |
| `storage` | Save player preferences, language and enabled sites locally. Keep temporary tab/window bindings in session storage so controls survive service-worker suspension. | Локально хранить настройки плеера, язык и подключённые сайты. Сохранять связи окон и вкладок на время сеанса, чтобы управление работало после остановки фонового обработчика. |
| `contextMenus` | Add Settings, Choose a video and Pick a player on the page to the toolbar icon’s menu, not to web pages. Users can open the chooser without closing active PiP. | Добавить «Настройки», «Выбор видео» и «Выбрать плеер на странице» только в меню значка, не на страницы сайтов. Это позволяет открыть выбор, не закрывая PiP. |
| `favicon` (optional) | Look up site icons by page URL in Chrome’s favicon cache to distinguish media sources when the user requests cached icons. Not needed for playback or direct web icons. | По запросу показывать значки из кеша Chrome по адресу страницы, чтобы различать источники. Для воспроизведения и значков из сети разрешение не нужно. |
| `http://*/*`, `https://*/*` (optional hosts) | Only on request, find and select players across open HTTP and HTTPS tabs. Hosts are not known in advance; activeTab cannot cover background tabs. Separately, experimental Media Session requires access to the exact host chosen by the user (HTTPS; HTTP only for local development). Broad search access alone never enables page-load integration. | Только с согласия пользователя искать и выбирать плееры на открытых вкладках HTTP и HTTPS. Сайты заранее неизвестны, а activeTab не покрывает фоновые вкладки. Для экспериментальной Media Session отдельно нужен доступ к выбранному хосту (HTTPS; HTTP — только для локальной разработки). Общий доступ сам по себе не включает интеграцию при загрузке. |

**Remote code / Удалённый код: No / Нет.** All executable logic is packaged, including scripts running in the page’s main world. Optional images are displayed as images, not executed. / Вся логика, включая скрипты в контексте страницы, входит в пакет. Сетевые изображения отображаются, а не исполняются.

## Data usage / Использование данных

Disclose local handling too. Do not equate “no developer backend” with “no data handled”. Proposed answers below cover optional features as well as defaults. The publisher must compare the exact dashboard definitions with the final ZIP, including actual network requests, before signing.

Учитывать и локальную обработку. Отсутствие сервера разработчика не означает отсутствие работы с данными. Ответы включают необязательные функции. Перед подтверждением издатель сверяет определения в форме с итоговым ZIP и фактическими запросами.

| Category / Категория | Proposed answer / Предлагаемый ответ |
|---|---|
| Web history / История браузера | Yes / Да — URLs and titles of open tabs for source selection; saved opt-in host list. No history database or viewing log. / Адреса и заголовки открытых вкладок для выбора, список подключённых хостов. Нет доступа к базе истории или журнала просмотров. |
| Website content / Содержимое сайтов | Yes / Да — player elements, video frames, captions, track metadata and image URLs for display and control. / Элементы плеера, кадры, субтитры, сведения о треках и адреса изображений для показа и управления. |
| User activity / Действия пользователя | Yes / Да — player gestures, keyboard commands and playback changes processed locally to control PiP, not behavioral analytics. / Жесты в плеере, команды клавиатуры и изменения воспроизведения обрабатываются локально для управления, не для аналитики. |
| Location / Местоположение | Disclose IP under Location when the field includes IP addresses: optional image hosts see the request IP. No geolocation API or location profiling. / Указать IP в этой категории, если форма включает IP-адреса: при загрузке изображений их поставщик видит IP. Геолокация не запрашивается, местоположение не определяется. |
| Personally identifiable, health, financial/payment, authentication, personal communications / Личные идентификаторы, здоровье, финансы и платежи, аутентификация, переписка | No / Нет — no features request or extract these categories. No extension account or credential access. / Нет функций запроса или извлечения этих данных, учётной записи расширения или доступа к паролям. |

**Certifications / Подтверждения:** subject to developer verification, accept all three: no sale or transfer outside approved use cases; no use or transfer unrelated to the single purpose; no use or transfer to determine creditworthiness or for lending. / После проверки издателем подтвердить все три: нет продажи или передачи за пределами допустимых случаев; нет использования или передачи вне единственной цели; нет использования или передачи для оценки кредитоспособности или кредитования.

## Test instructions · English

No extension login, purchase or test credentials. Use desktop Chrome 116+. Open an ordinary HTTPS page with a playable HTML5 video, for example https://www.w3.org/2010/05/video/mediaevents.html . Start playback, click the toolbar icon and pause/resume from PiP. Repeat the icon action on the source tab to close. Alternatively right-click the icon → Choose a video → Open file → Choose file, select a short browser-compatible MP4 and click Open in PiP. Keep the chooser tab open.

In Settings change the language and theme. With two web video tabs open, use Choose a video to request other-tab search. Deny first: current-tab use remains available. Grant to list other sources, then revoke in Advanced. Web icons and cover art are off by default. To try experimental track controls, enable a specific HTTPS music host under Media Session, reload it and start a player offering next/previous handlers. Disable the site and reload. Site controls vary; no third-party login is needed for the core test.

## Инструкция для модератора · Русский

Регистрация, покупка и тестовые пароли не нужны. В настольном Chrome 116+ откройте обычную HTTPS-страницу с доступным HTML5-видео, например https://www.w3.org/2010/05/video/mediaevents.html . Запустите видео, нажмите значок расширения, поставьте видео на паузу в PiP и продолжите просмотр. На исходной вкладке снова нажмите значок, чтобы закрыть окно. Второй способ: правая кнопка на значке → «Выбор видео» → выберите короткий совместимый MP4 → откройте в PiP. Не закрывайте вкладку выбора.

Смените язык и тему в настройках. Откройте две вкладки с веб-видео и запросите поиск по другим вкладкам в окне выбора. Откажите: текущая вкладка остаётся доступной. Разрешите поиск, проверьте список, затем отзовите доступ в разделе «Дополнительно». Сетевые значки и обложки по умолчанию выключены. Для проверки экспериментальных команд подключите конкретный музыкальный HTTPS-сайт в Media Session, перезагрузите его, запустите плеер с командами перехода между треками. Отключите сайт и перезагрузите его. Доступные команды зависят от сайта; для основной проверки вход на сторонние сайты не нужен.
