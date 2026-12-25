# Политика конфиденциальности Finbase

Обновлено 25 декабря 2026 года. Для расширения Finbase с версии 1.9.0. [English](#finbase-privacy-policy)

Finbase помогает вести личный бюджет. Вы выбираете источники и сервер Finbase на базе PocketBase. Это независимое расширение. Разработчик расширения не получает отдельной копии финансовых данных. Демоотчёт использует вымышленные записи и работает локально без входа и запросов к банкам.

## Что обрабатывает расширение

- **Вход в Finbase.** Расширение использует адрес вашего сервера, токен доступа, идентификатор пользователя и отображаемое имя или email. При входе через OIDC данные для входа обрабатывают ваш сервер и настроенный на нём провайдер идентификации. Проверяйте адрес сервера, прежде чем войти или применить личный токен.
- **Доступ к источникам.** Вы сами открываете карточку банка или магазина. Finbase объясняет назначение доступа и запрашивает разрешение Chrome при нажатии кнопки. Расширение не читает адрес активной вкладки и историю просмотров. Оно использует сеанс входа на выбранном сайте. Для Т-Банка и Жизньмарта расширение читает идентификатор сеанса или авторизации и использует его для запросов к соответствующему сервису. Для Яндекс Банка из логина вычисляется постоянный идентификатор счёта. Он позволяет сопоставлять записи и не гарантирует анонимности. Cookies источников и исходный логин не отправляются на сервер Finbase.
- **Банки.** После разрешения Finbase читает сведения о счетах, чтобы показать их список. При запуске синхронизации или экспорта оно запрашивает историю операций. Банк может вернуть данные по нескольким счетам. Ответы могут содержать номера счетов, сведения о картах, получателях, магазинах и назначении платежа. Расширение сопоставляет операции со счетами и применяет фильтры в браузере. Для определения идентификаторов запросов Яндекс Банка расширение читает текст файлов сайта и его CDN. Код из этих файлов не исполняется.
- **Синхронизация.** По отдельной команде на выбранный сервер передаются записи по отмеченным счетам. В них могут быть названия, ваши подписи, идентификаторы, даты, суммы, валюты, сведения о балансе, ставке и лимите, описания, контрагенты и комментарии к платежам. Текстовые поля могут содержать персональные данные. На сервере также хранятся импортированные вами записи, созданные категории, метки, правила, переводы и контрольные остатки. Они нужны для учёта, сверки и отчётов.
- **Покупки.** При скачивании истории Finbase получает сведения о заказах. Ответ магазина может содержать адрес доставки. Расширение сохраняет в локальный файл только источник, дату, наименование, количество и стоимость. История заказов не передаётся на сервер Finbase.

## Кому доступны данные

Сервер и его администратор определяют доступ к общей базе, сроки хранения и резервное копирование. Пользователи одной базы могут видеть записи друг друга. Выбирайте только сервер, которому доверяете. Для удалённых серверов требуется HTTPS. Для локальной установки доступны HTTP на localhost и 127.0.0.1. При обновлении курсов сервер может запрашивать открытые данные Банка России по дате и валюте без отправки счетов и операций.

Сайты источников, их поставщики статических файлов, ваш сервер и провайдер входа при обращении получают обычные сетевые данные, включая IP-адрес. При открытии внешних ссылок действуют правила соответствующих сайтов. Расширение не отправляет отдельную телеметрию разработчику.

Использование данных ограничено функциями учёта личных финансов. Finbase не продаёт данные и не использует их для рекламы, кредитного скоринга или выдачи займов. Разработчик не просматривает личные записи. Если вы сами сообщаете сведения для поддержки, они используются только для разбора обращения. Finbase соблюдает [требования Chrome Web Store к пользовательским данным](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), включая Limited Use.

## Хранение и удаление

- Адрес сервера, выбранная тема, параметры импорта и необязательное имя для подписей хранятся в профиле Chrome до изменения или удаления расширения. Фильтры отчётов и идентификаторы записей могут отражаться в адресах внутренних страниц Finbase.
- Токен и имя для входа хранятся в памяти сеанса Chrome. Кнопка «Выйти», смена сервера и завершение сеанса браузера удаляют их из расширения. Для отзыва уже выданного токена обратитесь к администратору сервера. Настройки синхронизации передаются между окнами через память сеанса. Запрос можно использовать один раз в течение минуты. Неиспользованные данные очищаются при завершении сеанса.
- Чтобы отключить источник, откройте его в Finbase и нажмите «Отозвать доступ к источнику» или измените разрешения в Chrome. Выход из банка или магазина выполняется на его сайте.
- Удалите серверные записи через Finbase или обратитесь к администратору, в том числе по поводу резервных копий. Удаление расширения само по себе не удаляет базу и скачанные файлы. Настройки в JSON содержат предпочтения и необязательную подпись. Экспорт операций и покупок содержит личные данные. Храните выгрузки в защищённом месте и удаляйте их самостоятельно.

**Версии до 1.9.0** могли определять источник по адресу активной вкладки, хранить токен в постоянном хранилище, включать его в экспорт настроек и запрашивать сведения о релизах на GitHub. В новой версии старые локальные данные входа удаляются при первом запуске. Проверьте ранее сохранённые файлы и отзовите доступ, если токен стал доступен другим.

По общим вопросам можно [написать разработчику](https://github.com/maintainer64/finbase/issues). Обращения публичны. Не публикуйте токены, cookies, выписки или персональные данные.

# Finbase Privacy Policy

Updated December 25, 2026. Applies to the independent Finbase Chrome extension starting with version 1.9.0.

Finbase helps you keep a personal budget. You choose your sources and your PocketBase-backed Finbase server. The offline demo uses fictional records. It requires no login, server or bank access.

## Collection, purpose and sharing

- Finbase uses your server URL, user ID, display name or email and access token to sign in and access records. Your server and its identity provider handle optional OIDC sign-in.
- You select a source and grant site access in Chrome. Finbase does not read the active tab URL or browsing history. It uses your signed-in browser session. For T-Bank and LifeMart it reads session or authorization identifiers to access that service. It derives a stable, pseudonymous account identifier from your Yandex login for matching imports. Source cookies and the original login are not sent to Finbase. Yandex Bank site and CDN files are read as text to locate request identifiers. Remote code is never executed.
- Granting access to a bank starts account discovery. Sync or export reads transaction history. A bank response can include multiple accounts, card and account numbers, counterparties, merchants and payment details. The extension matches and filters records locally. On your sync command, it sends selected account and transaction records to your configured server. Fields include names, labels, identifiers, dates, amounts, currencies, balance or credit information, payment descriptions, counterparties and comments, which can contain personal information. The server also stores records you import or create, categories, tags, rules, transfer links and balance checkpoints for bookkeeping and reports.
- On a purchase download, store responses can include delivery addresses. Only the source, item, date, quantity and price are exported locally. Store orders are not uploaded to Finbase.
- Use a trusted server. Its administrator controls access, retention and backups. Other users of a shared database may see your records. Remote servers require HTTPS. Localhost and 127.0.0.1 also support HTTP. The backend can request public Bank of Russia rates by date and currency without sending financial records. Network services receive ordinary connection data including your IP address. External links open under the destination site's policies.
- The extension developer receives no separate copy of your records or analytics and does not inspect your personal records. Information you voluntarily submit for support is used to handle your request. Finbase uses data solely for user-facing personal finance features. It does not sell data or use it for ads, credit scoring or lending. Finbase complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

## Retention, deletion and contact

Chrome retains preferences, your optional label and server URL until changed or uninstalled. Internal report URLs may include filters and record IDs. Sign out, change servers or end the browser session to clear the token and display name from extension memory. Ask your server administrator to invalidate a previously issued token. Sync windows use a single-use session handoff valid for one minute. Unused entries expire from memory at session end. Revoke a source from its Finbase screen or Chrome's extension settings. Sign out of source sites separately.

Delete records in Finbase or ask your administrator about erasure and backups. Uninstalling clears extension storage. Server records and downloads remain until separately deleted. Settings exports include preferences and the optional label. Protect and delete financial exports yourself.

Earlier versions could use the active tab URL, persist credentials, include tokens in settings exports and check GitHub for updates. Version 1.9.0 removes old stored credentials on first launch. Review old downloads and revoke any exposed tokens.

[Contact the developer](https://github.com/maintainer64/finbase/issues) for general questions. Issues are public. Never include credentials, financial records or personal information.
