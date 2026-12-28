# Independent PiP — Privacy policy / Политика конфиденциальности

Version 2.0.0 · 2026-12-28 · [Русский](#ru)

Independent PiP displays and controls media in a floating window. It is free, with no account, ads, analytics or tracking. The extension sends no data to the developer. It does not sell data, use it for advertising or credit decisions, or transfer it for purposes unrelated to playback. All extension code ships with the extension.

## What the extension uses

- When you invoke the extension, it looks for media on the current page. It uses tab addresses and titles, player elements and controls, media frames, available captions, track details and playback state to identify sources, display media and carry out your commands. Website playback and sound remain with the source player. The extension does not record your media or maintain a viewing history.
- If you allow search across HTTP and HTTPS tabs, the chooser can check addresses, titles and players in other open web tabs, including tabs you are not viewing. This is not access to Chrome’s history database. You can use the current tab without granting this access.
- Experimental Media Session controls are off by default. For each host you enable, packaged scripts run at page load to connect the floating player to the site’s media commands. This covers the whole host, not its subdomains. Granting broad search access does not itself enable this integration.
- When you select or drop a local file, the chooser uses its name and plays the file locally. It does not upload the file or scan your folders.

## Connections and choices

Websites continue to handle playback and commands under their own policies. Chrome’s cached site icons require separate optional permission; the extension looks them up by page address in Chrome. Loading icons from websites and loading music covers are separate choices, both off by default. If enabled, Chrome may request an image directly from the site or its image provider. The recipient can see your IP address, the requested image URL (which may identify the site or track) and normal request information, potentially including cookies subject to browser policy. The provider controls its own logs and retention. These requests do not go through the developer.

## Storage and removal

Settings, language and enabled site patterns remain in the local Chrome profile until changed or removed. Temporary tab and window identifiers and connection tokens are kept in memory or Chrome session storage, not synced by the extension. Closing the player and source releases playback resources; restarting Chrome clears session storage.

In Settings → Advanced, turn off web images, disable individual Media Session sites or revoke optional permissions. Disabling an integration is separate from revoking site access. Revoking broad access can also disconnect sites relying on it. Reload affected tabs to clear already loaded scripts. You can also manage site access in Chrome’s extension details. Uninstalling clears the extension’s own local storage, not your files, browser cache or third-party logs.

Independent PiP’s use and transfer of information received from Google APIs adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

Questions: [project issues](https://github.com/xtalia/independent-pip/issues). Posts are public; do not include personal details, private links, files or credentials. GitHub handles information you choose to post under its own policy.

<a id="ru"></a>

## Политика конфиденциальности Independent PiP

Версия 2.0.0 · 28 декабря 2026 года

Independent PiP показывает видео и позволяет управлять воспроизведением в плавающем окне. Расширение бесплатно, без регистрации, рекламы, аналитики и отслеживания. Оно не отправляет данные разработчику, не продаёт их, не использует для рекламы или оценки кредитоспособности и не передаёт для целей, не связанных с воспроизведением. Весь код входит в состав расширения.

### Какие данные нужны и зачем

- При вызове расширения оно ищет плееры на текущей странице. Адреса и заголовки вкладок, элементы плеера, кадры, доступные субтитры, сведения о треках и состояние воспроизведения нужны для выбора источника, показа медиаконтента и выполнения команд. За воспроизведение и звук на сайте отвечает исходный плеер. Расширение не записывает медиаконтент и не ведёт историю просмотров.
- Если разрешить поиск по вкладкам HTTP и HTTPS, окно выбора сможет проверять адреса, заголовки и плееры других открытых веб-вкладок, в том числе фоновых. Расширение не обращается к базе истории Chrome. Для текущей вкладки это разрешение не нужно.
- Экспериментальное управление через Media Session по умолчанию выключено. На каждом указанном вами хосте при загрузке страницы запускаются встроенные скрипты, которые связывают плавающее окно с командами плеера сайта. Настройка действует на весь хост, но не на его поддомены. Разрешение на поиск по вкладкам само по себе эту функцию не включает.
- При выборе или перетаскивании локального файла расширение использует его имя и воспроизводит файл на устройстве. Оно не загружает файл на сервер и не просматривает папки.

### Сетевые запросы

Сайты по-прежнему обрабатывают воспроизведение и команды по своим правилам. Для значков из кеша Chrome нужно отдельное разрешение: расширение запрашивает значок у браузера по адресу страницы. Загрузка значков с сайтов и музыкальных обложек из сети включается отдельно. Обе функции по умолчанию выключены. Если их включить, Chrome может запросить изображение напрямую у сайта или поставщика изображений. Получатель видит IP-адрес, адрес изображения (по нему иногда можно определить сайт или трек) и обычные данные запроса, включая файлы cookie, если это разрешает браузер. Срок хранения журналов определяет получатель. Запросы не проходят через разработчика.

### Хранение и удаление

Настройки, язык и список подключённых сайтов остаются в локальном профиле Chrome до изменения или удаления. Временные идентификаторы вкладок и окон и токены соединения находятся в памяти или хранилище сеанса Chrome. Расширение их не синхронизирует. Закрытие плеера и источника освобождает ресурсы воспроизведения. Перезапуск Chrome очищает хранилище сеанса.

В разделе «Настройки» → «Дополнительно» можно отключить сетевые изображения, выключить Media Session для отдельного сайта и отозвать необязательные разрешения. Отключение интеграции и отзыв доступа к сайту — разные действия. Отзыв общего доступа может отключить и сайты, которым он был нужен. Перезагрузите открытые страницы, чтобы убрать уже загруженные скрипты. Управлять доступом к сайтам можно также в сведениях о расширении в Chrome. При удалении расширения очищается его локальное хранилище, но не ваши файлы, кеш браузера или журналы сторонних сервисов.

Использование и передача информации из API Google соответствуют [правилам Chrome Web Store в отношении пользовательских данных](https://developer.chrome.com/docs/webstore/program-policies/policies), включая [требования об ограниченном использовании](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

Вопросы: [обращения в проекте](https://github.com/xtalia/independent-pip/issues). Обращения публичны. Не публикуйте личные данные, закрытые ссылки, файлы и пароли. Данные, которые вы решите опубликовать, обрабатывает GitHub по своим правилам.
