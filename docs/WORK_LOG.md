# BROKE — журнал разработки

## 2026-11-17 / подготовка рабочей части

Запрос: записать последовательные указания для разработки, выполнять техчеки и вести журнал; начать реализацию.

Аудит: сайт уже обнаруживает доступные браузеру устройства, но не имеет проверенных аппаратных драйверов. 3D и исправление единиц мыши сохраняем. Первым этапом выбраны реальные проверки ввода страницы и сведения о возможностях, без фиктивного управления оборудованием.

Созданы AGENTS.md и DEVELOPMENT_PLAN.md. Реализация этапа 1 начата; результаты проверок будут добавлены по факту.

Первичные источники проверены 2026-11-17:

- https://www.w3.org/TR/uievents/ — keyboard code/repeat, события мыши и колеса.
- https://developer.chrome.com/docs/capabilities/hid — разрешения и ограничения WebHID, необходимость device-specific reports.

## 2026-11-17 / этап 1 завершён

Реализовано:

- `src/components/controls/InputCheck.tsx`: реальный ввод страницы, счётчики левой/средней/правой кнопки, направление колеса, одновременно удерживаемые KeyboardEvent.code, счётчик без autorepeat. Явный запуск/остановка/сброс, остановка по blur/visibility/Escape, cleanup слушателей. Нет глобального перехвата клавиш или хранения ввода. Tab и системные сочетания остаются доступными.
- `src/components/controls/DeviceDetails.tsx`: раскрываемые сведения выбранного устройства и фактические capabilities с причинами недоступности.
- `src/app/App.tsx`, `src/styles/globals.css`: интеграция без новых вкладок; сохранены 3D и минималистичный стиль.
- `src/services/browser.ts`: исправлено прежнее имя GearFlow в объяснении ограничения.
- `tests/input-check.test.tsx`, `tests/e2e/input-check.spec.ts`: новые проверки input lifecycle и браузерного ввода.
- `README.md`, `AGENTS.md`, `docs/DEVELOPMENT_PLAN.md`, этот журнал: правила продолжения и текущие ограничения.

Техчеки и результаты:

1. Первый `npm run build` выявил TS2339: React KeyboardEvent не предоставляет isComposing напрямую. Исправлено на nativeEvent.isComposing.
2. `npm run check` — TypeScript и production build PASS; Vitest: 4 файла, 28 тестов PASS. Сохраняется предупреждение Vite о большом lazy Three.js chunk (около 1.07 MB до gzip); новых зависимостей нет.
3. `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e` — 5/5 PASS (1.8 мин): новый input check, все 3D переходы, обратная навигация, отсутствие zoom, привязка моделей при прокрутке, адаптивность.
4. Визуально просмотрен `outputs/broke-input-check-mobile.png`: 390px, 3D/контролы в границах страницы, подписи/фокус/кнопки читаемы.
5. Первый `npm run format:check` выявил форматирование ранее дополненного SPATIAL_DEVICE_CONTROL.md. Исправлено Prettier; повторная проверка PASS.

Ограничения: Playwright проверяет браузерные события, а не физическую электронику конкретной модели. Привязать DOM-ввод к выбранному HID-устройству нельзя; это явно написано в интерфейсе. Аппаратные DPI/RGB/remapping по-прежнему не реализованы. Ввод и идентификаторы пользователей в журнал не записываются. Проверка звука ещё не реализована.

Следующий шаг: этап 2 — ограниченный по времени L/R тест звука с явным запуском/остановкой и громкостью только внутри сайта, затем проверки audio lifecycle и доступных API выбора выхода.

## 2026-11-17 / этап 2 — аудиопроверка

Реализованы `src/services/audioCheck.ts` и `src/components/controls/AudioCheck.tsx`; подключены в `src/app/App.tsx`, стили в `src/styles/globals.css`, описание в README.

- Стереобуфер 440 Hz, 1.2 секунды, огибающая 40 ms, сигнал только в выбранном канале. Максимальная цифровая амплитуда после gain 0.1, начальная громкость 20% этого диапазона. Это не измерение акустической громкости и не системная регулировка.
- Явный запуск L/R, ручной Stop, конечный буфер, дополнительный wall-clock предел 1.8 сек; закрытие context и disconnect при остановке/уходе/blur/скрытии документа. Pending resume не возобновляет звук после Stop; timeout запуска 4 секунды.
- Выбор выхода через selectAudioOutput только по клику и только при совместной поддержке AudioContext.setSinkId. Ошибка маршрутизации не переключает звук молча на другой выход. По умолчанию явно показан System default. Микрофон не запрашивается. Выбор в общем информационном списке не притворяется маршрутизацией звука.
- Отмена выбора сохраняет прежний выход, devicechange останавливает тест и сбрасывает выход с пояснением; возврат к default доступен после выбора.

Новые проверки: `tests/audio-check.test.ts`, `tests/audio-ui.test.tsx`, `tests/e2e/audio-check.spec.ts`. Уточнён селектор статуса в `tests/app.test.tsx`: у аудиотеста появился собственный live status.

Промежуточные техчеки:

- TypeScript сначала выявил отсутствующий в lib.dom тип экспериментального setSinkId. Добавлен узкий optional-контракт и runtime feature detection.
- Затем выявлен импорт browser URL /src/... в TypeScript теста. Использован динамический URL внутри page.evaluate; production-код не затронут.
- `npm run check`: build/TypeScript PASS, 35/35 тестов в 6 файлах PASS. Сохраняется прежнее предупреждение о размере lazy Three.js chunk. Зависимости не добавлены.
- Целевой `npm run test:e2e -- tests/e2e/audio-check.spec.ts` с локальным PLAYWRIGHT_BROWSERS_PATH: 2/2 PASS. Используется реальный AudioContext и реальный AudioBuffer; проверены нулевая энергия противоположного канала, автоматическое закрытие, ручная остановка, навигация и отсутствие автозапуска.
- Визуально просмотрен outputs/broke-audio-check-mobile.png, 390px: регулятор и кнопки помещаются, текст и статус читаемы.

Первичные документы: https://www.w3.org/TR/webaudio/ , https://www.w3.org/TR/audio-output/ , https://developer.chrome.com/blog/audiocontext-setsinkid . Проверены 2026-11-17.

Ограничения: слуховое воспроизведение в физических наушниках не проверялось. В тестовом Chromium выбор выхода недоступен — проверен default; отказ и сохранение выбора покрыты UI mocks, маршрутизация и её отказ — service mocks. Не заявлять физическую проверку конкретного устройства или реального диалога разрешений. Safari/Firefox не проверены.

## 2026-11-18 / продолжение этапов 2–3 и границы 3D

Запрос: продолжить незавершённую работу и дать моделям больше места по краям, чтобы раскрытые детали не обрезались. Затем пользователь назвал Keychron K3 Pro и «lamzu atlantis maya x 8k» для следующей аппаратной интеграции.

Реализация:

- `src/components/lab/model.ts`: границы реальной геометрии при максимальном автоматическом раскрытии; расчёт расстояния камеры по проекции углов bounds с запасом и учётом наклона. Для конфигурации используется охватывающая сфера, оставляющая место для вращения.
- `src/components/lab/DeviceViewer.tsx`: вместо фиксированного кадра собранной модели — рассчитанный кадр раскрытой; дополнительная перерисовка после canvas/viewport resize в demand-режиме. Ручной zoom не включён.
- `tests/models.test.ts`: проверяется проекция границ раскрытой геометрии всех оригинальных и compressed моделей при трёх aspect ratios; сохраняется проверка единиц и обратимости.
- `src/services/preferences.ts`: схема `broke.preferences.v1`, только audioTestVolume, валидация версии/диапазона, восстановление default 20 при ошибке чтения, сообщения об отказе сохранения, удаление только собственного ключа при сбросе.
- `src/components/controls/AudioCheck.tsx`: загрузка и сохранение громкости тестового звука, Reset volume, сообщения при отказе storage. ID устройств/выходов и ввод не сохраняются.
- `tests/preferences.test.ts`, `tests/e2e/preferences.spec.ts`: сохранение/reload/reset/corruption, denied storage, отсутствие влияния на чужие ключи.
- `src/styles/globals.css`: результаты тестов и screenshots явно исключены из Tailwind source scanning. Источник синтаксиса: https://tailwindcss.com/docs/detecting-classes-in-source-files .
- README, BROWSER_APIS, DEVELOPMENT_PLAN и HARDWARE_SUPPORT обновлены. В последнем записаны официальные источники и реальные ограничения Keychron/LAMZU; драйверы ещё не заявлены работающими.

Проверки:

- Финальный `npm run check`: TypeScript/build PASS, 38/38 тестов в 7 файлах PASS. Предупреждение размера lazy Three.js chunk сохраняется; новых библиотек нет.
- Полный dev E2E: 7/8 PASS; lab identity проверка после возврата была нестабильной. Отдельный повтор прошёл; дополнительные прогоны снова воспроизводили проблему. В логе dev обнаружено обновление CSS. Не считать причину полностью установленной только по этому совпадению.
- В полном прогоне подтвердились sound check (2), input check, preferences, opening без zoom, scroll и site navigation. Устаревший запрет любых slider в site.spec.ts заменён на проверку единственного настоящего Test volume для headphones.
- Целевой прогон lab/opening/scroll после расчёта проекции: 3/3 PASS. После дополнительного redraw начат отдельный production regression без HMR (результат ниже).
- Визуально просмотрены desktop hover и мобильный первый кадр на 552px. Проверка выявила кадр обрезания после изменения viewport, добавлен отложенный redraw; в документации это не скрывается.
- `npm run format:check`: PASS до финального дополнения журнала; изменённые документы форматируются отдельно.

Следующая аппаратная часть: Keychron K3 Pro, проверка варианта/VID/PID/raw HID и чтение протокола. Для LAMZU рабочая цель MAYA X 8K; Atlantis не считать эквивалентом. Формат команд LAMZU в просмотренных официальных источниках не найден. Реальная проверка на оборудовании, слуховой тест и Safari/Firefox не проводились.

Дополнительные результаты этой итерации:

- Production-проверка отделила dev/HMR от поведения приложения: lab и scroll прошли, opening выявил небольшой остаток раскрытия после возврата (0.0001627 вместо 0).
- Причина остатка: положение неподвижного указателя не пересчитывалось после изменения размеров/позиции Canvas. В DeviceViewer сохранён последний PointerEvent и повторно вычисляется proximity при resize/scroll; при уходе указателя он очищается. Это исправление также предотвращает неверную реакцию модели при прокрутке.
- Повторный `npm run check` после исправления: build PASS, 38/38 PASS. Итоговый production-прогон записывается ниже.

Финал: `PLAYWRIGHT_BROWSERS_PATH=… npm run test:e2e -- --config outputs/verification.config.ts tests/e2e/lab.spec.ts tests/e2e/opening.spec.ts tests/e2e/scroll.spec.ts` — 3/3 PASS на итоговом production build (58.5 сек). Проверены непрерывный Canvas, возврат к нулевому раскрытию, вращение без zoom, scroll, direct route и mobile. `npm run format:check` — PASS. Dev/HMR нестабильность отмечена выше; итоговые проверки готовой сборки прошли. Этапы 2 и 3 закрыты, этап 4 остаётся исследованием и подготовкой реального протокола, без фиктивных аппаратных настроек.

## 2026-11-18 / этап 4 — редактор назначений K3 Pro и диагностика K3

Запрос: дать реальные настройки подключённой клавиатуры. Пользователь подключил USB/Cable, но ревизию Pro не подтвердил. Read-only проверка системных HID descriptors выявила K3 без VIA raw-HID collection. Команды настройки физической клавиатуре не отправлялись; её идентификаторы и ввод в журнал не записываются.

Файлы: src/services/hardware/keychron.ts, k3-layouts.json, src/services/browser.ts, src/components/controls/KeyboardSettings.tsx, DeviceDetails.tsx, src/app/App.tsx, src/styles/globals.css, tests/keychron.test.ts, tests/e2e/keyboard-settings.spec.ts; README, BROWSER_APIS, HARDWARE_SUPPORT, DEVELOPMENT_PLAN, THIRD_PARTY_NOTICES.

Реализация: строгая проверка USB-варианта ANSI/ISO RGB/White, raw-HID reports, VIA 10/12 и четырёх слоёв; чтение раскладки, выбор клавиши и базового назначения; запись только по Apply, проверка старого значения и обязательный readback. Один активный запрос, timeout, dispose/disconnect, отказ неизвестным протоколам. Специальные коды только для просмотра. Неподдерживаемый K3 получает понятное объяснение без фиктивных настроек. Геометрия и зависимости не менялись.

Источники команд и фактических координат раскладки перечислены в HARDWARE_SUPPORT и THIRD_PARTY_NOTICES. Прошивка не загружалась и не выполнялась. Python HTTPS первоначально отказал в проверке сертификата; получение публичных исходных данных выполнено curl с обычной проверкой TLS.

Техчеки:

- Первый TypeScript check выявил nullable variant: исправлено сужение типа до присваивания.
- Итоговый `npm run check`: TypeScript + production build PASS, 44/44 unit/UI tests в 8 файлах PASS. Сохраняется предупреждение размера Three.js chunk.
- `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e -- --config outputs/verification.config.ts tests/e2e/keyboard-settings.spec.ts tests/e2e/site.spec.ts tests/e2e/input-check.spec.ts`: 4/4 PASS, 20.2s.
- Проверены наблюдаемое изменение ответа keymap, отсутствие записи до Apply, readback, отказ несовместимому устройству, disconnect, navigation/input flow и отсутствие overflow на 390px. Hardware API в новых E2E эмулируется: это НЕ физическая аппаратная проверка.
- Визуально просмотрены outputs/broke-keyboard-settings.png и -mobile.png: поля и действия читаемы; карта клавиш прокручивается внутри панели. Desktop screenshot снят ещё при загрузке геометрии; на mobile модель уже загружена. Эти снимки иллюстрируют тестовую раскладку, не клавиатуру пользователя.

Ограничения: физическая запись не проверена, текущий K3 без нужного интерфейса не поддерживается; RGB/макросы/прошивки не реализованы; Safari/Firefox не проверены. Этап 4 не завершён. Следующий шаг: readback на совместимой физической K3 Pro либо проверенная спецификация MAYA X 8K; не угадывать HID-команды.

## 2026-11-18 / продолжение — надёжность записи и управление редактором

Запрос: продолжать дорабатывать и тестировать сайт. Аппаратный блокер этапа 4 сохраняется; выполнен независимый сценарий надёжности редактора и начат общий production regression.

Изменения:

- `src/services/hardware/keychron.ts`: после отправки записи потеря ответа/readback явно сообщает, что назначение могло уже измениться; сессия закрывается и требует повторного чтения. Поздний reject уже отвеченного sendReport больше не закрывает следующий активный запрос.
- `src/components/controls/KeyboardSettings.tsx`: один Tab-stop для карты клавиш; стрелки выбирают соседнюю клавишу, Home/End — начало/конец; выбранная кнопка прокручивается в видимую область. Tab переводит к полю назначения. Подсказка объясняет горизонтальную прокрутку.
- `tests/keychron.test.ts`: потерянный ответ после фактического изменения mock keymap, закрытие сессии и поздний transport reject. Это протокольные mocks, не физическая запись.
- `tests/e2e/keyboard-settings.spec.ts`: наблюдаемые focus/selection/Tab effects; screenshot после готовности геометрии.
- `tests/e2e/audio-check.spec.ts`: проверяется буфер реально запущенного AudioBufferSourceNode через публичные кнопки сайта; исходники больше не импортируются из dev URL.
- `playwright.production.config.ts`, `package.json`, `tsconfig.json`, README: воспроизводимый `npm run test:e2e:production`, отдельный preview с strictPort; проверяется готовая сборка без HMR.
- `tests/e2e/site.spec.ts`: ожидание готовности всех трёх моделей перед первым screenshot.

Промежуточные результаты: `npm run check` — build/TypeScript PASS, 46/46 unit/UI tests PASS. Первый полный production E2E дал 8/10: старый тест звука не мог импортировать исходник из production; screenshot главной дал Chromium capture error до готовности моделей. Исправления описаны выше, причины ошибок не скрываются. Финальный прогон ниже.

Визуально просмотрены desktop/mobile screenshots редактора после загрузки модели: действия читаемы, карта прокручивается внутри панели, на мобильном нет переполнения документа. В кадрах используется искусственная тестовая раскладка. Новых зависимостей и изменений 3D-геометрии нет.

Локальный dev-сервер сохранён: попытка запуска со strictPort обнаружила занятый 5173, существующий сервер не остановлен; проверка HTTP вернула 200. Первая проверка curl из sandbox не могла подключиться, повтор с разрешённым локальным доступом прошёл.

Финал: повторный `npm run check` — TypeScript/build PASS и 46/46 tests PASS. `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production` — 10/10 PASS (1.5 мин). Проверены звук/каналы, input, редактор с mock HID, несовместимое устройство, persistent Canvas/reveal/back, отсутствие zoom, preferences/reload, scroll/mobile и общая навигация. `npm run format:check` — PASS. Сохраняется предупреждение размера lazy Three.js chunk.

Ограничения: Chrome/Chromium проверен автоматически, Safari/Firefox и физическая запись не проверены. Не заявляется новая совместимость K3 или MAYA X. Следующий шаг этапа 4 — верифицированный аппаратный протокол/совместимое оборудование; этап 5 остаётся частично выполненным до остальных браузеров и физической проверки.

## 2026-11-18 / запрос «до конца доделай» — завершение доступных сценариев

Проверен актуальный план и последнее ТЗ из вложения. Полная готовность аппаратного конфигуратора не заявляется: физический K3 не предоставляет VIA, спецификации команд MAYA X в проверенных первичных источниках нет. Неподдерживаемые аппаратные функции не подменены сохранением локальных значений.

Итоговые изменения:

- `src/components/controls/MouseSettings.tsx`, `src/app/App.tsx`: явный статус DPI/polling/remapping, отличие от теста ввода; раскрываемая справка для владельца MAYA X с официальной страницей вариантов настройки. Не угадывает модель по названию, не открывает внешний сайт автоматически.
- `KeyboardSettings.tsx`: ссылка на официальное объяснение различий K/K Pro и системного remapping старого K3.
- `src/services/browser.ts`, `src/stores/devices.ts`: chooser возвращает разрешённые opaque IDs; единственное предоставленное устройство автоматически выбрано. Отмена возвращает пустой результат и сохраняет прежний выбор; отключение очищает выбор.
- `src/components/ViewerBoundary.tsx`, `PersistentDevices.tsx`: отдельный error boundary защищает приложение от отказа загрузки lazy 3D-модуля. Переходы, аудио и input controls остаются доступны.
- `tests/e2e/compatibility.spec.ts`: отсутствие HID/media API, cancel/deny/retry/select/disconnect, блокирование загрузки 3D; `tests/browser.test.ts` обновлён под возврат пустого списка при отмене.
- `.github/workflows/web.yml`: CI выполняет production E2E вместо HMR dev-проверок.
- README, HARDWARE_SUPPORT, RELEASE_STATUS, DEVELOPMENT_PLAN, VERIFICATION: актуальная матрица, инструкции и блокеры полного релиза.

Проверенные источники: https://www.keychron.com/pages/differences-of-low-profile-keyboards ; https://lamzu.com/ja/blogs/faq/what-is-aurora ; https://lamzu.com/pages/download ; https://fnatic.com/products/maya-x-lamzu-x-fnatic-gaming-mouse . Первые источники подтверждают различия K/K Pro и поддержку MAYA X в Aurora, но не дают спецификацию для собственного драйвера. Совместимость настройки с macOS не обещается.

Промежуточная ветка работы: ручной выбор компонентов был добавлен при сверке со старым ТЗ, затем полностью убран после проверки более позднего запрета на ручной осмотр. Старый прогон успел загрузить эту промежуточную версию теста и завис в ожидании удалённого селектора; lab timeout 120s, следующий scroll был прерван вручную. Этот прогон не считается проверкой финала. Итоговый код 3D/геометрии сохранён; новый полный прогон запущен после фиксации сборки без параллельных изменений кода.

Техчеки до финального E2E: `npm run check` — TypeScript/build PASS, 46/46 tests PASS. Целевой `PLAYWRIGHT_BROWSERS_PATH=… npm run test:e2e:production -- tests/e2e/compatibility.spec.ts` — 3/3 PASS. `npm run format:check` — PASS. Предупреждение размера lazy Three.js chunk остаётся. Новых библиотек нет. Визуально просмотрена mobile-страница совместимости: текст/действия помещаются; снимок сделан в процессе загрузки геометрии, не является проверкой готовой модели.

Финал: `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production` — 13/13 PASS (1.5 мин) на неизменяемой итоговой сборке. `npm run format:check` — PASS. Дополнительно визуально просмотрен outputs/broke-control-mobile.png с полностью загруженной раскрытой мышью и итоговыми controls; обрезания и горизонтального переполнения нет. Сборка и 46 unit/UI checks прошли выше. Архивы source/dist обновлены и проверены на целостность. Внешней публикации, установки системных программ и физической записи не было. Следующий шаг — аппаратные условия из RELEASE_STATUS.md; полной готовности устройства не заявлено.

## 2026-11-18 / продолжение: MAYA X battery и polling, lifecycle K3 Pro

Запрос: продолжать функциональную доработку и техническую проверку. Прочитаны DEVELOPMENT_PLAN и предыдущая запись; сохраняются website/3 choices/монохром/persistent geometry/disabled zoom. Этап 4 продвинут, но не объявлен физически завершённым.

Реализация:

- `src/services/hardware/maya.ts`: независимый драйвер точных cable/8K вариантов, строгий feature descriptor, report framing, одиночное чтение батареи/профиля/частоты. Shared per-device lock, timeout, abort, cleanup собственного соединения, защита от late-open и параллельных операций. Без автозапросов/хранения данных.
- `MouseBattery.tsx`, `App.tsx`, `MouseSettings.tsx`, `browser.ts`: отдельные Read battery / Read polling rate; после валидного чтения — реальные transport-specific варианты и Apply. Выбор значения не пишет. Перед записью свежий снимок должен совпасть с показанным. Единственная запись, затем обязательный readback; failure очищает controls/не утверждает успех. Сведения о неподдержанных DPI/кнопках сохранены.
- `keychron.ts`: timeout самого open, владение соединением, запрет конкурирующих sessions, корректное освобождение после позднего open. `KeyboardSettings.tsx`: явное accessible имя Layer; тест переключения слоя и Reload settings.
- `tests/maya.test.ts`, `tests/e2e/maya-battery.spec.ts`: точные пакеты, zero/invalid battery, descriptor, чужая ownership, cancellation, hanging response, stale profile/rate, диапазоны, отсутствие write при выборе, actual fake-device state после Apply, отказ readback, cleanup/disconnect и мобильная верстка. `tests/keychron.test.ts`: три lifecycle регрессии.
- README, MAYA_PROTOCOL, HARDWARE_SUPPORT, BROWSER_APIS, RELEASE_STATUS, DEVELOPMENT_PLAN, THIRD_PARTY_NOTICES обновлены. Новых зависимостей нет.

Исследование: первичные pinned Sheroune/HaloBattery дали формат батареи; OpenMouse обнаружен, но AGPL-библиотека/код не включены. Дополнительно прочитаны официальный Aurora `Config/env-models.json` и опубликованный `index-DG9BUtoG.js`: подтверждены exact identities, new protocol, polling ranges, getProfileID/getPollingRate/setPollingRate и alias rate code. Независимая сверка с lamzu-ctl; его объединённый decoder разных протоколов не использован. URL/commit и factual packet layouts записаны в MAYA_PROTOCOL. Загруженный сторонний код только прочитан, не запускался. Прежний вывод «технических материалов нет» уточнён; это не физическая сертификация.

Проверки и исправления:

- Начальный `npm run check`: 54/54, затем 59/59, затем 62/62 после lifecycle K3; build PASS.
- `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production -- tests/e2e/maya-battery.spec.ts tests/e2e/compatibility.spec.ts`: 4/4 PASS для начального чтения.
- Целевой K3/MAYA прогон: Layer selector не находился из-за accessible name label с options; исправлен aria-label, повтор `... npm run test:e2e:production -- tests/e2e/keyboard-settings.spec.ts` — 2/2 PASS.
- Первый TypeScript после добавления polling editor выявил nullable Device identity; сигнатуры allowlist/options исправлены, unknown/null отклоняются.
- `npm run check` после Apply: TypeScript/production build PASS, 68/68 tests PASS. Warning размера lazy Three.js chunk сохраняется.
- `... npm run test:e2e:production -- tests/e2e/maya-battery.spec.ts`: 1/1 PASS, 10.6s, включая успешную запись, несовпавший readback и восстановление через чтение.
- На первом мобильном снимке после resize был переходный широкий layout; screenshot теперь ждёт model-ready и observable scrollWidth <= innerWidth. Финальная визуальная проверка выполняется ниже.
- `npm run format:check`: PASS. Полный production E2E запущен на окончательно собранном коде; результаты будут дописаны.

Физические пределы: существующая страница Mouse просмотрена через browser UI, список устройств пуст. Разрешение не запрашивалось автоматически; физические feature/write команды не отправлялись. Пользователю предложено подключить/выбрать MAYA X, готовность не подтверждена. Все аппаратные проверки выше — fake HID. Safari/Firefox и физическая слуховая проверка остаются вне подтверждённого покрытия. Никакой публикации или установки firmware/desktop приложения не было.

Промежуточный итог polling-этапа: полный `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production` — 14/14 PASS (1.7 мин). Визуально просмотрен обновлённый `outputs/broke-maya-battery-mobile.png`: загруженная модель, monochrome select, текст и кнопки помещаются в 390px, без обрезания. Снимок использует mock device.

### Следующая законченная часть: выбор существующего DPI preset

Продолжено по просьбе пользователя. В официальном Aurora client отдельно проверены getDPIStageInfo/getActiveDPI/setActiveDPI. Реализованы чтение реальной таблицы до шести X/Y пар и active index, затем переключение только существующего preset. Таблица, количество ступеней и X/Y значения не перезаписываются. Перед Apply сравнивается полный свежий снимок; после одной записи проверяется индекс и неизменная таблица. Отправки при select нет, неверный count/нулевой DPI/invalid active index отклоняются. Формат и ограничения добавлены в MAYA_PROTOCOL.md.

Изменены `maya.ts`, `MouseBattery.tsx`, `MouseSettings.tsx`, `browser.ts`, unit/E2E tests, README и support/release docs. Добавлены шесть unit cases: точные пакеты и независимые X/Y, сохранение таблицы, stale table, invalid reply, failed readback и invalid preset без device access. `npm run check` — TypeScript/build PASS, 74/74 tests PASS (финальный повтор 9.08s). Целевые production browser tests запущены, итог ниже. Физические HID-команды по-прежнему не отправлялись. Произвольные значения DPI и button remapping не реализованы; следующим обязательным шагом остаётся физическая проверка готовых чтений/записей на совместимой мыши.

Финал DPI-этапа: `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production -- tests/e2e/maya-battery.spec.ts tests/e2e/compatibility.spec.ts` — 4/4 PASS (16.5s). Затем полный `... npm run test:e2e:production` — **14/14 PASS (1.7 мин)** на финальной сборке. `npm run format:check` — PASS. Визуально просмотрен итоговый mobile screenshot с загруженной моделью, X/Y presets и readback success (mock): нет overflow/обрезания, controls читаемы. Локальный http://127.0.0.1:5173/ отвечает 200, dev-сервер не остановлен. Source/dist архивы обновляются из проверенной версии и проверяются ZipFile.testzip; физическая готовность не заявляется.

## 2026-11-19 / продолжение — X/Y активного DPI preset MAYA X

Запрос: «дальше продолжай». Прочитаны AGENTS, DEVELOPMENT_PLAN и последняя запись. Следующая вертикальная часть этапа 4 — реальные значения DPI вместо одного переключения preset. Геометрия, анимации, три категории и отключённый zoom сохранены.

Источники: повторно прочитаны официальный Aurora env-models.json и опубликованный index-DG9BUtoG.js. Подтверждены Maya X DPIMax=30000, DPIMaxStageNum=5 и формат setActiveDPIValue. Шаг/минимум 50 сверены по pinned первичной реализации OpenMouse (DPI_STEP/getDpiOptions/setDpi). Код сторонних клиентов не копируется, не исполняется и не включается в bundle. Web open env-models.json вернул ошибку доступа; read-only curl прочитал JSON/JS успешно. Подробные команды протокола и ссылки — MAYA_PROTOCOL.md.

Изменения:

- `src/services/hardware/maya.ts`: validMayaDpi/editableMayaDpi, applyMayaDpiValues, private query для таблицы DPI. Изменяется только активная пара X/Y, остальные пары берутся из повторно прочитанного состояния. Снимок должен совпасть с показанным; одна запись без retry; readback сравнивает профиль, active index и всю таблицу. No-op не пишет. Unknown table/диапазоны не редактируются.
- `MouseBattery.tsx`, `globals.css`: два числовых поля, диапазон/шаг, отключённый Apply для invalid/no-op, explicit Apply, очистка редактора при ошибке, восстановление только после чтения. Поля используют существующее монохромное оформление. UI ясно отделяет edit active preset от выбора другого preset.
- `MouseSettings.tsx`, `browser.ts`, README и support/release/plan/browser/protocol docs: актуальные возможности вместо прежнего «custom DPI unavailable».
- `tests/maya.test.ts`: шесть новых cases — exact big-endian packet/реальное fake state, invalid values/table до доступа к устройству, stale active index, no-op, повреждение соседнего preset, отмена без retry.
- `tests/e2e/maya-battery.spec.ts`: ввод неверного шага блокирует Apply; typing не пишет; Apply меняет только нужные X/Y; неподтверждённая запись не показывает success, повторное чтение восстанавливает фактическое значение.

Техчеки: `npm run build` — PASS. `npm run check` — TypeScript/production build PASS, **80/80 unit/integration tests PASS** (12.73s). `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production -- tests/e2e/maya-battery.spec.ts` — **1/1 PASS** (21.3s). Форматирование проверено. Визуально просмотрен outputs/broke-maya-battery-mobile.png: 390px, модель загружена, X/Y поля и controls без обрезания/overflow. На снимке искусственный HID. Ошибок TypeScript/unit/целевого E2E в этом этапе не было; остаётся предупреждение размера lazy Three.js chunk. Полный regression запущен; итог ниже.

Ограничения: физическая запись/чтение этой мыши в данном этапе не выполнялись. Аппаратная совместимость не заявляется проверенной. Кнопки мыши, firmware updates и изменение количества presets не реализованы. Новых dependencies/публикации нет. Следующий шаг — физическая проверка готового DPI/polling сценария; независимо можно исследовать точный протокол remapping, без угадывания HID-команд.

Финальный полный `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production` — **14/14 PASS (1.8 мин)**. Проверены совместимость API, keyboard editor, DPI editor, звук/ввод, 3D reveal/back/open, scroll, отсутствие zoom и responsive layout. Локальный сервер отвечает HTTP 200 и оставлен работающим. Архивы source/dist обновлены из финальной версии с проверкой ZIP integrity. Полной аппаратной готовности не заявлено.

## 2026-11-19 / продолжение — обычные назначения кнопок MAYA X

Запрос: «продолжай дальше». Прочитаны план, журнал и AGENTS. Выполнена следующая вертикальная часть этапа 4: чтение пяти физических кнопок и переназначение вторичных, без изменений геометрии/анимаций/навигации.

Исследование: исходный OpenMouse remapping оказался ограничен LunaFury и не использован как подтверждение MAYA X. Прочитаны официальные Aurora index-DG9BUtoG.js (GetButton/SetButton/enums), index-CgI6Hb-7.js (Qr/X2/F2/Fr) и exact Maya X KeyBindingSeq из env-models.json. Подтверждены запрос текущего назначения, profile/button echo, action type1/length1, физические IDs1..5 и обычные action codes. Сторонний код не копировался, не выполнялся, dependencies не добавлялись. Первая параллельная загрузка через Python urllib упала из-за локального certificate chain; повтор через curl с рабочим CA прошёл, проверка TLS не отключалась. Формат и источники подробно записаны в MAYA_PROTOCOL.md.

Изменения:

- `src/services/hardware/maya.ts`: чтение profile→5buttons→profile, ограниченный decoder обычных действий, unknown/custom read-only; Apply только для физических IDs2..5, при стандартном left click на Left и известном текущем действии. Полный fresh snapshot перед записью; ровно один SetButton; readback всех пяти назначений и профиля. No-op, stale state, oversized/mismatched replies, отказ и отмена не выдаются за успех. Макросы/keyboard shortcuts не перезаписываются.
- `MouseBattery.tsx`, `MouseSettings.tsx`, `globals.css`: Read buttons, реальные текущие назначения, выбор вторичной кнопки/обычного действия, явный Apply. Unknown отображается как custom read-only, а не guessed Right click. Сохранение в localStorage не используется. Защита primary click отражена в UI.
- `tests/maya.test.ts`: девять cases для пакетов, наблюдаемого fake-state изменения, сохранности соседей, left/unknown protection, stale state, malformed response, cancelled/failed readback и no-op.
- `tests/e2e/maya-battery.spec.ts`: чтение списка, custom disabled editor, отсутствие записи на select, Apply с readback, отказ записи и повторное чтение.
- README и DEVELOPMENT_PLAN/RELEASE_STATUS/HARDWARE_SUPPORT/BROWSER_APIS/MAYA_PROTOCOL обновлены.

Техчеки: первый `npm run check` — 87/87 PASS; после двух дополнительных failure/cancel cases — TypeScript/build PASS, **89/89 tests PASS** (20.77s). `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production -- tests/e2e/maya-battery.spec.ts` — **1/1 PASS (27.9s)**. После уточнения текста о primary click `npm run build` и `npm run format:check` — PASS. Остаётся прежний warning размера lazy Three.js chunk. Визуально просмотрен mobile screenshot: 390px, загруженная модель, список реальных mock назначений/формы помещаются, overflow отсутствует. Полный regression запущен; итог ниже.

Физический предел: всё аппаратное покрытие выше — fake HID. Физические команды пользовательской мыши не отправлялись; совместимость ещё требует проверки на точном устройстве. Макросы/keyboard shortcuts, firmware и добавление/удаление DPI presets не реализованы. Следующий обязательный шаг — физическая проверка battery/polling/DPI/buttons; оставшиеся расширенные назначения требуют отдельной реализации, не декоративных controls. Публикации нет.

Итог общего прогона `... npm run test:e2e:production`: 13/14 PASS (2.0 мин); один compatibility case ожидал устаревшую фразу «not available in BROKE yet». Error context подтвердил именно несовпадение текста, а не сбой API. Исправлен `tests/e2e/compatibility.spec.ts`: сохраняет проверку disabled chooser, дополнительно требует отсутствия MAYA controls без WebHID и проверяет актуальную поясняющую фразу. Остальной код сайта после общего прогона не менялся. Повтор `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production -- tests/e2e/compatibility.spec.ts` — **3/3 PASS (3.6s)**. Таким образом все 14 сценариев имеют успешный итог в общем/целевом прогонах; не выдаётся за единый 14/14 запуск. `npm run format:check` — PASS. HTTP localhost5173 — 200. Source/dist архивы пересобраны с ZIP integrity check; пользовательский сервер оставлен работающим. Физическая проверка по-прежнему ожидается.

## 2026-11-19 / продолжение — остановка и восстановление MAYA X операций

Запрос: продолжить доводку. Прочитаны план и последние записи; завершён начатый ранее сценарий Stop operation. `MouseBattery.tsx`: явная остановка AbortController, очистка всех snapshots/success, отсутствие позднего восстановления UI. При остановке Apply сообщается, что мышь уже могла измениться; отмена не называется rollback. `globals.css`: панель ожидания/Stop закрепляется у нижней границы видимой части длинного редактора. Аппаратные команды/allowlist не расширены.

`tests/e2e/maya-battery.spec.ts`: выделен общий fixture; три новые browser cases проверяют pending open → Stop → фактическое закрытие без send → fresh retry; Stop после реально изменённого fake-device state → один write/no late success → восстановление чтением; уход через Back при pending open → close/no send. Проверяются наблюдаемые requests/close/state, не только React flags. README/BROWSER_APIS/DEVELOPMENT_PLAN описывают границы остановки.

Предыдущий целевой прогон: новые три сценария прошли, но сквозной settings journey (battery/polling/DPI/buttons/failure/disconnect) достиг общего timeout30000ms на последнем disconnect. Для него отдельно задан timeout60000ms с пояснением про paced protocol reads; общие таймауты ожиданий не изменялись. Последняя команда правки тогда не исполнилась: automatic approval review сообщил usage limit, это не был отказ по опасности действия. После обновления writable root и запроса продолжить правка выполнена с обычным доступом. Попытка browser tests в sandbox получила listen EPERM на localhost4173; повтор с разрешённым локальным preview стартовал успешно. Все аппаратные проверки — mock, физические команды не отправлялись.

Проверки после завершения правки: `npm run check` — TypeScript/production build PASS, **89/89 unit/integration tests PASS (20.82s)**. `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production -- tests/e2e/maya-battery.spec.ts` — **4/4 PASS (35.5s)**, включая сквозной settings journey и три сценария stop/back. `npm run format:check` — PASS. Просмотрен outputs/broke-operation-pending-mobile.png: при ширине390 статус и Stop читаемы, controls блокируются, горизонтального переполнения нет. Прежнее предупреждение размера lazy Three.js chunk остаётся. Полный production regression расширен до 17 сценариев и запущен; результат ниже.

## 2026-11-22 / завершение прерванной проверки и локальная упаковка

Запрос: продолжить работу. Прочитаны актуальный план и журнал. Сессия предыдущего полного прогона уже недоступна, но `test-results/.last-run.json` содержит passed/failedTests=[]; это отмечено как сохранённый итог, без выдуманной длительности. Для завершения этапа и воспроизводимого отчёта запущен новый check/full production regression.

Незавершённая полезная часть: Stop operation, очистка snapshots, неопределённый результат отменённой записи, late-open/reply/back. Реализация сохранена; браузерные сценарии ожидаются в новом полном прогоне. Физическая проверка MAYA X запрошена отдельно, до ответа пользователя не утверждается её готовность.

Обнаружено, что прежний `/tmp/broke-pack.py` исчез. Добавлен постоянный `scripts/package.py` и `npm run package`: сначала production build, затем архивы исходников/сборки, проверка ZIP integrity/index.html и SHA-256 manifest. Python standard library, без установки зависимостей. Явный список корневых source files/directories исключает node_modules, .git, .env, generated output; symlinks не включаются. Оба архива собираются и проверяются во временной папке перед заменой готовых файлов. README содержит воспроизводимую команду; внешняя публикация не выполняется.

Итог 2026-11-22: `npm run check` — TypeScript/production build PASS, **89/89 unit/integration tests PASS (21.17s)**. `PLAYWRIGHT_BROWSERS_PATH='/Users/admin/Documents/Codex/2026-11-13/files-pasted-by-the-user-gearflow/work/playwright' npm run test:e2e:production` — **17/17 PASS (2.0 мин)** одним полным прогоном. `npm run format:check` — PASS. Повторно просмотрен mobile pending-operation screenshot: status/Stop читаемы, поля в пределах экрана. Сервер5173 не отвечал (curl000), запущен `npm run dev -- --port 5173 --strictPort`, Vite ready; оставлен работающим. Далее выполнена новая `npm run package` для source/dist и integrity/SHA-256 manifest. Аппаратная готовность не заявляется: ответ о подключённой/выбранной физической мыши пока не получен.

## 2026-11-22 / подготовка физической проверки MAYA X

Пользователь подтвердил подключение и выбор мыши. Начата read-only проверка через реальный браузерный UI. В доступных окнах вкладка BROKE с выбранным устройством пока не найдена; запрошены браузер и адрес страницы. HID-команды не отправлялись, аппаратная проверка не выполнена, настройки не изменены.

Проверка сервера: `curl -I --max-time 5 http://127.0.0.1:5173/` в sandbox вернул connection failure. Попытка `npm run dev -- --port 5173 --strictPort` вне sandbox сообщила занятый порт. Повторный curl вне sandbox — HTTP 200: существующий сервер работает, перезапуск не нужен. Изменён только журнал; код и сборка не менялись, тесты повторно не запускались. Следующий шаг — найти указанную пользователем вкладку и прочитать battery/polling/DPI/buttons без записи настроек.

## 2026-11-26 / визуальная доводка

Запрос: проверить, что доделано, и довести визуал до конца. Прочитаны план, RELEASE_STATUS, последние записи журнала. Функциональные этапы 1–3 завершены; этап 4 ожидает физической проверки (без изменений); этап 5 — браузерная часть. Просмотрены главная, три страницы устройств на 1440 и 375px, состояния с выбранным устройством по E2E-снимкам. Одноколоночная мышь сохранена намеренно (AGENTS: mouse centering).

Изменения (только визуал, аппаратная логика не затронута):

- `src/components/ViewerFallback.tsx` (новый): при отсутствии WebGL, ошибке GLB или сбое lazy-модуля вместо пустой сцены с текстом показывается существующая оригинальная CSS-иллюстрация `DeviceSculpture` с честным сообщением. `ViewerBoundary` и `DeviceViewer` (Boundary + Canvas fallback) используют её; `ViewerBoundary` получает `kind`.
- `globals.css`: масштаб/центрирование fallback для карточек и режима настройки (desktop/≤900px), сообщение только в открытом режиме, лёгкое парение с учётом reduced motion. `<summary>` без браузерного треугольника: круглый «+», поворот при раскрытии, hover/focus. `select` в полях настроек — монохромная стрелка, hover/focus-visible/disabled. Карта клавиш K3 получила затухание правого края как подсказку горизонтальной прокрутки (исчезает в конце через scroll timeline, где поддерживается).
- `tests/e2e/compatibility.spec.ts`: сбой 3D-модуля дополнительно требует видимую иллюстрацию мыши; новый сценарий без WebGL проверяет иллюстрации всех трёх устройств (размер >60px), открытие клавиатуры с сообщением и работающими controls, мобильную ширину; снимки `outputs/broke-fallback-{home,keyboard,mobile}.png`.

Ошибки и исправления: первый вариант новой проверки ожидал текст «WebGL is unavailable», но R3F при отказе контекста бросает ошибку, которую ловит Boundary («3D model unavailable…»); проверка ослаблена до /unavailable/, поведение верное. Первый мобильный снимок показал обрезанные иллюстрации (grid-центрирование переполненного элемента) и наложение подписи на наушники на desktop — исправлено абсолютным центрированием и скрытием подписи в карточках.

Техчеки: `npm run check` — TypeScript/production build PASS, **89/89 unit/integration PASS**. `PLAYWRIGHT_BROWSERS_PATH=… npm run test:e2e:production` — **18/18 PASS (2.2 мин)**. Визуально просмотрены fallback-снимки (1440 и 390px) и обновлённый keyboard-settings. Остаётся прежнее предупреждение о размере lazy Three.js chunk.

Ограничения: физическая проверка оборудования по-прежнему не выполнена; Safari/Firefox не проверялись. Публикации нет.

## 2026-11-26 / удаление проверки ввода, доводка визуала

Запрос: убрать со страниц мыши и клавиатуры блок проверки клавиш/нажатий мыши как ненужный; продолжить визуал по своему усмотрению.

Изменения:

- Удалены `src/components/controls/InputCheck.tsx`, `tests/input-check.test.tsx`, `tests/e2e/input-check.spec.ts`, CSS `.input-check-area/.check-counts/.held-keys`. `App.tsx` показывает только звуковую проверку для наушников. Текст `MouseSettings` и README больше не ссылаются на проверку ввода. `compatibility.spec.ts` вместо «Start check» проверяет доступность «Choose in browser». Общий класс секций `.input-check` оставлен (используется настройками и звуком).
- `App.tsx`: кнопка «All devices» получает autofocus только после навигации внутри сайта; прямая ссылка больше не показывает рамку фокуса. Возврат фокуса на карточку после Back/Escape не изменён (site/lab E2E).
- Звуковая проверка: монохромный ползунок громкости (тонкая дорожка с заполнением, круглый thumb, focus/hover/disabled), «Reset volume» больше не переносится на две строки на мобильном.

Техчеки: `npm run check` — build PASS, **86/86 tests PASS** (было 89; 3 теста удалённого компонента). `npm run test:e2e:production` — **17/17 PASS (2.4 мин)** (было 18; удалён E2E проверки ввода). `npm run format:check` — PASS. Визуально просмотрены страницы трёх устройств на 1440 и 375px.

Ограничения: аппаратная проверка без изменений — не выполнена. Публикации нет.

## 2026-11-26 / более выразительные hover-анимации

Запрос: сделать анимации интереснее, чтобы хотелось наводить курсор; не менять название BROKE, Blender-ассеты (GLB) и шрифт IBM Plex Mono; сохранить минимализм.

Изменения (модели/геометрия/раскрытие деталей не менялись):

- `DeviceViewer.tsx`: близость курсора (`--presence`) передаётся и карточке, и контейнеру модели; при входе в активную зону отправляется событие `device-presence`; при уходе курсора со страницы состояние сбрасывается. Наклон модели к курсору немного усилен (0.16/0.36 рад вместо 0.12/0.28).
- `DeviceChoice.tsx`: свет, следующий за курсором (`--mx/--my`, rAF-троттлинг, touch игнорируется); углы видоискателя и кольцо-орбита в слоте модели; индекс «02 / 03».
- `ScrambleText.tsx` (новый): название при каждом приближении/фокусе «расшифровывается» слева направо ASCII-символами того же моноширинного шрифта; ширина постоянна, доступное имя заголовка — настоящий текст.
- `globals.css`: модель поднимается на 10px над кольцом; углы сходятся к модели; по кольцу бежит светлый сегмент (`@property --orbit-angle`); линия над подписью заполняется пропорционально близости; соседние карточки и их модели притухают (0.45/0.35); стрелка белеет, смещается и перерисовывается. На touch/≤700px декоративные слои скрыты; reduced motion отключает переходы и анимации.
- `tests/e2e/hover.spec.ts` (новый): наблюдаемые эффекты — подъём модели < −6px, видимые углы, opacity соседних карточки/модели, корректный заголовок «Mouse», возврат после ухода курсора.

Исправлено по визуальной проверке: ранний вариант света давал заметный прямоугольник по краям карточки (добавлена радиальная маска); стрелка по существующему стилю без фона (`background: none !important`), поэтому вместо инверсии — белый цвет и сдвиг; пропадавший пробел в «02 / 03».

Техчеки: `npm run check` — build PASS, **86/86 tests PASS**. `npm run test:e2e:production` — **17/17 PASS (2.2 мин)** до добавления hover-теста; затем `npx playwright test --config playwright.production.config.ts tests/e2e/hover.spec.ts` — **1/1 PASS**. `npm run format:check` — PASS. Просмотрены Playwright-снимки покоя, середины расшифровки и наведения на 1440px.

Ограничения: на touch-устройствах hover-хореография не показывается (нет наведения). Аппаратная проверка без изменений. Публикации нет.

## 2026-11-26 / удаление звуковой проверки, split-вид настройки

Запрос: удалить тест звука на странице наушников; сделать акцент на анимации открытия — модель приближается и увеличивается, затем красиво раскрыта на всю левую часть экрана и видна примерно наполовину (обрезана краем), справа — техническая часть. Аккуратно, в существующем стиле.

Изменения:

- Удалены `AudioCheck.tsx`, `services/audioCheck.ts`, `services/preferences.ts`, тесты `audio-check.test.ts`, `audio-ui.test.tsx`, `preferences.test.ts`, E2E `audio-check.spec.ts`, `preferences.spec.ts`, CSS `.audio-*`. Сайт больше ничего не хранит в localStorage. `site.spec`/`compatibility.spec` теперь требуют отсутствия ползунков.
- `PersistentDevices.tsx`: если слот настройки `position: fixed`, модель измеряется в координатах окна и сама становится fixed (`is-split`); передаётся `split` во viewer. `App.tsx`: на ≥901px при переходе страница прокручивается наверх, чтобы координаты страницы и окна совпадали в начале/конце перехода.
- `DeviceViewer.tsx`: для split — ближе камера (zoom 0.62/0.6/0.74), плавный сдвиг кадра `setViewOffset` (0.2/0.18/0.22 ширины — модель уходит за левый край), большее раскрытие деталей (0.85/0.95/0.75) с прежним импульсом открытия, медленное покачивание ±0.14 рад; `data-view-shift` для тестов. Всё отключается при reduced motion. Возврат снимает сдвиг.
- `globals.css` (≥901px): слот — фиксированная левая половина 100svh; панель справа от центра; шапка и футер над моделью; шов-волосок, виньетка и мягкие затемнения сверху/снизу появляются после перехода; блоки панели поднимаются с задержкой. Ниже 901px — прежняя одна колонка.
- AGENTS.md: правило «current mouse centering» заменено на новый split-вид по прямому решению пользователя. README/RELEASE_STATUS обновлены.
- `opening.spec.ts`: вместо центрирования мыши — холст на левой половине (x≈0, 720×1000), сдвиг кадра >0.15, холст остаётся на месте при прокрутке, сдвиг возвращается к 0 после Back.

Подбор по снимкам Playwright: клавиатура при zoom 0.5 закрывала логотип — увеличено до 0.74; подсказка «Drag to rotate» пряталась под затемнением у шва — перенесена влево вниз над затемнением; добавлены верхнее/нижнее затемнения для читаемости шапки и подсказки. Проверены 1440×900, 1024×700, 1920×1080, 390×844; горизонтального переполнения нет, ошибок консоли нет.

Техчеки: `npm run check` — build PASS, **76/76 tests PASS** (10 удалённых тестов звука/настроек). `npm run test:e2e:production` — **15/15 PASS (2.4 мин)**. Аппаратная проверка без изменений. Публикации нет.

## 2026-11-26 / плавное открытие, автоповорот, сигнатурная анимация

Запрос (с видеозаписью экрана): модели при открытии «багаются» — сделать плавное увеличение; убрать ручное вращение, модели должны медленно вращаться сами; добавить выразительную анимацию. Видеофайл пользователя прочитать не удалось: macOS запрещает доступ к временной папке скриншотера (Operation not permitted, в том числе вне sandbox). Поведение воспроизведено собственной записью Playwright и покадровым разбором.

Причина рывка: R3F `Canvas` по умолчанию наблюдает размер через ResizeObserver с debounce 50 мс. Пока контейнер анимировал width/height, таймер сбрасывался каждый кадр — картинка застывала маленькой в углу ~0.7 с, затем прыгала; при возврате модель на несколько кадров исчезала. Дополнительно найдено: React перезаписывал `className` карточки и снимал `is-active`, выставленный viewer'ом, из-за чего событие приближения срабатывало на каждое движение мыши и название «расшифровывалось» непрерывно.

Изменения:

- `DeviceViewer.tsx` переписан: desktop split — сцена `SplitStage {card, panel, open}`. Canvas один раз становится размером с окно; дальше весь зум внутри WebGL: одна eased-шкала (1.25 с открытие / 0.9 с закрытие) интерполирует кадр от прямоугольника карточки к левой половине через `setViewOffset` + аспект, масштаб — геометрически; контейнер получает растущее окно `clip-path` (карточка → левая половина). Детали раскрываются каскадом по `order` (внешние первыми, лёгкий easeOutBack). Медленный автоповорот 0.2 рад/с; при закрытии угол нормализуется и сходится к 0, поэтому передача обратно в карточку бесшовная. Смена размера canvas рендерится синхронно в layout effect. `resize={{debounce:0, scroll:false}}`. Удалены OrbitControls, вращение стрелками, legacy-пропсы lab (exploded/selected/reset). На мобильном (одна колонка) — тот же автоповорот вместо ручного.
- `PersistentDevices.tsx`: состояния карточка → split → закрытие → мгновенная передача в карточку (`onClosed`); позиция карточки берётся с учётом прокрутки до клика (`App` запоминает `fromScroll`); прямой URL открывается из маленького центрированного кадра. Оверлей: большие углы видоискателя, один проход сканирующей линии, строка «B-0X — NN parts — auto-rotate» со счётчиком деталей, растущим вместе с каскадом (количество берётся из модели).
- `DeviceChoice.tsx`: `is-active` теперь принадлежит React (`near` из события viewer'а с `detail.near`), расшифровка — один раз на приближение.
- CSS: шов/виньетка ограничены левой половиной и проявляются по `--stage`; стили оверлея; reduced motion отключает переходы.
- Тесты: `opening.spec` проверяет полноэкранный canvas, окно clip = левая половина, сдвиг кадра, неизменность камеры при колесе/+/-, возврат canvas к размеру слота; `lab.spec` вместо стрелок проверяет самостоятельный рост угла и отсутствие реакции камеры на drag.

Измерения на реальном GPU (Playwright Chromium, ANGLE Metal, Apple M2, 1280×800): открытие/закрытие всех трёх устройств — 60 fps, средний кадр 17 мс, максимум 33 мс, кадров >34 мс нет (4 прогона); одноразовые кадры 133/183 мс встретились только в первом холодном прогоне. Кадры этапов открытия/закрытия просмотрены для наушников и клавиатуры (клавиатура летит из правой карточки).

Техчеки: `npm run check` — build PASS, **76/76 tests PASS**. `npm run test:e2e:production` — **15/15 PASS (3.3 мин)**. `npm run format:check` — PASS. В headless-тестах WebGL программный и медленный, поэтому тесты ждут завершения сцены, а не фиксированное время. Аппаратная проверка без изменений; публикации нет.

## 2026-11-26 / кардинальная смена подачи открытого устройства

Запрос: предыдущие изменения анимации слишком мягкие, нужна кардинальная смена, чтобы выглядело эффектно. Ограничения прежние: название BROKE, Blender-модели, IBM Plex Mono, минимализм.

Изменения:

- Пролёт камеры: во время зума камера облетает устройство (yaw −0.55/0.7/−0.45 рад и подъём), открытие длится 1.6 с, закрытие 1.0 с; детали раскрываются глубже (1.05/1.15/1.0).
- `lab/callouts.ts` (новый): выноски как на техническом чертеже — точка на реальной детали, ломаная линия, подпись `01 DRIVER` в колонке у правого края левой половины. Точки проецируются из локальных центров деталей каждый кадр и следуют за вращающейся моделью; строки разводятся без наложений; линии/подписи прорисовываются по очереди и полностью завершаются вместе со сценой, при закрытии уходят первыми. Подписи — из метаданных GLB (`label` у мыши и клавиатуры) или короткого чтения имени узла у наушников; это описание 3D-модели, а не обнаруженного устройства.
- Оверлей: огромное контурное слово HEADPHONES/MOUSE/KEYBOARD за моделью (выезжает вместе со сценой, медленно дрейфует, обрезано краем), чертёжная сетка, раскрывающаяся из центра, линейки по нижнему краю и шву.
- Карточки на главной: модели медленно покачиваются сами (±0.32 рад) поверх наклона к курсору.
- Тесты: ожидания сцены в `opening.spec` увеличены до 30 с, потому что программный WebGL в headless-тестах замедляет анимацию в разы.

Проверка на реальном GPU (ANGLE Metal, Apple M2, 1280×800): открытие/закрытие всех трёх устройств — средний кадр 17 мс, максимум 33 мс, кадров >34 мс нет. Просмотрены промежуточные и финальные кадры всех трёх устройств; исправлено: последние подписи не дорисовывались (их шкала заканчивалась после конца сцены).

Техчеки: `npm run check` — build PASS, **76/76 tests PASS**. `npm run test:e2e:production` — **15/15 PASS** в двух полных прогонах подряд (4.2 мин каждый). В одном промежуточном прогоне `site.spec` однократно упал на клике «Choose keyboard» сразу после возврата с мыши (URL не сменился); отдельно и в двух следующих полных прогонах не воспроизводится — причина не установлена. `npm run format:check` — PASS. Публикации нет.

## 2026-11-26 / новая главная-сцена, студийный свет, аккуратный пролёт

Запрос: «можно лучше» — переделать все предложенные варианты.

Изменения:

- Главная (≥901px): вместо трёх карточек — слева заголовок и крупный список названий (01 Headphones / 02 Mouse / 03 Keyboard), справа одна большая сцена. Слоты моделей всех трёх карточек ставятся в один прямоугольник; видна только текущая модель (`current` в `App`, наведение/фокус на название). Остальные `is-dormant`: прозрачны, размыты, уменьшены, не принимают указатель и не реагируют на курсор. При смене устройство собирается из раскрытого состояния, доворачивается на место и ловит пробегающий блик; название расшифровывается, линия над пунктом дорисовывается, за сценой выезжает контурное слово. Ниже 901px — прежние карточки.
- Свет: холодный контровой свет сзади и дополнительный заполняющий; движущийся направленный блик проходит по металлу при открытии и при смене устройства.
- Открытие идёт из большой сцены в левую половину; панель справа появляется после пролёта (с 0.95 с), блоками снизу вверх. При возврате список появляется после того, как модель вернулась.
- Узкий макет: в открытом виде детали раскрываются глубже (камера кадрирует раскрытое состояние), контурное слово за моделью.
- `PixelText`: слова неразрывны — заголовок больше не переносится с пробелом в начале строки.

Найдено и исправлено:

- Canvas измерялся через `getBoundingClientRect` и захватывал CSS-масштаб 0.92 «спящего» состояния в момент открытия (canvas 1325×920 растянут, окно клипа шире левой половины). Теперь R3F меряет layout-размер (`offsetSize: true`).
- R3F сам включает pointer-events на своей обёртке, и спящие/сценические модели перехватывали наведение — явный запрет для всех потомков.
- Анимация возврата сдвигала контейнер списка (`translate`), который становился containing block для общей сцены, и модель на время ложилась на список. Теперь анимируется только текст пунктов.

Измерения на GPU (ANGLE Metal, Apple M2): открытие/закрытие — средний кадр 17 мс, максимум 33 мс; у мыши при открытии один кадр 50 мс (она становится текущей в момент клика). Переключение устройств наведением на названия — 232 кадра, средний 16.7 мс, максимум 33 мс.

Тесты: `hover.spec` переписан под общую сцену (текущее устройство, скрытые остальные, общий прямоугольник слотов, подъём и рамка при приближении); `lab.spec` выбирает устройство в списке перед наведением, таймаут 5 мин (три полных цикла на программном WebGL); `opening.spec` ждёт передачи модели обратно в слот. `npm run check` — **76/76 PASS**; `npm run test:e2e:production` — **15/15 PASS (5.3 мин)**; `format:check` — PASS. Публикации нет.

## 2026-11-26 / технічна панель: консоль MAYA X, картка K3

Запрос: «роби тепер технічну частину»; у пользователя Chrome и Safari, мышь и клавиатура подключены кабелем.

Подключено (system_profiler): LAMZU MAYA X `373E:001C` (кабель) и MAYA X 8K Dongle `373E:001E` — оба поддерживаются драйвером; Keychron K3 `05AC:024F` — обычный K3 без VIA, драйвером K3 Pro не поддерживается.

Изменения:

- `controls/MouseConsole.tsx` (вместо `MouseBattery.tsx`): консоль из четырёх модулей — Battery (крупное значение, 20-сегментная шкала), Polling rate, Sensitivity (пресеты, редактор X/Y со связкой X = Y и ползунком 50–6400, ввод до 30 000), Buttons (список кнопок с текущими назначениями, левая защищена, действия). Выбор — сегментированные радиогруппы со стрелками; текущее значение устройства отмечено точкой, шкала уровня под вариантом. Каждое изменение — строка «было → станет» и отдельный Apply. «Read all» последовательно читает все четыре модуля (только запросы чтения 0x80+). Логика драйвера, отмена, readback и сообщения об ошибках прежние.
- `controls/console.tsx`: общие `ConsoleModule`, `Segmented`, `ApplyRow`, событие `broke-focus`.
- Связь панели с моделью: наведение/фокус на модуль подсвечивает соответствующую выноску (Battery → аккумулятор, Polling → плата, Sensitivity → сенсор, Buttons → левая кнопка), остальные приглушаются; с reduced motion перерисовка по требованию.
- `KeyboardSettings.tsx`: тот же стиль; для неподдерживаемой клавиатуры — карточка с USB ID, причиной (нет VIA/raw-HID, браузер закрывает стандартный интерфейс клавиатуры) и тем, что работает (переназначение модификаторов в macOS, документация Keychron).
- `MouseSettings` показывается только когда не выбрана MAYA X.

Проверки: `npm run check` — **76/76 PASS**; `npm run test:e2e:production` — **16/16 PASS (5.1 мин)**, новый тест «Read all» (без записей, подсветка сенсора); `format:check` — PASS. Скриншоты 1440 и 390 с mock MAYA X и mock K3 просмотрены; исправлено: текст выбранного варианта сливался с фоном при наведении.

Ограничения: на физической MAYA X и K3 не проверено (нужен выбор устройства в браузере пользователем). Safari не поддерживает WebHID — там работает только витрина. Публикации нет.

## 2026-11-26 / первая проверка на физической MAYA X (только чтение)

Запрос: «ти сам перевірити не можеш? в мене усе підключено».

Выбор устройства в браузере требует клика пользователя, поэтому драйвер `src/services/hardware/maya.ts` (тот же код, что в интерфейсе) запущен в Node через временный адаптер на `node-hid` во временной папке (не зависимость проекта). Адаптер реализует open/close/sendFeatureReport/receiveFeatureReport поверх vendor-интерфейса 2 (usage page 0xFFFF). Отчёт 64 байта; Report ID 0 добавляется адаптером.

Результаты чтения:

- Кабель `373E:001C`: батарея 100%, не заряжается; polling 500 Hz, профиль 1; таблица DPI — одна ступень 800/800, активна 1; кнопки 1–5 — стандартные Left/Right/Middle/Back/Forward. Сырые ответы начинаются с `A1 00 02`.
- **Найдена ошибка:** ответ таблицы DPI указывает собственную длину `2 + 4 × count` (здесь `06`), а драйвер требовал запрошенные `0A` и отбрасывал ответ — «No valid device reading». Моки возвращали 2 ступени, где длина случайно совпадала. Исправлено; моки unit/e2e приведены к поведению железа; добавлен unit-тест с одной ступенью 800/800.
- 8K Dongle `373E:001E` при подключённой кабелем мыши отвечает на каждый запрос статусом `A0` с эхом команды и без данных. Добавлено понятное сообщение для донгла («мышь не связана с донглом, выберите кабельное подключение»). Значение `A0` выведено из наблюдения, не из документации.
- Keychron K3 `05AC:024F`: интерфейсы 0 (клавиатура) и 1 (consumer control, system control, клавиатура); vendor/raw-HID интерфейса нет — подтверждает отсутствие VIA.

Запись (polling, DPI, кнопки) на железе не выполнялась: требуется явное согласие пользователя на изменение настроек мыши.

Проверки: `npm run check` — **77/77 PASS**; `maya-battery` e2e — 5/5 PASS; `format:check` — PASS.

## 2026-11-27 / главная: две модели на сцене и обрезанное слово

Запрос: скриншот главной с «пофикси».

- **Две модели на сцене.** На скриншоте вместо GLB показаны запасные CSS-иллюстрации (WebGL или модель в браузере пользователя не загрузились). Воспроизведено с отключённым WebGL: открыть мышь → «назад» → навести на Keyboard — мышь остаётся видимой посреди сцены. Причина: закрытие split-сцены снимается только сигналом `onClosed` из WebGL-анимации; у иллюстрации его нет, устройство навсегда оставалось `is-split` и не становилось `is-dormant`. Исправлено в `PersistentDevices.tsx`: если у устройства нет готовой 3D-модели (`data-ready`), сцена закрывается сразу.
- **Обрезанное слово-контур** («KEYBOAR», «HEADPHONI»): блок `.hero-word` имеет `overflow: hidden`, а размер шрифта не зависел от ширины блока. Теперь блок — container, размер шрифта ограничен `100cqi / (символы × 0.54)`; число символов передаётся из `App.tsx` в `--chars`. При 1000 px «HEADPHONES» занимает 583 из 589 px.

Проверки: `npm run check` — **77/77 PASS**; `npm run test:e2e:production` — **16/16 PASS (5.4 мин)**; сценарий без WebGL — после исправления на сцене только текущее устройство. На браузере пользователя не перепроверено.

## 2026-11-27 / MAYA X через 8K-донгл: чтение и обратимая запись

Запрос: «пробуй робити основну частину, мишка підключена через донгл». Тот же драйвер `maya.ts` через временный адаптер `node-hid` (вне проекта), интерфейс 2 донгла `373E:001E`.

- **Чтение через донгл — PASS:** батарея 100%, не заряжается; 500 Hz, профиль 1; DPI одна ступень 800/800; кнопки 1–5 стандартные.
- **Запись (физически, с проверкой обратным чтением):** polling 500→1000 и 1000→500 — PASS (~0,7 с); DPI 800→850 и 850→800 — PASS (~0,9 с); кнопка 4 Back→Forward — изменение подтверждено чтением, возврат тоже применился.
- **Нестабильность донгла:** в трёх прогонах часть операций после записи падала — донгл на запрос профиля (`0x85`, только чтение) отвечал `A0` 15 раз подряд (1,5 с). Более долгое ожидание ответа не помогло, поэтому изменение откатано. В таких случаях драйвер честно сообщает «не удалось подтвердить», команду не повторяет. Значение `A0` — «донгл не получил ответ от мыши», выведено из наблюдения. Текст ошибки уточнён: может быть и по радио, не только при кабеле.
- После неудачного возврата DPI осталось 850 — вручную возвращено на 800 тем же драйвером. Последнее чтение перед отключением: 500 Hz, 800/800, кнопки 1–5 стандартные (исходное состояние).
- Во время опыта с повторной отправкой запросов донгл исчез из USB (отключён) — гипотеза «повторно отправлять запрос чтения при `A0`» не проверена.

Проверки: `npm run check` — **77/77 PASS**; `maya-battery` e2e — **5/5 PASS**. Через браузер (WebHID) запись не проверялась.

## 2026-11-29 / 8K-донгл: потерянные запросы и сон мыши — исправлено и проверено физически

Запрос: «давай доробим те що треба». Тот же драйвер `maya.ts` через временный адаптер `node-hid` (вне проекта), донгл `373E:001E`.

- После прошлого сбоя мышь двигала курсор, но на запросы отвечала только `A0`; перезапуск мыши выключателем вернул ответы. В сторонней реализации, проверенной на MAYA X 8K (HaloBattery `lamzu.py`), нет «рукопожатия», `A0` там тоже «нет ответа».
- Чтение: 40/40 запросов с первой попытки. После одной записи polling (500→1000 и 1000→500) второй запрос чтения получал `A0` все 5 опросов, а **повторная отправка того же запроса** — сразу `A1`. Воспроизведено дважды.
- Мышь засыпает без движения: через несколько минут покоя все запросы — `A0`; после движения пользователем — снова 40/40. Сайт в этом случае говорит «Move the mouse to wake it and read again».
- **Драйвер:** запросы чтения через донгл при сплошном `A0` отправляются повторно (до 3 раз); запись — ровно один раз, потерянное подтверждение (`A0`) не считается ошибкой, результат решает обратное чтение. Кабель не затронут. Три unit-теста: повтор чтения и лимит 3; без повтора по кабелю; запись один раз, успех только при совпадении readback.
- **Физическая обратимая запись через донгл, 3 цикла подряд:** polling 500→1000→500 (~0,7 с), DPI 800→850→800 (~0,9 с), кнопка 4 Back→Forward→Back (~1,5 с) — **18/18 PASS**, каждая подтверждена обратным чтением. В этих циклах `A0` не встретился, поэтому повторная отправка в них не понадобилась. Итог на мыши: 500 Hz, 800/800, кнопки 1–5 стандартные.
- `MAYA_PROTOCOL.md` дополнен правилом повторной отправки для донгла.

Не проверено: запись через сайт в Chrome (WebHID) — выбор устройства делает пользователь.

Проверки: `npm run check` — **80/80 PASS**; `maya-battery` e2e — **5/5 PASS**; `format:check` — PASS.

## 2026-11-29 / главная: одна кнопка подключения, сайт сам определяет устройство

Запрос: «переробимо дизайн сайту… красиві анімації які описують що там… не я вибирав пристрій… кнопку знизу просто, і сайт щоб сам розумів що я хочу змінити». Название, GLB-модели, IBM Plex Mono и минимализм сохранены.

- **Одна кнопка «Connect your device»** внизу левой колонки (на телефоне — закреплённая панель). Открывает выбор устройства браузера (`requestDevice`, только по нажатию); сайт определяет тип по данным HID: MAYA X или любая мышь → страница мыши, клавиатура → страница клавиатуры, неизвестное → сообщение без изменений. `useDevices.connect()` теперь возвращает выданное устройство.
- **Узнавание без запроса:** на главной вызывается `getDevices()` (без окна разрешения); если устройство уже разрешено, кнопка называет его («Open LAMZU …»), рядом «Another device».
- **Наушники** не HID — для них ссылка «Headphones? See audio outputs».
- **Анимации, описывающие возможности:** `DeviceSpecs` — справа сверху на сцене (на телефоне — в карточке) три строки на устройство; значения прокручиваются примерами (DPI 400→3200, 1000→8000 Hz, кнопки; клавиши, слои; выходы звука). Описано только то, что реально поддерживают панели; тест звука в коде отсутствует и не заявлен.
- **Сцена сама показывает устройства по очереди**, если 6 с нет движения указателя/клавиш; любое действие сбрасывает ожидание; при reduced motion — неподвижно.
- Убраны кнопки-стрелки «Choose …» у названий. Вручную устройство открывается кликом по 3D-модели («Open … controls»). Фокус после возврата — на кнопке подключения.
- Тесты: новый `connect.spec.ts` (MAYA X → мышь без отправки команд; клавиатура; известное устройство без запроса; неизвестное; отмена), в `site.spec.ts` — автопоказ и reduced motion; остальные e2e переведены на `openDevice`.
- Замечание о проверке: `test:e2e:production` проверяет готовую сборку `dist`, поэтому перед ним обязателен `npm run check` (сборка). Один прогон в этом этапе случайно шёл по старой сборке — повторён после сборки.

Не проверено: реальное окно выбора устройства в Chrome с физической мышью (выбор делает пользователь).

### Исправление: «Device permission is no longer available» на реальном 8K-донгле

Пользователь в Chrome получил ошибку в панели MAYA X. Причина: Chrome отдаёт один физический приёмник как несколько HIDDevice — по одному на USB-интерфейс (у 8K-донгла три: мышь, consumer control, vendor 0xFFFF). Сайт показывал их отдельными строками, брал не тот объект и искал разрешение только по идентичности объекта; кнопка подключения при нескольких выданных объектах не понимала, что выбрано.

- `browser.ts`: интерфейсы одного продукта объединяются в одну запись (по vendor/product/имени; интерфейс входит в группу, только если в ней ещё нет интерфейса той же формы — поэтому две одинаковые мыши остаются двумя). `findGrantedHid(id, prefer)` ищет среди всех интерфейсов того же продукта нужный драйверу; также находит продукт после переподключения. `productOf(id)`.
- MAYA X берёт интерфейс 0xFFFF с feature report 0; клавиатура VIA — 0xFF60/0x61.
- `connect()` сопоставляет выданные объекты по продукту, а не по количеству.
- Кнопка подключения больше не мигает спиннером от фонового поиска при заходе на главную; клик во время фонового поиска не теряется.
- «Another device» — полноразмерная кнопка с рамкой под основной.
- Автопоказ не переключает сцену, пока устройство возвращается со своей страницы (иначе модель «засыпала» на 0,2 % до конца возврата).
- Описание возможностей в карточках рендерится только на узких экранах (на широких — одно на сцене), чтобы не держать лишние таймеры анимаций.
- Тесты: e2e «приёмник из трёх интерфейсов — одна строка, чтение батареи только через vendor-интерфейс»; unit «один приёмник — одна запись, два одинаковых — две»; unit-тесты главной переписаны под одну кнопку. e2e-помощник `holdStage` имитирует присутствие, чтобы автопоказ не мешал медленным шагам программного WebGL; `scroll` прокручивает страницу, чтобы на телефоне подгрузилась нижняя модель (ленивая загрузка — так задумано); `opening` получил 150 с — при нагрузке системы (load average ≈ 11) он идёт ~1,7 мин.

Не проверено в Chrome пользователя после исправления.

## 2026-11-29 / автоматическое чтение, наушники Arctis Nova 5, чистый список выбора

Запрос: «сделай что бы был авторид… начинай добавлять мои наушники, и почисти мусор который выбивает в выборе устройства».

- **Автоматическое чтение MAYA X:** панель читает батарею, polling, DPI и кнопки один раз при открытии (чтение ничего не меняет). Запись — по-прежнему только по Apply с обратным чтением. Текст в панели изменён. e2e-тесты консоли переписаны: помощник `openRead` ждёт первое чтение и проверяет, что в нём только запросы (0x80+).
- **Список выбора устройства в Chrome:** вместо `filters: []` — фильтры: LAMZU (0x373E), Keychron (0x3434), SteelSeries (0x1038), любая мышь (1:2), любая клавиатура (1:6); исключение — vendor 0 (датчики Mac «cma», «gyro», «als», «las», встроенная клавиатура/трекпад, «Headset»). Проверено по списку HID-устройств этого Mac.
- **Наушники SteelSeries Arctis Nova 5** (`1038:2232`, подключены): распознаются как `headset`, кнопка подключения открывает страницу наушников; панель «Arctis Nova 5» при открытии читает батарею, зарядку, ChatMix и sidetone (только чтение; протокол и проверка — в HARDWARE_SUPPORT.md). Описание возможностей наушников на главной теперь про батарею, ChatMix и sidetone.
- Тесты: `tests/arctis.test.ts` (разбор реального ответа `b0 03 02 25 03 00 00`, выключенная гарнитура, неизвестный sidetone, только команды чтения); e2e — Nova 5 из трёх интерфейсов открывает наушники и показывает 37 %; фильтры выбора.

Не проверено: окно выбора в Chrome пользователя с новыми фильтрами и чтение наушников через WebHID в Chrome (физически проверено через node-hid тем же драйвером).

## 2026-11-29 / Arctis Nova 5: все настройки как в SteelSeries GG

Запрос: «добавь все те настройки для него что есть в проге которой его настраивают». Чтение на сайте в Chrome пользователя подтверждено скриншотом (34 %, не заряжается, sidetone выкл.).

- Протокол: HeadsetControl + разбор ответа `0x20` на физическом устройстве (подробно в HARDWARE_SUPPORT.md). Читаются и подтверждаются: эквалайзер (10 полос), громкость микрофона, sidetone, ограничитель громкости. Только отправка: свет индикатора микрофона и автовыключение.
- `arctis.ts`: `readNova` (статус + настройки), `applyNova` (свежее чтение должно совпасть с показанным → одна запись → сохранение → обратное чтение; при несовпадении — «не подтверждено», без повтора), `sendNova` для двух неподтверждаемых настроек. Исправлено до выпуска: сравнение шло по полному чтению (с батареей) против одних настроек и отвергало бы каждое изменение — найдено unit-тестом; теперь сравниваются только настройки; физически перепроверено с полным чтением.
- `HeadsetConsole.tsx`: батарея, ChatMix, эквалайзер (пресеты Flat/Bass/Voice/Bright, «Undo», 10 вертикальных ползунков с частотами из наушников), микрофон, sidetone, ограничитель — каждый с Apply и подтверждением; свет и автовыключение — «Send» с пометкой «Not confirmed by the headset». Пресеты — наши кривые, не из GG.
- Тесты: `tests/arctis.test.ts` (реальный ответ `0x20`, точные команды, сохранение, одна запись, устаревшие данные, неподтверждение, границы, отправка без чтения); e2e — sidetone 4 и пресет Bass через интерфейс, по одной записи каждого.
- Все настройки наушников пользователя после проверок возвращены к исходным (подтверждено побайтно).

Не проверено: изменения через сайт в Chrome пользователя; свет индикатора и автовыключение физически.

Проверки: `format:check` — PASS; `npm run check` (сборка + unit) — **90/90 PASS**; `npm run test:e2e:production` — **25/25 PASS (8,0 мин)**.

## 2026-11-29 / клавиатура: тестер клавиш и шпаргалка Fn для K3

Запрос: «теперь давай клавиатуру, подойдёт если они будут по блютуз?» → «давай обидва». Ответ про Bluetooth: у K3 (не Pro, `05AC:024F`) нет интерфейса настроек ни по кабелю, ни по Bluetooth — прошивка настраивается только сочетаниями Fn. Сейчас K3 не подключена (ни USB, ни Bluetooth).

- **Тестер клавиш** (`KeyTester.tsx`, только страница, ничего не сохраняется и не отправляется): поле с фокусом перехватывает все клавиши (Esc — тоже тестируемая клавиша; Esc дважды — выход из поля), подсвечивает схему и **нажимает клавишу на 3D-модели**. Схема из 83 клавиш сгенерирована из координат узлов `B03_Keycap_*` модели (`keyboardLayout.ts`), поэтому совпадает с 3D. Fn браузеру не виден — указано в интерфейсе.
- **3D:** `DeviceViewer` по событию `broke-key` опускает колпачок и надпись на 45 % высоты колпачка и возвращает при отпускании; при размонтировании всё возвращается.
- **Шпаргалка Fn для K3 V1/V2** (`FnGuide.tsx`) — только из официальной таблицы Keychron «K3 Key Combinations» (keychron.com/blogs/news/k3-key-combinations, прочитана через встроенный браузер, т.к. текст подгружается скриптом): Bluetooth 1–3 и сопряжение, подсветка/цвет/скорость/блокировка эффекта, батарея Fn+B с цветами, автосон, Insert/Delete, F-ряд ↔ мультимедиа, блокировка Win, сброс Fn+J+Z. При наведении/фокусе комбинация проигрывается на модели, у «удерживать 3 с» — полоса отсчёта. Клавиш Light и Win на модели нет — так и написано. Показывается, когда выбрана Keychron K3 (не Pro).
- Проверки наблюдаемого эффекта: e2e при неподвижной модели (reduced motion) — нажатие пробела меняет пиксели модели (локально, область 260×66 px), после отпускания кадр побайтно совпадает с исходным; Esc не уводит со страницы; Esc×2 выходит из поля. unit: соответствие кодов клавиш узлам модели, 83 клавиши в 6 рядах.

Не проверено: на физической K3 (не подключена) и сами Fn-сочетания на клавиатуре.

### Исправления по скриншотам: K3 «cannot tell what it is», один пункт на странице наушников

- **K3 через кнопку подключения** давала «BROKE cannot tell what it is»: Chrome убирает из общего устройства защищённые коллекции (набор текста, указатель), и K3 приходит только с коллекцией медиаклавиш. Теперь, если коллекции ничего не говорят, тип определяется по названию (`keychron`/`keyboard` → клавиатура, `mouse` → мышь, `headset`/`arctis` → наушники). Это только выбор страницы; драйверы по-прежнему проверяют точные ID и интерфейсы.
- **Страница наушников**: при распознанной гарнитуре показывается только она (без анонимного «Audio output · name hidden by browser»). На любой странице устройства единственный распознанный пункт выбирается автоматически — панель открывается без лишнего клика.
- e2e: K3 только с медиа-коллекцией → страница клавиатуры и шпаргалка Fn, без ошибки; страница наушников — один пункт, панель читает 37 % сама.

Проверки после исправлений: unit **92/92 PASS**; e2e connect/compatibility/keyboard-settings **15/15**, maya-battery **5/5** (два теста переведены на включение медленного открытия до загрузки страницы — единственный устройство теперь выбирается сразу).

## 2026-11-29 / ATK / VXE (hub.atk.pro) — первое семейство из «всех настраиваемых устройств»

Запрос: добавить возможности hub.atk.pro и всех настраиваемых мышей/клавиатур/наушников со специфичными настройками из протоколов и официальных программ. Согласовано с пользователем: идём по семействам протоколов, начиная с ATK/VXE; устройства ATK у пользователя нет.

- Список моделей — из WebHID-фильтров hub.atk.pro (`atkDevices.ts`): ff04 — 154 модели (управляются), ff05 — 78 (только распознаются).
- Драйвер `atk.ts` и панель `AtkConsole.tsx`: батарея, частота опроса, активная DPI-ступень и X/Y каждой ступени, debounce, режим сенсора, motion sync, angle snapping, ripple control, сон. Чтение при открытии; каждое изменение — одна запись блока и обратное чтение. Подробности и источники — HARDWARE_SUPPORT.md.
- Распознавание: vendor `0x373B`/`0x3554` добавлены в фильтр выбора Chrome; ATK/VXE → страница мыши; ff05 → честная панель «новый протокол, используйте hub.atk.pro», без команд.
- Тесты: unit `tests/atk.test.ts` — пакеты байт в байт как у madr, чтение, изменение одного значения без затрагивания соседних (motion sync, режим сенсора), сон в двух местах, устаревшее состояние, неподтверждённая запись, битые пары, неверные значения без обращения к мыши; e2e `atk.spec.ts` — подключение → чтение → debounce 2 мс с подтверждением; ff05 — ни одной команды.

Не проверено физически: всё семейство ATK/VXE.

## 2026-11-30 / VIA / QMK — любые клавиатуры из каталога VIA

Запрос: «давай дальше VIA клавиатуры».

- `via.ts` (сеанс VIA: версия, слои, чтение слоя блоками, клавиша с проверкой, значения меню, сохранение), `viaDefinitions.ts` (каталог usevia.app, раскладка по умолчанию, встроенные и свои меню, условия showIf только из чисел и сравнений), `ViaConsole.tsx` (раскладка по определению, слои, выбор назначения, меню модели). `Device.via` — есть ли у продукта интерфейс VIA. Подробности — HARDWARE_SUPPORT.md.
- Источники: документация VIA (caniusevia.com: specification, custom_ui, built_in_menus, layouts), QMK `quantum/via.h` и `quantum/via.c` (раскладка байтов).
- Исправлено по ходу: кнопка подключения ждала фоновый поиск устройств до открытия окна выбора; Chrome открывает его только пока клик считается жестом пользователя — теперь окно открывается сразу, ожидание после.
- Тесты: unit `tests/via.test.ts` (раскладка по умолчанию, меню каналов 3/4, v2 без меню, showIf, имена кодов, чтение слоя блоками ≤ 28 байт, клавиша с проверкой, значения и сохранение, загрузка v3/v2/нет); e2e `via.spec.ts` (каталог VIA подменён локально: подключение → раскладка → A→Esc с подтверждением → яркость 200 с сохранением, канал 3).

Не проверено физически.

### Полный прогон и исправление

- Полный `test:e2e:production`: 31/32 PASS; упал `via.spec` — панель дольше 5 с показывала «Loading … from usevia.app» (машина под нагрузкой). Отсюда реальная доработка: загрузка определения VIA ограничена 10 с (`AbortSignal.timeout`), затем понятная ошибка вместо вечной загрузки.
- Ожидания в `via.spec` увеличены до 15 с: на холодной странице тестовый браузер ещё декодирует 3D-модели программным WebGL. После этого `via.spec` 3/3 PASS подряд; unit 108/108.

## 2026-11-30 / Logitech HID++ 2.0

Запрос: добавлять устройства всех брендов с настройками (Razer, Logitech и т. д.), проверяя каждое без настоящего устройства (имитации по правилам протокола) и коммитя каждое семейство.

- `logitech.ts`, `LogitechConsole.tsx`; распознавание Logitech с интерфейсом HID++ (и приёмников) — `Device.hidpp`; Logitech в фильтре выбора Chrome. Панель на странице мыши и клавиатуры, показывает только функции, которые устройство само перечисляет.
- Тесты: unit `tests/logitech.test.ts` — список DPI с шагами, приёмник со слотом 2 (слот 1 отвечает ошибкой), чтение всех функций, точные запросы (DPI 1600 → `[2, idx, 0x3B, 0, 0x06, 0x40]`), частота 4000 Гц, SmartShift, колесо (бит target сохранён), onboard-режим игнорирует DPI → сообщение о host-режиме, отказ в значении вне списка без запроса, устройство на `0xFF`. e2e `logitech.spec.ts` — приёмник → мышь G305 → батарея, частота, DPI 800→1600 с подтверждением, одна запись.
- Проверки: unit 113/113, format PASS, e2e connect/via/keyboard-tester/maya-battery/logitech PASS.

Не проверено физически.

## 2026-11-30 / Razer (OpenRazer)

- `razer.ts`, `RazerConsole.tsx`; `Device.razer`; Razer в фильтре выбора. Подробности — HARDWARE_SUPPORT.md.
- Исправлено до выпуска: панель отправляла эффект каждой подсветке отдельной операцией, а защита «одна операция за раз» пропустила бы все кроме первой — теперь все в одном соединении.
- Тесты: unit `tests/razer.test.ts` — контрольная сумма на примере из OpenRazer, подбор transaction id (0x1F не отвечает → 0x3F), статус «занято», чтение, DPI (точные байты `07 04 05 01 0C 80 09 60`), HyperPolling 4000 Гц (код 0x02), сон, порог, яркость, отказ для отсутствующей подсветки и неверной частоты, неподтверждённая запись, байты статичного цвета. e2e `razer.spec.ts` — DeathAdder V2: распознан, частота 1000, батареи нет (не показана), DPI 800→1800, одна запись.

Не проверено физически.

## 2026-11-30 / гарнитуры HeadsetControl: Arctis 7/1/Nova 7, HyperX Cloud Alpha Wireless

- `headsets.ts` (описания моделей + общий движок), `HeadsetSpecConsole.tsx`; распознавание как наушники; HP/HyperX в фильтре выбора.
- Тесты: unit `tests/headsets.test.ts` — модели по ID (Nova 5 остаётся своим драйвером), Arctis 7 (батарея, ChatMix 0/223 → 100/50, sidetone + сохранение, длина пакета 30, подсветка), Arctis 1 выключена → «offline», Nova 7 (процент и шкала 0–4, зарядка, ChatMix, сохранение только у Gen 2), HyperX (отчёт 0x21, sidetone в два шага, подсказки), отказ вне диапазона без отправки. e2e `headsets.spec.ts` — Nova 7: страница наушников, батарея 62, ChatMix 55/45, sidetone 2 отправлен с `00 09`, помечен как неподтверждённый.
- Общий лимит ожидания e2e поднят до 10 с (`playwright.config.ts`): первый тест прогона на холодной странице ждал дольше 5 с из-за программного WebGL.

Не проверено физически.

## 2026-11-30 / мыши SteelSeries (rivalcfg): Rival 3, Aerox 3

- `steelseriesMice.ts`, `SteelMouseConsole.tsx`; распознавание как мыши.
- Попытка разобрать профили rivalcfg выполнением загруженного кода была запрещена системой безопасности — правильно; профили прочитаны как текст.
- Тесты: unit `tests/steelseries-mice.test.ts` — байты как у rivalcfg (по умолчанию «800, 1600» на Rival 3 → `0B 00 02 01 12 24`), частота, цвета (суффикс `64` у Rival 3, нули у Aerox 3), отказы, отправка настройки и команды сохранения, дополнение до 64 байт.

Не проверено физически.

## 2026-11-30 / ещё гарнитуры: HyperX Cloud II Wireless, Cloud III, Corsair Void

Запрос: «давай дальше інші бренди».

- Движок гарнитур расширен: чтение батареи из нескольких запросов, чтение автовыключения (тогда изменение подтверждается), запись feature-отчётами, сопоставление интерфейса по feature-отчёту. Описания трёх моделей — HARDWARE_SUPPORT.md.
- Найдено тестом и исправлено: для нумерованных отчётов движок требовал ответ с тем же номером, что и запрос; HeadsetControl читает следующий отчёт без проверки, а номер ответа Corsair в источнике не указан — теперь так же (одна команда за раз). Эхо-проверка оставлена для отчёта 0 (подтверждена на физических Nova 5).
- Не взяты пока: Razer BlackShark V2 Pro (многошаговый обмен с кэшем) и HyperX Cloud Flight (батарея через напряжение и калибровку) — чтобы не упрощать их наугад; sidetone Corsair (другой интерфейс).
- Тесты: unit `tests/headsets.test.ts` +4: Cloud II (батарея из двух запросов, автовыключение 20→30 с подтверждением, неподтверждение → ошибка), Cloud III (feature 0x20, 61 байт, ничего в output), Corsair (offline, флаг микрофона снят, подсветка).

Не проверено физически.

## 2026-11-30 / проверка качества на GitHub

- Обнаружено: workflow «Web quality checks» падал на GitHub с первой публикации (все 3 запуска), локально всё проходило. Причина — исчерпанные лимиты времени: у раннеров GitHub нет GPU, 3D-модели рисуются программно в разы медленнее. Публикация сайта (отдельный workflow) проходила — сайт был актуален.
- Исправлено только для CI (`process.env.CI`): ожидания 30 с, тест 180 с, по 2 повтора; собственные лимиты тестов ×3. Локальные правила не изменились.
- Второй запуск на GitHub: 31 PASS, 4 стабильных падения. Тесты панели MAYA X: программный WebGL так грузит процессор раннера, что таймауты драйвера (рассчитаны на настоящий USB) истекали раньше ответа имитации; автопоказ сцены запаздывал > 9 с. Исправлено только для CI: в тестах протокола MAYA X модели остаются иллюстрациями (WebGL отключён в тесте — 3D там не проверяется; подсветка деталей модели и ожидание готовой 3D-модели проверяются локальным прогоном), ожидание автопоказа на CI 30 с. Таймауты драйвера не менялись. Проверено локально в обоих режимах (`CI=1`: 5/5; обычный: maya 5/5, site 8/8).
- Третий запуск: снова падения, но уже других тестов (всё, что грузит 3D на перегруженном раннере, нестабильно). Вместо точечных заплаток — честное разделение: тесты протоколов устройств (connect, MAYA X, ATK, Logitech, Razer, гарнитуры, VIA, клавиатура) на CI идут без WebGL (`noWebGlOnCI`), тесты 3D-анимаций (lab, opening, hover, scroll, главный тест сайта, нажатие клавиши на 3D-клавиатуре) на CI пропускаются с пояснением (`needsGpu`) и проверяются локально. Локально: CI-режим `CI=1` — 29 PASS, 6 пропущено (1,2 мин); обычный — **35/35 PASS (6,7 мин)**, unit 132/132.

## 2026-11-30 / мыши SteelSeries: все профили rivalcfg

Запрос: «у мене немає таких пристроїв, треба щоб ти сам її емулював або зробив чисто на протоколах, також думаючи про специфіку того».

- `rivalcfg.json` (новый, данные 30 профилей / 71 id), `steelseriesMice.ts` переписан в общий движок по обработчикам rivalcfg, `SteelMouseConsole.tsx` строит элементы из профиля модели (выбор, цвет, ползунок, пресеты DPI, действие), батарея — где описана.
- Специфика моделей: задержка 50 мс, флаг 0x40 и ответ 64 байта в беспроводном режиме, две формы батареи, длина пакета модели (Rival 110 — 32), feature-отчёты у старых моделей.
- Найдено тестом и исправлено: у Aerox/Rival 3 Gen 2 значения «Default lighting» — два байта (rivalcfg склеивает их `merge_bytes`); у Rival 650 таблица высоты отрыва задана прямо в профиле, а не именем таблицы сенсора. Убран пропуск 0 DPI в поиске ближайшего — в rivalcfg его нет (в таблицах 0 и не встречается).
- Тесты: unit `tests/steelseries-mice.test.ts` (9): 30/71, кодирование значения по умолчанию у каждой настройки каждого профиля (байты 0–255, команда в начале), округление range, точные байты (Rival 3 DPI `0B 00 02 01 12 24`, ближайшее 850 → 800, цвет с суффиксом `64`, флаг 0x40, реактивный цвет вкл/выкл, Rival 650 `20 01 5B 5F`), отказы, отправка + сохранение с интервалом (Kinzu v2), беспроводная отправка, обе формы батареи и отказы. e2e `steelseries-mice.spec.ts` — эмулированный приёмник Aerox 3 Wireless: распознан, батарея 80 %, «Buttons mapping» в списке не предлагаемого, частота 500 → `6B 01`, затем `51 00`.

Не проверено физически — только эмуляция по rivalcfg.

## 2026-11-30 / гарнитуры: Arctis 7+, Nova 3, Nova Pro Wireless, эквалайзер

- `headsets.ts`: три модели, общие пресеты и свой эквалайзер (0,5 дБ шаг, проверка числа полос и диапазона), произвольные уровни (громкость микрофона, индикатор mute), `hcMap` — как `map` HeadsetControl (усечение). `HeadsetSpecConsole.tsx`: модули «Equaliser preset», «Custom equaliser», уровни; заметка для гарнитур без чтения.
- Пресеты описаны в дБ, а не скопированными байтами; тест сверяет результат с сырыми байтами из источника для всех 8 пресетов Arctis 7+ и Nova 3 — совпали.
- Arctis 9 и Arctis Pro Wireless не добавлены: из источника не определить, первый байт команды — номер отчёта или данные (интерфейс без usage page). Подробнее — HARDWARE_SUPPORT.md.
- Тесты: unit `tests/headsets.test.ts` +3 (Arctis 7+: уровень 0–4, выключена, ChatMix, пресеты, свой EQ и отказы; Nova 3: всё feature 6 длиной 63, пресеты, EQ без сохранения, микрофон и индикатор, отказ 4; Nova Pro: батарея 62/100/выключена, коды автовыключения, пресет, подсветка 1, свой EQ). e2e `headsets.spec.ts` +1 — Nova 3: нет батареи, пресет Bass `33 1C 19 11 14 14 14` и индикатор 2, каждый с `06 09`, ни одного output-отчёта.

Не проверено физически — только эмуляция по HeadsetControl.

## 2026-11-30 / мыши ASUS ROG / TUF (libratbag)

Запрос: «давай дальше інші бренди».

- Выбор: из libratbag (свежий клон, 1aec93b) больше всего неохваченных моделей у ASUS (23 файла), дальше — SinoWealth (Glorious и др.). Arctis 9 / Pro Wireless по-прежнему не берутся (неоднозначный номер отчёта).
- Новое: `asusMice.json` (данные), `asus.ts` (протокол: чтение профиля, DPI, частоты, отклика, привязки, подсветки; запись + сохранение + чтение назад; приёмник Omni), `AsusConsole.tsx`; ASUS в фильтре выбора и как мышь; панель на странице мыши.
- Интерфейс выбирается только если вендорская коллекция объявляет отчёт 0 (у Omni — 3): если у реальной мыши окажутся нумерованные отчёты, панель не откроет соединение вместо того, чтобы слать наугад.
- Тесты: unit `tests/asus.test.ts` (11) на эмуляторе мыши, хранящей настройки в раскладке libratbag: модели по ID, выбор интерфейса, Chakram Core (удвоение DPI, байт профиля Strix, прошивка, 64-байтовые запросы), DPI 1200 → `51 31 00 00 0B 00` + сохранение + подтверждение, номера полей для 2 и 4 пресетов, Gladius II, Strix Impact III (SETTINGS_V2, LED_V2, частота `& 7`), Chakram X (X/Y), Omni (отчёт 3, 63 байта, серийный номер, неизвестная мышь), сон `FF AA`, неподтверждённая запись, неверный DPI без отправки, молчание, профиль без сохранения. e2e `asus.spec.ts` — эмулированный Chakram Core: распознан, DPI 800, частота 1000 → 500 (`51 31 04 00 02 00`, одно сохранение), прочитано 500.

Не проверено физически — только эмуляция по libratbag.

## 2026-11-30 / мыши на SinoWealth (libratbag)

Запрос: «давай дальше інші бренди».

- Новое: `sinowealthMice.json`, `sinowealth.ts`, `SinoConsole.tsx`; вендоры 0x258A и 0x3794 в фильтре выбора и как мышь.
- Сначала размер блока при дополненном отчёте определялся по нулевому хвосту — это была догадка, а не источник; заменено честным правилом: чтение всегда, запись блока только при точной длине 123–167.
- Найдено тестом: ожидание в тесте было ошибочным (выключенный слот сохраняет старый байт) — исправлен тест, не код.
- Тесты: unit `tests/sinowealth.test.ts` (9) на эмуляторе с блоком в раскладке C-структуры: 7 продуктов / 11 моделей; Model O (+1 для PMW3360, порядок RBG, яркость/скорость); общий ID с разными прошивками и отказ для неизвестной; частота — весь блок, байт 3 = 123, остальное не изменено; слоты DPI (маска, число, активный, отказ 12100); дыхание и выключение подсветки; мышь без подсветки не трогается; дребезг, профиль и «длинный» отчёт 6 (блок профиля 2 `06 21 00 9F`), мышь без команды дребезга; дополненный блок — чтение да, запись нет; неподтверждённая запись. e2e `sinowealth.spec.ts` — Glorious Model O: модель по прошивке, DPI 400, без подсветки, частота 1000 → 250 (`04 11 00 7B`, байт 10 = 2), прочитано 250.

Не проверено физически — только эмуляция по libratbag.

## 2026-11-30 / история на GitHub без соавторства Claude

Запрос: «убери себя из каллаборации в проэкте на гитхабе».

- Claude не был среди collaborators репозитория (там только bbrokersha); он показывался из-за строки `Co-Authored-By: Claude` во всех 21 коммите. Кроме того, автор коммитов был `dollm <youremail@example.com>`, и GitHub привязал этот адрес-заглушку к чужому аккаунту.
- С подтверждения пользователя история переписана (`git filter-branch`): строки соавторства удалены, автор — bbrokersha с адресом GitHub noreply; код не изменился (деревья совпадают). `main` отправлен с `--force-with-lease`. Для будущих коммитов автор задан в настройках этого репозитория (не глобально). Резервные теги `backup-before-rewrite-*` оставлены локально.

## 2026-12-05 / новые мыши ATK / VXE (ff05)

Запрос: «продовжуй покращувати сайт та все робити, добав ще мишки які я гвоорив раніше, та зроби так щоб вони працювали, навіть якщо тереба буде робити віртуальний тест мишка-роби. перед закінченням ліміту зупинись».

- 78 моделей ff05 раньше только распознавались. Нашлись два открытых описания протокола (atkctl, OpenATK) — реализован драйвер `atkNk.ts`, панель `AtkNkConsole.tsx` вместо заглушки, 19 приёмников в `atkDevices.ts` и фильтрах.
- Исправлено попутно: поля X/Y в редакторе DPI без кнопки связки имели разную ширину (`globals.css`).
- Тесты: `tests/atk-nk.test.ts` (8) на эмулируемой мыши (проверяет checksum, длины, target; отвечает в записанной раскладке): чтение без записей; мышь за приёмником и имя по CID/MID; приёмник без мыши; каждая настройка — одна команда и обратное чтение; отказы без записи; повтор, отклонение, неподтверждённая запись. `tests/e2e/atk-nk.spec.ts` — приёмник NK NANO: чтение, 4000 Гц, ступень DPI 3. Старый тест «ff05 не получает команд» удалён.
- Команды: `npm run check`, `npx prettier --check .`, `npm run test:e2e:production` (результаты — в конце раздела).
- Сбои: первый прогон e2e с 3D падал на кнопке подключения (в системе работала игра, GPU занят); без WebGL те же тесты прошли.

Не проверено физически — только эмуляция. Известное ограничение: Compx A9 Ultra (0x1119, список ff04) по atkctl принимает запросы только как feature report и кодирует DPI иначе, а драйвер ff04 читает через output report — эта модель, вероятно, не прочитается (без успешного чтения BROKE ничего не пишет).

Результаты: `npm run check` — tsc, сборка, 168 unit-тестов пройдены; `prettier --check` — чисто. `npm run test:e2e:production` с 3D при занятом GPU (запущена игра): 16 пройдено, 23 упали по таймаутам за 18,7 мин. Тот же набор без WebGL (`CI=1`): 33 пройдено, 6 3D-тестов пропущено — то есть 3D в этом этапе локально не проверено (3D-код не менялся).

После push CI упал на `npm audit`: критичное предупреждение для транзитивного `cross-spawn` 7.0.6. `npm audit fix --package-lock-only` поднял его до 7.1.2 (меняется только lock-файл), аудит: 0 уязвимостей.

## 2026-12-06 / ATK ff04: формат DPI по сенсору и приёмники

Запрос тот же («продовжуй покращувати сайт та все робити…»).

- Найдено при проверке источников: драйвер ff04 считал DPI по формату MAD R для всех 154 моделей. Для моделей с PAW3950 Ultra и PAW3955 это неверное чтение и неверная запись (например, 800 DPI показывалось бы как 4000).
- Исправлено: `atk.ts` (форматы A/B/M, неизвестный — без DPI), `atkSensors.json`, `AtkConsole.tsx`, 37 приёмников в `atkDevices.ts`.
- Тесты: 4 новых в `tests/atk.test.ts` на эмуляторе (PAW3950 Ultra; PAW3955; неизвестный формат без записей; приёмник: ID мыши, неизвестный ID, мышь не подключена).
- Ограничение: Compx A9 Ultra (0x1119) по atkctl принимает запросы только feature report; драйвер выбирает тип отчёта по тому, что объявляет коллекция, физически это не проверено.

Проверки: `npm run check` — 172 unit-теста пройдены, prettier чист. e2e без WebGL: 32 пройдено, 6 пропущено, 1 (K3) упал с сообщением «3D model unavailable» при занятом GPU.

## 2026-12-06 / мыши WLmouse, LAMZU, Hitscan

Запрос: «продовжуй додавати інші бренди мишок, перед закінченням ліміту зупинись».

- Файлы: `src/services/hardware/xvi.ts`, `xviMice.json`, `src/components/controls/XviConsole.tsx`, `App.tsx`, `services/browser.ts`, `tests/xvi.test.ts`, `tests/e2e/xvi.spec.ts`.
- Перед коммитом сверка с источниками изменила объём: у Hitscan убраны переключение ступени, батарея, debounce и частоты выше 1000 Гц; у LAMZU — lift-off, переключатели, debounce и сон (opcode-таблица не расшифрована). Добавлено: 16 читается как 1000 Гц; lift-off не пишется при неизвестном режиме.
- Тесты на эмулируемой мыши: `tests/xvi.test.ts` (7) и один e2e (WLmouse HUAN).
- Не проверено физически. Команды и результаты — ниже.

Результаты: `npm run check` — 179 unit-тестов пройдено; `prettier --check` чисто; e2e без WebGL: 34 пройдено, 6 3D-тестов пропущено (3D локально не проверялось, 3D-код не менялся).

## 2026-12-06 / мыши Rapoo VT

Запрос тот же («продовжуй додавати інші бренди мишок…»).

- Файлы: `src/services/hardware/rapoo.ts`, `rapooMice.json`, `src/components/controls/RapooConsole.tsx`, `console.tsx` (общий `Choice`, раньше в XviConsole), `App.tsx`, `services/browser.ts`, `tests/rapoo.test.ts`, `tests/e2e/rapoo.spec.ts`.
- Report ID в ответе feature report отрезается, если браузер ставит его первым (источник на устройстве не проверен).
- Не проверено физически — только эмулируемая мышь.

Результаты: `npm run check` — 183 unit-теста пройдено; prettier чисто; e2e без WebGL: 35 пройдено, 6 3D пропущено.

## 2026-12-06 / мыши Finalmouse

Запрос тот же. Файлы: `finalmouse.ts`, `FinalmouseConsole.tsx`, `App.tsx`, `services/browser.ts`, `tests/finalmouse.test.ts` (4, эмулируемая мышь). Есть e2e `tests/e2e/finalmouse.spec.ts`. Не проверено физически.

Результаты: 187 unit-тестов пройдено; prettier чисто; e2e без WebGL: 36 пройдено, 6 3D пропущено.

## 2026-12-06 / RAWM Leviathan V4 GT

Тот же 64-байтный протокол: две записи в `xviMice.json`, бренд RAWM в `xvi.ts`, тест на эмуляторе в `tests/xvi.test.ts`. Не проверено физически.

## 2026-12-06 / мыши G-Wolves

Тот же запрос. Файлы: `gwolves.ts`, `GWolvesConsole.tsx`, `App.tsx`, `services/browser.ts`, `tests/gwolves.test.ts` (4, эмулируемая мышь). Браузерный e2e: `tests/e2e/gwolves.spec.ts`. Не проверено физически.

Результаты: 192 unit-теста пройдено; e2e без WebGL: 36 пройдено, 6 3D пропущено.

## 2026-12-06 / мыши Pulsar и исправление контрольной суммы ATK

Запрос: «Так, спробуй Pulsar».

- Файлы: `pulsar.ts`, `pulsarMice.json`, `PulsarConsole.tsx`, `App.tsx`, `services/browser.ts`, `tests/pulsar.test.ts` (5), `tests/e2e/pulsar.spec.ts`, `atk.ts`, `tests/atk.test.ts`.
- Заметок OpenATK не хватало для кодировки значений, поэтому прочитан (как текст, без запуска у нас) код и JSON официальной страницы bbb.pulsar.gg/cMouse.
- Найдено при тестах: `atkPacket` считал контрольную сумму неверно для адресов памяти выше 255. Это затрагивало чтение и запись DPI на ATK/VXE ff04 с PAW3955 (строки с `0x1B00`). Исправлено, добавлен регрессионный тест.
- Не проверено физически — только эмулируемая мышь.

Результаты: `npm run check` — 198 unit-тестов пройдено; `prettier --check` чисто; `CI=1 npx playwright test -c playwright.production.config.ts --workers=2` — 38 пройдено, 6 3D пропущено (3D-код не менялся).
Следующий шаг: проверка на настоящих устройствах; MCHOSE — только после разбора кода производителя.

## 2026-12-06 / мыши MCHOSE

Запрос: «Так, берись».

- Файлы: `mchose.ts`, `MchoseConsole.tsx`, `App.tsx`, `services/browser.ts`, `tests/mchose.test.ts` (5), `tests/e2e/mchose.spec.ts`.
- В заметках OpenATK не было раскладки настроек, поэтому прочитан (как текст) код официальной страницы.
- Выбор ступени DPI повторяет действие страницы: запись значения ступени (`0x0104`). Что мышь при этом делает её активной — вывод из кода страницы, на устройстве не проверено; панель подтверждает это повторным чтением.
- Не проверено физически — только эмулируемая мышь.

Результаты: `npm run check` — 204 unit-теста пройдено; `prettier --check` чисто; `CI=1 npx playwright test -c playwright.production.config.ts --workers=2` — 39 пройдено, 6 3D пропущено (3D-код не менялся).
Следующий шаг: проверка на настоящих устройствах.

## 2026-12-06 / запасная картинка устройства без 3D

Запрос: «Так, виправ» (наложение картинки на панель).

- Причина: в разделённом виде слой устройства занимает весь экран; живая модель кадрируется в левую половину внутри WebGL, а запасная иллюстрация центрировалась по всему экрану. Это происходило и в обычном окне (проверено 1440×900 и 901×700, все три устройства), а не только на скриншоте всей страницы.
- Файлы: `globals.css` (запасной вид ограничен левой половиной; строка «parts · auto-rotate» скрыта, когда модели нет), `tests/e2e/compatibility.spec.ts`, `tests/e2e/lab.spec.ts`.
- Ошибки по ходу: после сдвига сообщение наложилось на нижнюю строку; первое правило скрытия задевало и живой 3D-вид, потому что R3F держит копию запасного содержимого внутри `<canvas>`. Оба исправлены, добавлены проверки.
- Результаты: новая проверка до исправления падала (922 > 720); `npm run check` — 204 unit-теста; `prettier --check` чисто; `npx playwright test` — 45 пройдено (с 3D, до добавления проверки в `lab.spec.ts`), затем `lab.spec.ts` и `compatibility.spec.ts` — 5 пройдено; production без WebGL — 39 пройдено, 6 3D пропущено.
- Ограничение: проверено только в Chromium; в Safari не открывалось.

## 2026-12-06 / мыши Endgame Gear

Запрос: «продовжуй додавати інші бренди мишок, перед закінченням ліміту закоміть».

- Файлы: `endgame.ts`, `EggConsole.tsx`, `App.tsx`, `services/browser.ts`, `tests/endgame.test.ts` (5), `tests/e2e/endgame.spec.ts`, `HARDWARE_SUPPORT.md`.
- Источник: библиотека OpenMouse mouse-protocol (AGPL-3.0, `9ad3834`), прочитана как текст, код не копировался и не запускался.
- Заявлены только провідные 8K-модели. Запись строже источника: блок, прочитанный не полностью, не переписывается; запись отправляется один раз.
- По ходу: пять списков фильтра кликов делали панель слишком длинной; объединены в один модуль с выбором кнопки.
- Не проверено физически — только эмулируемая мышь.

Результаты: `npm run check` — 209 unit-тестов; `prettier --check` чисто; production без WebGL — 40 пройдено, 6 3D пропущено (3D-код не менялся).
Следующий шаг: Corsair (bragi) или мыши Keychron из того же источника; проверка на настоящих устройствах.

## 2026-12-06 / мыши Scyrox

Тот же запрос. Файлы: `scyrox.ts`, `pulsar.ts`, `PulsarConsole.tsx`, `App.tsx`, `services/browser.ts`, `tests/pulsar.test.ts`, `HARDWARE_SUPPORT.md`.

- Протокол совпадает с Pulsar, поэтому драйвер расширен, а не скопирован. Corsair отложен: всего две модели, и живой DPI не сохраняется в мыши.
- Не проверено физически — только эмулируемая мышь.

Результаты: `npm run check` — 210 unit-тестов; `prettier --check` чисто; production без WebGL — 40 пройдено, 6 3D пропущено (3D-код не менялся).
Следующий шаг: мыши Keychron или Cooler Master из того же источника; проверка на настоящих устройствах.

Ошибка по ходу: `connect.spec.ts` «K3 … media keys» падал 3 из 3 в production без WebGL, в том числе без этих изменений: запасная 3D-надпись тоже `alert`. Проверка теперь не считает эту надпись ошибкой панели.

## 2026-12-06 / мыши Keychron

Запрос: «роби дальше» (продолжать добавлять бренды мышей).

- Файлы: `keychronMouse.ts`, `keychronMice.json`, `KeychronMouseConsole.tsx`, `App.tsx`, `services/browser.ts`, `tests/keychronMouse.test.ts` (5), `tests/e2e/keychron-mouse.spec.ts`, `HARDWARE_SUPPORT.md`.
- Источник: библиотека OpenMouse mouse-protocol (AGPL-3.0, `9ad3834`), прочитана как текст; таблица PID собрана из неё скриптом.
- Не записываются: сон (путь записи не подтверждён), DPI и частота при раздельном хранении (другой формат).
- Ошибки по ходу: две ошибки типов (в драйвере и в браузерном тесте), обе найдены `tsc` и исправлены.
- Не проверено физически — только эмулируемая мышь.

Результаты: `npm run check` — 215 unit-тестов; `npm run build` и `prettier --check` чисто; production без WebGL — 41 пройден, 6 3D пропущено (3D-код не менялся).
Следующий шаг: мыши Cooler Master или другие семейства из того же источника; проверка на настоящих устройствах.

## 2026-12-06 / новая главная (десктоп), не закоммичено

Запрос: убрать линейку и надписи со скриншотов, «зробити абсолютно новим» дизайн.

- Файлы: `App.tsx`, `PersistentDevices.tsx`, `globals.css`, `tests/e2e/connect.spec.ts`. Ветка `redesign/clean-home`.
- Убрано: линейка у шва, «Just you and your gear.», «LESS, BUT BETTER.», «Made for your everyday.», «Private by design», «Recognised from last time…».
- Новая главная ≥901px: устройство по центру на всю ширину, контурное имя за ним, индекс из трёх сегментов сверху, кнопка подключения справа сверху, заголовок и показатели внизу. Узкая раскладка (<901px) не менялась.
- Ошибка по ходу: широкая сцена модели перекрывала ссылку «Headphones? See audio outputs» (два теста зависали на клике); панель подключения поднята над сценой.
- Проверка: `npm run check` — 215 unit-тестов; сборка чисто; production без WebGL — 41 пройден, 6 3D пропущено. 3D-тесты (lab, opening, scroll) в этой среде падают и на базовой ветке без моих изменений, поэтому 3D проверено только глазами в браузере (три устройства, 1440×900 и 1280×720).

## 2026-12-06 / главная, второй вариант: тише и теплее (не закоммичено)

- Запрос: «всё равно слишком перегружено, возможно цвета поменяй, попробуй что-то новое, но чтобы выглядело как премиальный проект».
- Файлы: `src/styles/globals.css` (блок «Home, quiet layout (desktop)» заменил предыдущий).
- Что убрано с десктопной главной: рамки-линии, контурное слово за моделью, блок из трёх показателей, подзаголовок, номера у вкладок, большой заголовок.
- Что осталось: три названия устройств сверху с латунным подчёркиванием текущего, овальная кнопка подключения справа (контур, при наведении заливка), модель по центру, одна строка снизу.
- Палитра: тёплый графит (фон с мягким радиальным светом), слоновая кость для текста, один приглушённый латунный акцент (#c9ab72). Остальной сайт и страница устройства не менялись.
- Проверки: `npm run build`, 41 браузерный тест прошёл (6 пропущено без WebGL). Внешний вид проверен в браузере на 1440×900.
- Ограничения: мобильная версия и страница настройки не переработаны; латунный акцент слегка выходит за строгую монохромность, решение за владельцем.

## 2026-12-06 / главная, третий вариант: холодная палитра, без эффекта шифрования (не закоммичено)

- Запрос: убрать эффект с буквами при наведении на название устройства, меньше «хакерского», новый дизайн другими цветами.
- Файлы: `src/components/DeviceChoice.tsx` (убран ScrambleText и счётчик pulse), `src/components/ScrambleText.tsx` (удалён), `src/styles/globals.css`.
- Реализация: названия устройств обычным написанием, без заглавных и разрядки; подчёркивание плавно вырастает слева у текущего, у наведённого короткий отрезок и подъём на 2px. Палитра: полуночно-синий фон со светом за моделью, холодный белый текст, один бледно-голубой акцент (#9db4ff).
- Ошибка по ходу: position: relative на карточке сломал позиционирование сцены модели (модели пропали); подчёркивание перенесено на подпись.
- Проверки: tsc, сборка, e2e (см. итог в сообщении). Шрифт IBM Plex Mono оставлен, как требовалось раньше.

## 2026-12-07 / главная как общая сцена (идея hub.atk.pro), ветка redesign/flow-home, не закоммичено

- Запрос: новый дизайн по идее hub.atk.pro: анимации всех устройств сразу, без переключения вкладок, анимации идут сами; одна кнопка «добавить устройство», сайт сам определяет, что это.
- Файлы: `src/components/lab/DeviceViewer.tsx` (свойство `featured`: устройство один раз раскрывается на детали и собирается, 5,2 с по реальному времени), `src/components/PersistentDevices.tsx` (на десктопе видны все три модели, `featured` у текущей), `src/app/App.tsx` (кнопка «Add device» с плюсом, новая подпись, убрано контурное слово), `src/styles/globals.css` (блок «Home, floating scene»), `tests/app.test.tsx`, `tests/e2e/open-device.ts`, `tests/e2e/hover.spec.ts`.
- Сцена: наушники слева, клавиатура в центре, мышь справа; каждая модель плывёт по своей траектории (CSS 9/11/14 с), очередь показа (каждые 6 с) раскрывает текущую модель на детали. Под моделями тихие подписи, по центру снизу кнопка «Add device» с мягкой пульсацией и случайный заголовок. Определение типа устройства прежнее: выбор в окне браузера → категория → страница настроек.
- Ошибки по ходу: подписи уходили в правый край (абсолютный элемент наследовал `grid-column: 2` из старых стилей, сброшено); подписи с `pointer-events: none` ломали наведение в тесте без WebGL (вернул); `node_modules.nosync` ломал Vite, зависимости вынесены в `~/.local/share/broke-device/node_modules` со ссылкой `node_modules`.
- Проверки: `tsc` чисто, 215 юнит-тестов, сборка, 41 браузерный тест (6 пропущено без GPU). В браузере 1440×900: три модели видны, очередь раскрытия наушники → мышь → клавиатура подтверждена по `data-reveal`, клик по модели открывает настройки.
- Ограничения: мобильная главная и страница настройки устройства не переработаны; 3D-тест `hover.spec.ts` переписан под новую сцену, но здесь не запускался (нужен GPU).

## 2026-12-07 / страница устройства в новом стиле (ветка redesign/flow-home, не закоммичено)

- Запрос: «Переробити сторінку пристрою» под новую главную.
- Файлы: `src/styles/globals.css` (блок «Device page, new look»).
- Реализация: тот же полуночный фон, мягкий свет за открытой моделью; убраны сетка-чертёж, уголки видоискателя, линия сканирования и контурное имя; строка «B-xx · parts · auto-rotate» сокращена до скруглённой плашки «11 parts»; подписи деталей стали скруглёнными метками с голубой точкой; правая половина спокойная панель с одной мягкой гранью; техническая надпись над заголовком скрыта; кнопки и строки устройств скруглены. Разметка и логика не менялись, раскладка «модель слева, панель справа» сохранена.
- Ошибка по ходу: собственная переменная `--accent` перекрыла общую белую `--accent` и окрасила заголовок; переименована в `--tint`.
- Проверки: `tsc`, 215 юнит-тестов, сборка, 41 браузерный тест (6 пропущено без GPU); в браузере 1440×900 просмотрены страницы мыши и клавиатуры.
- Ограничения: мобильная версия страницы устройства получила только цвета; консоли конкретных мышей (модули настроек) не перерисовывались.

## 2026-12-07 / главная-сцена в духе hub.atk.pro, автоматическое чтение, сохранённые устройства (ветка redesign/stage-home)

- Запрос: главная и страница устройства не понравились; сделать похоже на hub.atk.pro, но оригинальнее; убрать кнопку «Read all», чтобы мышь при выборе считывалась сама; сохранять устройства в браузере; убрать эффект фонарика.
- Файлы: `src/app/App.tsx`, `src/components/PersistentDevices.tsx`, `src/components/DeviceChoice.tsx`, `src/stores/saved.ts` (новый), `src/stores/devices.ts`, 15 консолей в `src/components/controls/*Console.tsx`, `src/styles/globals.css`, тесты `tests/saved.test.ts` (новый), `tests/e2e/connect.spec.ts`, `tests/e2e/hover.spec.ts`, `tests/e2e/maya-battery.spec.ts`, `tests/e2e/compatibility.spec.ts`.
- Главная (десктоп): одна сцена по центру, как у ATK, но с живыми 3D-моделями вместо видео. Текущее устройство приезжает справа, собирается из деталей, раскрывается и уходит влево, следующее ждёт справа (`data-turn`: on / past / next). За моделью поле точек, которое медленно «дышит», под ней мягкая тень. Под сценой переключатель из трёх названий (наведение показывает устройство, клик открывает его страницу), кнопка «Add device», случайный заголовок, подсказка про кабель или 2.4 ГГц и список «Your devices».
- Цвета: нейтральный графит (#0c0c0d), без синего; страница устройства в тех же цветах, точки вместо голубого света за моделью, метки деталей белые.
- Фонарик за курсором удалён (эффект в `PersistentDevices` и слой фона в CSS).
- «Read all»: панели и так читали всё при открытии; кнопка убрана во всех 15 консолях мышей. Если чтение не удалось, на её месте появляется «Try again» (только при ошибке). Отдельные кнопки чтения внутри модулей MAYA X остались.
- Сохранённые устройства: `localStorage` `broke.saved-devices.v1`, до 8 записей: имя, страница, USB vendor/product id модели, время последнего открытия. Без серийных номеров, настроек и показаний. Запись появляется при выборе или подключении устройства. На главной: «Ready», если браузер его сейчас предоставляет (открывается без запроса разрешения), иначе «Not connected»: клик открывает окно выбора браузера. Крестик удаляет запись.
- Проверки: `tsc`, юнит-тесты (219, включая 4 новых для saved), сборка, браузерные тесты в режиме CI (см. итог в сообщении). В браузере на 1440×900 проверены главная и страница мыши.
- Ограничения: мобильная главная сохраняет прежнюю раскладку карточек (новые цвета и список устройств есть); светлая тема, как у ATK, не делалась, потому что консоли рассчитаны на тёмный фон.

## 2026-12-07 / ход устройства на главной по записи экрана hub.atk.pro (ветка redesign/stage-home)

- Запрос: запись экрана hub.atk.pro с подписью «вот что-то типа этого хочу по анимациям». На записи: из-за края выползает кабель, на его конце из облака частиц собирается полупрозрачное «рентгеновское» устройство, пролетает крупно, разобранное на детали, и встаёт анфас.
- Файлы: `src/components/lab/stageShow.ts` (новый), `src/components/lab/DeviceViewer.tsx` (вместо прежнего «вдоха» BREATH), `src/app/App.tsx` (смена устройства раз в 9 с вместо 6), `tests/e2e/site.spec.ts`, `tests/e2e/open-device.ts` (новые тайминги).
- Ход (7,4 с): слева в кадр влетает поток светлых точек (около 7000, выборка по площади поверхности модели) и оседает на корпусе, начиная с ближнего бока; устройство светится как рентген (светлый контур каждой детали, включая внутренние, аддитивно на тёмном фоне); подлетает ближе (масштаб до 1,42), раскрывается на детали и поворачивается; закрывается, встаёт лицом, рентген «проявляется» в настоящий корпус.
- Своё, а не копия ATK: тёмная сцена и светящийся рентген вместо серого на светлом; поток света вместо кабеля. Кабель пробовал (трубка из разъёма за левый край), но он резался краем холста и не попадал в разъём при повороте, к тому же это фирменная деталь ATK; убран.
- Только главная на десктопе, только когда устройство на сцене; при уменьшении движения и на страницах устройств не включается. Эффект строится при первом показе и полностью снимается (материалы возвращаются к исходной прозрачности), когда устройство уходит или открывается.
- Проверки: `tsc`, 219 юнит-тестов, сборка, 42 браузерных теста в режиме CI (6 пропущено без GPU); локально с GPU прошли hover, site, scroll, keyboard-tester и lab. В браузере на 1440×900 просмотрен полный ход мыши и начало хода наушников.

## 2026-12-07 / сцена сама меняет устройства, новая панель страницы устройства (ветка redesign/device-panel)

- Запрос: «измени эту менюшку, мне она не нравится» (скриншот страницы мыши с правой панелью) и «сделай анимацию как на том сайте, чтобы не ты сам выбирал, какая моделька показывается, а оно само со временем менялось».
- Файлы: `src/app/App.tsx`, `src/components/PersistentDevices.tsx`, `src/styles/globals.css`, `playwright.config.ts`, тесты `tests/app.test.tsx`, `tests/e2e/open-device.ts`, `hover.spec.ts`, `site.spec.ts`, `lab.spec.ts`, `compatibility.spec.ts`, `opening.spec.ts`, `scroll.spec.ts`.
- Главная (десктоп): переключатель из трёх названий убран по просьбе пользователя. Устройства сменяются сами каждые 9 с; движение мыши по странице смену больше не останавливает. Под сценой три тонкие полоски: текущая заполняется за свой ход. Пауза только когда курсор лежит на самой модели или на ней фокус с клавиатуры (по ней же клик открывает страницу); полоска тогда стоит полной. При уменьшении движения смена тоже идёт, но без анимации хода, чтобы страницы мыши и клавиатуры оставались доступны без устройства.
- Страница устройства: заголовком стало имя выбранного устройства, тип мелкой подписью над ним (без устройства только тип, без подписи); описание показывается, пока устройство не выбрано. Ссылка «All devices» стала мягкой капсулой с кольцом фокуса вместо рамки; список устройств скруглёнными строками; модули консоли мягкими карточками без номеров и линеек; «Try again» и «Apply» светлыми капсулами.
- Тесты: помощник `holdStage` (держал сцену нажатиями клавиш) заменён на `waitForTurn` (ждёт хода нужного устройства); общий локальный таймаут Playwright 60 с, потому что открытие страницы «руками» ждёт до трёх ходов.
- Проверки: `tsc`, 219 юнит-тестов, сборка, Prettier; браузерные тесты в режиме CI (итог в сообщении). В браузере на 1440×900 проверены автосмена, пауза при наведении и страница мыши без устройства.
- Ограничения: панель с подключённой мышью (модули настроек) проверена только стилями, без реального устройства.

## 2026-12-07 / стрелки, модель уходит под текст, лаги и рывки при наведении (ветка polish/stage-arrows)

- Запрос: «оно багается, когда наводишься; добавь возможность изменить на стрелки; если моделька слишком большая, пусть проходит под текстом, а не имеет рамку; также лагает, пофикси, доведи до идеала анимации» (скриншот: мышь обрезана верхним краем холста).
- Файлы: `src/app/App.tsx`, `src/components/PersistentDevices.tsx`, `src/components/lab/DeviceViewer.tsx`, `src/components/lab/stageShow.ts`, `src/styles/globals.css`, `tests/e2e/hover.spec.ts`.
- Рывки при наведении: кнопка модели поднималась на 10 px по мере приближения курсора (`--presence`) и уходила из-под него, пауза включалась и выключалась, полоска прыгала. На десктопной сцене подъём отключён. Пауза больше не сбрасывает ход: полоска останавливается на месте (`animation-play-state: paused`), таймер продолжает с оставшегося времени.
- Стрелки: «‹» и «›» по бокам полосок, плюс клавиши ←/→ на главной (кроме полей ввода). Ход после нажатия начинается заново.
- Модель под текстом: холст сцены шире и выше самой сцены (по 12 % по бокам и 32 % сверху и снизу), камера кадрирует сцену внутри него (`setViewOffset`), поэтому приблизившаяся модель не режется краем, а проходит под заголовком и кнопками (текст и кнопки выше по z-index). Клики принимает только сама сцена (`.persistent-frame`), поля вокруг пропускают клики к тексту и кнопкам.
- Лаги, причины и замеры (Chromium с GPU, 1440×900, 30 с, три смены устройства):
  - фон из точек анимировал `background-position` и перерисовывался целиком каждый кадр, теперь только прозрачность;
  - спрятанные модели были размыты `filter: blur(12px)` поверх WebGL, размытие убрано;
  - клавиатура (640 объектов в сцене) во время хода давала около 20 к/с: прозрачные двусторонние материалы three.js рисует в два прохода и каждый раз пересобирает параметры шейдера (`needsUpdate`), около 1900 вызовов отрисовки за кадр. Для рентгена и проявления включён один проход (`forceSinglePass`), невидимые детали не рисуются, у каждой детали свой материал рентгена с общими uniform;
  - подготовка хода (выборка 7000 точек по поверхности) раньше шла одним куском до 600 мс; теперь заранее, в простое браузера, кусками по ~6 мс, шейдеры компилируются асинхронно, включая прозрачный вариант материалов.
  - Итог: было до 617 мс зависаний и десятки кадров по 50 мс на ходу клавиатуры; стало 1 кадр 50 мс за 30 с, остальное 60 к/с.
- Проверки: `tsc`, 219 юнит-тестов, сборка, Prettier, браузерные тесты (итог в сообщении), скриптовая проверка наведения (пауза включается один раз, полоска стоит, «Add device» кликается под полями холста).
- Ограничения: замеры в headless Chromium на этом Mac; на слабых видеокартах кадров может быть меньше.

## 2026-12-07 / сцена крупнее и быстрее, без полосок, модели не открываются кликом (ветка polish/stage-auto)

- Запрос: «сделай ту прозрачную рамку ещё больше, убери снизу ползунки, где показывает, сколько будет крутиться девайс, и сделай, чтобы они быстрее менялись; модельки побольше, чтобы, когда приближались, были больше; убери при нажатии на устройство его открытие, открытие только когда добавляешь девайс и сайт сам понимает, что за девайс».
- Файлы: `src/app/App.tsx`, `src/components/PersistentDevices.tsx`, `src/components/lab/DeviceViewer.tsx`, `src/components/lab/stageShow.ts`, `src/styles/globals.css`, `playwright.config.ts`, тесты `tests/e2e/open-device.ts`, `hover.spec.ts`, `site.spec.ts`, `lab.spec.ts`.
- Холст сцены теперь во всю ширину страницы, от верха страницы и на 75 % высоты сцены ниже неё; поле точек шире и выше. Модель, приближаясь, уходит под шапку, заголовок и кнопку, а не в край.
- Полоски хода убраны. Стрелки остались и переехали по бокам сцены (44 px).
- Смена каждые 6 с вместо 9; сам ход проигрывается в 1,35 раза быстрее (около 5,5 с, `PACE` в `stageShow.ts`).
- Модели крупнее: камера ближе на главной (`HOME_ZOOM`: наушники 0,78, мышь 0,66, клавиатура 0,86), при подлёте мышь растёт в 1,7 раза, наушники в 1,6, клавиатура в 1,32 (иначе она уходила за край экрана). Начало перехода на страницу устройства считается с тем же кадрированием.
- Клик по модели больше ничего не открывает (у модели нет роли кнопки и фокуса). Страница мыши или клавиатуры открывается, когда «Add device» узнаёт подключённое устройство; наушники по ссылке под кнопкой; прямые адреса `#mouse` и `#keyboard` работают. Тесты открывают страницы по адресу. Пауза при наведении курсора на модель осталась; пауза по фокусу клавиатуры ушла вместе с фокусом модели.
- Проверки: `tsc`, 219 юнит-тестов, сборка, Prettier, браузерные тесты (итог в сообщении), снимки хода в Chromium с GPU (мышь крупно под текстом, клавиатура в пределах экрана, горизонтальной прокрутки нет).
- Найдено по ходу и исправлено:
  - R3F ставит `pointer-events: auto` на свои обёртки, и холст во всю страницу ловил курсор в любом месте над сценой: пауза включалась без наведения на модель. Обёрткам на главной выставлено `pointer-events: none`.
  - Ход считался с момента запуска страницы, и первое устройство «проходило», пока грузились модели. Теперь ход отсчитывается с момента, когда устройство на экране (модель загружена, эффект готов, или вместо неё рисунок).
  - Центр наклона и раскрытия при наведении брался из устаревшего прямоугольника (устройство въезжает трансформацией, о которой resize и scroll не сообщают); теперь он меряется на каждое движение курсора.
  - Без аппаратного ускорения (SwiftShader, llvmpipe и подобные) холст во всю страницу давал 2–6 к/с. На таком рендерере (`src/components/lab/softwareWebGl.ts`) сцена остаётся размером со сцену и без светового хода.
  - Локальные браузерные тесты теперь запускают Chromium на настоящем GPU Mac (Metal), как и задумано для 3D-проверок; CI без GPU не меняется. Локальный прогон 3D-тестов: 10 мин → 2 мин; `opening.spec`, раньше падавший и на main, проходит (проверяет кадр сцены, а не размер холста).
- Итог проверок: `tsc`, 219 юнит-тестов, сборка, Prettier; браузерные тесты в режиме CI 42 прошли (6 пропущено без GPU); локально на GPU hover, lab, site, opening, scroll прошли. Замер на GPU: смена ровно каждые 6 с, за 30 с ни одного кадра дольше 34 мс.

## 2026-12-07 / новые мыши и недостающие настройки старых (ветка mice/more-settings)

- Запрос: «теперь добавляй ещё мышки, так же переделай старые, учитывая их специфические настройки, которые могут быть либо в софте, либо в протоколе, и добавь их на сайт».
- Источник: OpenMouse mouse-protocol (AGPL-3.0, коммит `7b3b657` от 2026-12-06), прочитан как текст через `gh api`; взяты только факты протокола, код не копировался и не запускался.
- Новые семейства:
  - VAXEE (13 моделей и 5 приёмников): `src/services/hardware/vaxee.ts`, `src/components/controls/VaxeeConsole.tsx`. Ступени DPI, частота по типу приёмника, lift-off, задержка клика, режим слежения, motion sync, траектория, батарея.
  - Zaunkoenig M3K и M2K: `src/services/hardware/zaunkoenig.ts`, `src/components/controls/ZaunkoenigConsole.tsx`. DPI, скорость USB, частота, lift-off, angle snapping, основная кнопка. Без проверки строки прошивки ничего не пишется.
- Дополнены старые:
  - Finalmouse Starlight X: lift-off 0,7–2 мм и выбор профиля; у обеих мышей показывается сигнал в dBm.
  - Hitscan (`xvi.ts`): батарея, lift-off 0,7/1/2 мм, выбор профиля.
  - ASUS Harpe Ace: батарея.
- Подключение: фильтры выбора устройства (`src/services/browser.ts`), распознавание как мыши и маршрут панелей (`src/app/App.tsx`).
- Тесты: новые `tests/vaxee.test.ts` (ответы E1, записанные OpenMouse на железе), `tests/zaunkoenig.test.ts`; дополнены `finalmouse`, `xvi`, `asus`.
- Не взято и почему: см. раздел «Рассмотрено и не взято» в `docs/HARDWARE_SUPPORT.md` (ATK lift-off и профили, Incott).
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.
- Проверки: `tsc`, 235 юнит-тестов, сборка, Prettier; браузерные тесты в режиме CI: 42 прошли, 6 пропущено без GPU.
- После публикации: проверка качества на GitHub падала (и на прошлом коммите `2463280`) в одном тесте, `site.spec.ts` «the stage presents each device in turn…». На медленном раннере без GPU `locator.hover()` ждал, пока рамка сцены перестанет двигаться, и не дожидался за 3 минуты. Тест теперь ставит курсор в центр рамки напрямую, как рука; сайт не менялся. Локально в режиме CI тест прошёл 3 раза из 3.

## 2026-12-07 / кнопки и макросы, ATK, популярные семейства (ветка mice/buttons-macros)

- Запрос: «добавляй самые только популярные, сделай поддержку кнопок и макросов и атк».
- Источник: OpenMouse mouse-protocol (AGPL-3.0, коммит `7b3b657`), прочитан как текст через `gh api`; взяты только факты протокола, код не копировался и не запускался.
- ATK ff04 (`src/services/hardware/atk.ts`, `src/components/controls/AtkConsole.tsx`):
  - переназначение шести кнопок (кнопки мыши, DPI, прокрутка, колесо, выкл.);
  - макросы в 12 слотах: редактор `src/components/controls/MacroEditor.tsx` пишет клавиши с паузами, пока фокус в поле записи, добавляет клики и колесо, задержки правятся; слот читается обратно, при расхождении возвращается прежнее содержимое;
  - выбор профиля 1–4 с повторным чтением всех настроек;
  - таблица клавиш HID: `src/services/hardware/hidKeys.ts`.
- Hitscan (`xvi.ts`, `XviConsole.tsx`): переназначение кнопок, включая клавишу с модификаторами и медиа. Left click всегда остаётся хотя бы на одной кнопке.
- Новые семейства:
  - Corsair Bragi: SCIMITAR RGB ELITE (чтение и запись DPI, lift-off, angle snapping, яркости при закрытом iCUE), IRONCLAW RGB WIRELESS и приёмники (только чтение). `src/services/hardware/corsair.ts`, `src/components/controls/CorsairConsole.tsx`.
  - Glorious Model I: профиль, частота, debounce, lift-off, ступени DPI, активная ступень. `src/services/hardware/gloriousModelI.ts`, `src/components/controls/GloriousConsole.tsx`.
- Не взято: Glorious Model O 2 PRO 4K/8K (нет чтения и подтверждения записи), макросы Hitscan, lift-off ATK. Подробно в `docs/HARDWARE_SUPPORT.md`.
- Тесты: новые `tests/atk-buttons.test.ts`, `tests/corsair.test.ts`, `tests/glorious-model-i.test.ts`; дополнены `tests/xvi.test.ts` и браузерный `tests/e2e/atk.spec.ts` (кнопка, записанный с клавиатуры макрос, профиль через панель).
- Исправлено: `tests/e2e/site.spec.ts` падал на GitHub, потому что на раннере без GPU у сцены нет `.persistent-frame` (`boundingBox()` вернул null). Тест берёт рамку, если она есть, иначе саму зону наведения.
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.
- После публикации (`79034fa`) проверка на GitHub снова упала в `site.spec.ts` «holds under the pointer». Разбор на продакшен-сборке в режиме CI: `data-turn` становится «on» раньше, чем мышь видна (`visibility: hidden`, рамки ещё нет), а без GPU мышь въезжает дольше, чем длится её очередь. Удержание при этом работает: в трассировке мышь стояла больше минуты, пока на ней курсор. Тест теперь ставит курсор, как только мышь видна, и ведёт его за ней; на CI без GPU он пропускается, как и первый тест этого файла (смену устройств на CI проверяет тест с reduced motion). Локально на GPU проходит; продакшен-набор в режиме CI: 42 прошли, 7 пропущено.

## 2026-12-07 / ещё мыши: Zaopin и GearHub-V5 (ветка more-mice-2)

- Запрос: «давай добавляй все мышки давай, обязательно учитывай все приколы той или иной мышки, но обязательно что бы работало».
- Отбор: из документов OpenMouse (`7b3b657`, прочитаны как текст через `gh api`) взяты только мыши, где запись проверена на железе и прочитана обратно. Остальные либо пишут без подтверждения (Delux M800 Pro), либо не работают через WebHID (Redgear X13 Pro); причины в `docs/HARDWARE_SUPPORT.md`.
- Zaopin Z1 / Z2: `src/services/hardware/zaopin.ts`, подключено к `pulsar.ts` (тот же COMPX). В `PulsarModel` добавлен флаг `noSleep`: у Zaopin сон лежит по другому адресу, поэтому не трогается.
- GearHub-V5 (AJAZZ AJ179 PRO, AJ159 Apex, Lingbao M5 Pro, Attack Shark R2; R3 и X3 Pro только чтение): `src/services/hardware/gearhub.ts`, `src/components/controls/GearhubConsole.tsx`, фильтры в `src/services/browser.ts`, маршрут в `src/app/App.tsx`. Учтены: ретранслятор приёмника, модель по device id, 8 слотов DPI у AJAZZ, переставленные Back/Forward, разные высоты lift-off у сенсоров, оба таймера сна.
- Тесты: `tests/gearhub.test.ts` (8), дополнен `tests/pulsar.test.ts` (байты DPI из дампа Z1 PRO), браузерный `tests/e2e/gearhub.spec.ts` (AJ179 PRO через приёмник: кнопка и DPI с чтением обратно), скриншот `outputs/broke-gearhub-panel.png`.
- Проверки: `tsc`, сборка, 265 юнит-тестов, e2e GearHub и Pulsar.
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.

## 2026-12-07 / ещё мыши: Lamzu (CompX) и 8BitDo Retro R8 (ветка more-mice-3)

- Запрос: «дальше добавляй».
- Lamzu Atlantis / Mini / Thorn / Maya / Paro: `src/services/hardware/lamzu.ts`, подключено к `pulsar.ts`. В `PulsarModel` добавлены `cable` (без рукопожатия и проверки связи), `rates` и `rateAliases` (своя таблица частот), `fixedRate` (частота только показывается через приёмник `0xF510`, где он переподключался после смены частоты), `sleepOnly` (сон без второго таймера).
- 8BitDo Retro R8: `src/services/hardware/eightBitDo.ts`, `src/components/controls/EightBitDoConsole.tsx`, фильтр в `browser.ts`, маршрут в `App.tsx`.
- Исправлено: панель Pulsar для Zaopin называла бренд «Pulsar» и ссылалась на конфигуратор Pulsar; теперь бренд берётся по устройству (Scyrox, Zaopin, Lamzu), источник — заметки OpenMouse.
- Тесты: `tests/eightbitdo.test.ts` (5), дополнен `tests/pulsar.test.ts` (Lamzu по кабелю и через приёмник).
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.

## 2026-12-07 / ещё мыши: Dareu A950 PRO Mg (ветка more-mice-4)

- Запрос: «делай дальше».
- Dareu A950 PRO Mg через приёмник TM265: `src/services/hardware/dareu.ts`, `src/components/controls/DareuConsole.tsx`, фильтр в `browser.ts`, маршрут в `App.tsx`. Пишется только то, что у OpenMouse записано и прочитано обратно на серийной мыши: частота, ступени DPI, активная ступень, сон, индикатор DPI и его таймер.
- Разобраны и не взяты: A4Tech R36 Ultra, Instant A825, Thermaltake Iris, Delux M600 Pro / Attack Shark X11; LunaFury отложена. Причины в `docs/HARDWARE_SUPPORT.md`.
- Тесты: `tests/dareu.test.ts` (8): контрольные суммы каждого кадра, кодировка DPI выше 12800, порядок записи индикатора, отказ без подтверждения.
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.

## 2026-12-08 / LunaFury LUNA33 (ветка more-mice-5)

- Запрос: «делай дальше».
- LunaFury LUNA33 по кабелю и через 8K-приёмник добавлена в `src/services/hardware/xvi.ts` и `xviMice.json`. В `XviModel` появились `target` (кабель отвечает на 0) и `profiles` (фиксированное число профилей), новая настройка «частота кнопок». Сон «никогда» = `0xFFFF`, при записи DPI сохраняются спящие слоты.
- Панель `XviConsole.tsx`: варианты сна по бренду (у LunaFury есть «никогда»), выбор частоты кнопок.
- Исправлено после публикации Dareu: проверка форматирования на GitHub падала на `docs/WORK_LOG.md` (лишняя пустая строка).
- Тесты: дополнен `tests/xvi.test.ts` (адрес 0 по кабелю, сон 0xFFFF, спящие слоты DPI, частота кнопок, отказ на 4-й профиль).
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.

## 2026-12-08 / Vancer Akitsu Medium 3950 (ветка more-mice-6)

- Запрос: «роби дальше».
- Vancer x Arbiter Akitsu Medium 3950 по кабелю и через 8K-приёмник добавлена в `src/services/hardware/xvi.ts` и `xviMice.json`, бренд Vancer. Пишется только то, что владелец проверил чтением обратно: частота, DPI, lift-off, angle snap, Motion Sync, Ripple Control, debounce, сон.
- Таблица DPI у Vancer и LunaFury запрашивается со своим числом ступеней (5 и 6), у остальных брендов по-прежнему 6.
- Тесты: дополнен `tests/xvi.test.ts` (число ступеней в запросе, кодировка lift-off 0,7 мм, отказ на частоту не из списка и на активную ступень).
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.

## 2026-12-08 / Redragon M612, M724, M901 (ветка more-mice-7)

- Запрос: «запости, потом дальше добавляй, вообще много еще осталось?»
- Опубликована Vancer Akitsu (`f058004`).
- Новое семейство Redragon на Holtek: `src/services/hardware/redragon.ts`, `src/components/controls/RedragonConsole.tsx`, фильтры в `browser.ts`, маршрут в `App.tsx`. Профиль, активная ступень, DPI с привязкой к шагам RDCfg, частота, lift-off у M724. Сессия записи закрывается в `finally`, смена профиля идёт вне сессии, как в RDCfg.
- Тесты: `tests/redragon.test.ts` (8): таблицы DPI M612 и M724, порядок кадров при смене профиля, запись только внутри сессии, ответ M901 с другим основанием адреса, отказы.
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.

## 2026-12-08 / Redragon: кнопки и подсветка (ветка redragon-extras)

- Запрос: «делай особенности, но сначала запости».
- Опубликованы Redragon M612, M724, M901 (`0e0b079`).
- `src/services/hardware/redragon.ts`: переназначение кнопок у M612 и M724 (свой префикс одиночной клавиши у каждой модели, запрет снять последний Left click, макросы и неизвестные действия только показываются); подсветка M612 (эффект, цвет, скорость, яркость; блок эффекта и селектор пишутся в одной сессии). Flash, подсветка M724, кнопки и подсветка M901 не пишутся: не проверены на железе.
- `src/components/controls/RedragonConsole.tsx`: блоки «Buttons» и «Lighting».
- Тесты: `tests/redragon.test.ts` дополнен (заводская раскладка, сочетание и клавиша у обеих моделей, защита Left click, смена эффекта с сохранением его значений, отказ на Flash).
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.

## 2026-12-08 / Проверка уже добавленных мышей (ветка finish-mice)

- Запрос: «давай теперь проверь все те настройки что ты уже дал мышкам, и доделай все, не добавляй пока что новые».
- Опубликованы кнопки и подсветка Redragon (`ffc0db4`).
- Пройдены Dareu, LunaFury, Vancer и Redragon: что в источниках проверено на железе, но в BROKE не было. Добавлено два пункта:
  - Vancer: 20K FPS (флаг `0x13`), переключатель в `XviConsole.tsx`.
  - LunaFury: переназначение Right, Middle, Back, Forward тем же форматом, что у Hitscan. Left не трогается, макросы и неизвестные действия не перезаписываются, смена профиля и частоты с кнопки не предлагается.
- Остались вне BROKE, потому что не проверены на железе: кнопки и профили Dareu, подсветка M724, кнопки и подсветка M901, эффект Flash у M612. Режимы подсветки приёмника LunaFury проверены, но в источнике у кодов нет названий.
- Тесты: `tests/xvi.test.ts` (20K FPS у Vancer, кнопки LunaFury с отказами); новые браузерные `tests/e2e/dareu.spec.ts` и `tests/e2e/redragon.spec.ts` на эмуляции WebHID: чтение без записи при открытии, запись с чтением обратно, DPI выше 12800 у Dareu, запись Redragon только внутри сессии, кроме байта профиля.
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.

## 2026-12-08 / Переключение между устройствами (ветка switch-fix)

- Запрос: «делай дальше». Продолжение отчёта «если выбираешь устройство, во время натсройки хочешь выбрать другое оно не выбирается».
- Опубликована проверка уже добавленных мышей (`8ed27bc`).
- Воспроизведено на двух эмулированных мышах: переход на другую мышь и сразу обратно, пока первая ещё дочитывается, давал «The receiver is busy. Close the … software» без настроек. Новая панель натыкалась на открытое устройство: его ещё держала прошлая панель, а не чужая программа (в браузере `opened` относится только к этой странице).
- Исправление: `src/services/hardware/release.ts`, `released()` ждёт до 4 с, пока прежняя операция закроет устройство. Подключено вместо мгновенного отказа в 24 драйверах. Если устройство так и не освободилось, отказ прежний.
- Тесты: `tests/e2e/device-switch.spec.ts` (без исправления падает, с ним проходит); `tests/dareu.test.ts` ждёт прежнюю операцию; `tests/redragon.test.ts` отказывает, если устройство держат дольше срока; новый `tests/e2e/eightbitdo.spec.ts` для панели 8BitDo Retro R8. Эмуляции Dareu и Redragon в e2e теперь можно подключать вместе.
- Причина бага у пользователя не подтверждена: шагов воспроизведения пока нет, это самый вероятный случай из найденных. Переключение без спешки, через «Your devices» и между разными мышами работало и раньше.

## 2026-12-08 / Redragon M690 PRO (ветка redragon-m690)

- Запрос: «делай дальше».
- Опубликовано исправление переключения устройств (`4dcd6ac`).
- Разобраны оставшиеся документы OpenMouse. Самый надёжный кандидат — Redragon M690 PRO: три мыши, проверка в Chrome, каждая запись прочитана обратно.
- `src/services/hardware/redragonM690.ts`, `src/components/controls/RedragonM690Console.tsx`, классификация в `browser.ts`, маршрут в `App.tsx`. Таблицы клавиш и сочетаний Redragon теперь экспортируются из `redragon.ts` и общие для обоих драйверов. Фильтр `258A` в списке запроса уже был.
- Тесты: `tests/redragon-m690.test.ts` (8): банк по способу подключения, ответы с id отчёта и без него, порядок записи блоков, DPI как позиция в списке, эффекты подсветки, кнопки, отказ на чужой блок и на неподтверждённую запись. Браузерный `tests/e2e/redragon-m690.spec.ts`, эмуляция в `tests/e2e/fake-mice.ts`.
- Ничего из этого BROKE не проверял на настоящей мыши: только эмуляция в тестах.

## 2026-12-08 / Amkette XS Flow (ветка amkette)

- Запрос: «Делай дальше».
- Опубликован Redragon M690 PRO (`d9a0400`). Разобраны оставшиеся документы OpenMouse; взята только Amkette XS Flow, и только то, что мышь подтверждает своим состоянием: частота по кабелю и эффект подсветки. Отклонённые кандидаты с причинами записаны в `HARDWARE_SUPPORT.md`.
- `src/services/hardware/amkette.ts`, `src/components/controls/AmketteConsole.tsx`, фильтры `04F3:026E`/`026F` и классификация в `browser.ts`, маршрут в `App.tsx`.
- Тесты: `tests/amkette.test.ts` (8): id кабеля и приёмника, кадры байт в байт по снятым с мыши, чтение состояния без записи, частота по кабелю с подтверждением, ожидание запаздывающего ответа без повторной отправки, яркость Steady в старшей тетраде, отказ для приёмника, спящей мыши и неподтверждённой записи, XS Natural Plus без подсветки. Браузерный `tests/e2e/amkette.spec.ts`, эмуляция `fakeXsSpeed` в `tests/e2e/fake-mice.ts`.
- BROKE на настоящей мыши это не проверял: только эмуляция в тестах.

## 2026-12-08 / Logitech G600 (ветка more-mice-8)

- Запрос: «делай дальше».
- Опубликована Amkette XS Flow (`07ab90d`). Документы OpenMouse закончились, поэтому разобраны оставшиеся драйверы libratbag (`f77322f`): G600, G300, Roccat Kone XTD/Pure/EMP, G.Skill MX780, Etekcity, Mars Gaming MM4, Nubwo X7. Взят G600: популярная мышь, профиль читается и пишется целиком, а по публичному дампу дескриптора его отчёты лежат в коллекции производителя, которую Chrome отдаёт. G300 отложен: дампа нет.
- `src/services/hardware/logitechG600.ts`, `src/components/controls/LogitechG600Console.tsx`, классификация в `browser.ts`, маршрут в `App.tsx`. Фильтр `046D` в списке запроса уже был; HID++ этот G600 не забирает (у него нет выходного отчёта `0x11`).
- Тесты: `tests/logitech-g600.test.ts` (8): id и коллекция, не HID++; чтение с id отчёта и без; запись целого профиля с сохранением неназванных байт и возвратом ступени; DPI шагом 50 и отказ на другие значения; смена профиля со ступенью по умолчанию; подсветка (Off = чёрный, секунды для Breathe); кнопки и запрет убрать последний левый клик; отказ на выключенную ступень, неизвестный профиль и неподтверждённую запись. Браузерный `tests/e2e/logitech-g600.spec.ts`, эмуляция `fakeG600` в `tests/e2e/fake-mice.ts`.
- BROKE на настоящей мыши это не проверял: только эмуляция в тестах.

## 2026-12-08 / Logitech HID++ 1.0 (ветка more-mice-9)

- Запрос: «делай дальше».
- Опубликован Logitech G600 (`eae8242`). Дальше разобран драйвер HID++ 1.0 из libratbag (`f77322f`). Выяснилось, что G5, G9, G9x, G500, G500s, G700 и G700s уже попадали в BROKE как HID++, но панель HID++ 2.0 с ними не говорит и показывала ошибку.
- Взято узко: текущий DPI с чтением обратно, частота только для показа. Запись частоты в libratbag отправляет запрос чтения, то есть никогда не работала, поэтому BROKE её не предлагает. Профили, кнопки и подсветка во флеш-памяти не взяты.
- `src/services/hardware/logitechHidpp10.ts`, `src/components/controls/LogitechHidpp10Console.tsx`, в `App.tsx` эти модели больше не попадают в панель HID++ 2.0.
- Тесты: `tests/logitech-hidpp10.test.ts` (7): модели и отказ для мышей HID++ 2.0; таблицы DPI как в libratbag (список, диапазон 23,53 и 50); чтение DPI и частоты без записи, раздельные X/Y; запись X и Y длинным регистром с чтением обратно; короткий регистр G9 и индекс 1 за приёмником G700; отказ на значения вне таблицы и на неподтверждённую запись; ошибка регистра и молчащая мышь. Браузерный `tests/e2e/logitech-hidpp10.spec.ts`, эмуляция `fakeG500s` в `tests/e2e/fake-mice.ts`.
- BROKE на настоящей мыши это не проверял: только эмуляция в тестах.

## 2026-12-08 / Corsair NXP (ветка corsair-nxp)

- Запрос: «делай дальше».
- Опубликован Logitech HID++ 1.0 (`5081a1b`). Следующие по источникам: старые мыши Corsair RGB на протоколе NXP (M65, M65 PRO, Sabre, Scimitar, Harpoon, Harpoon PRO, Katar). OpenRGB открывает их через hidapi на интерфейсе с usage page `FFC2` и получает ответы входными отчётами, то есть тем же путём, что есть у браузера. ckb-next даёт команды чтения и записи настроек мыши.
- Взято: DPI шести ступеней с сохранением цвета индикатора, включение ступеней, стартовая ступень, высота отрыва, привязка углов. Каждая запись читается обратно. Частота не взята: её можно только записать, и мышь после этого переподключается. Модели, которые сохраняют настройки через файлы, не заявлены.
- `src/services/hardware/corsairNxp.ts`, `src/components/controls/CorsairNxpConsole.tsx`, классификация в `browser.ts`, маршрут в `App.tsx`. PID этих мышей не пересекаются с драйвером Bragi (`corsair.ts`).
- Тесты: `tests/corsair-nxp.test.ts` (9): модели и интерфейс `FFC2`; чтение профиля без записи; отказ, если устройство не называет себя мышью; DPI ступени с сохранением цвета; отказ на DPI вне предела и шага; правила ступеней (снайперская, стартовая, последняя включённая); высота отрыва и привязка углов; запасной путь через feature-отчёты; неподтверждённая запись. Браузерный `tests/e2e/corsair-nxp.spec.ts`, эмуляция `fakeM65` в `tests/e2e/fake-mice.ts`.
- BROKE на настоящей мыши это не проверял: только эмуляция в тестах.

## 2026-12-08 / Corsair Glaive RGB PRO (ветка more-mice-11)

- Запрос: «делай дальше».
- Опубликован Corsair NXP (`4511692`). Проверено, можно ли добавить к нему остальные NXP-мыши, исключённые как «сохраняющие через файлы». По `device.c` ckb-next для моделей из `USES_FILE_HWSAVE` (Glaive RGB, Scimitar PRO/Elite, M65 RGB Elite, Ironclaw, Nightsword, Dark Core) загрузка профиля из мыши выключена, то есть чтение этого профиля нигде не проверено. Они остаются не заявленными.
- Glaive RGB PRO (`1B1C:1B74`) в этот список не входит: ckb-next загружает и сохраняет его профиль теми же `loaddpi`/`savedpi`, OpenRGB открывает его на интерфейсе `FFC2`. Предел 16000 DPI из списка ckb-next. Добавлен в `NXP_MICE` в `corsairNxp.ts`; панель и маршрут общие.
- Тест: в `tests/corsair-nxp.test.ts` добавлены проверки, что `1B74` заявлен с пределом 16000, а модели из `USES_FILE_HWSAVE` нет.
- BROKE на настоящей мыши это не проверял: только эмуляция в тестах.

## 2026-12-08 / Corsair NIGHTSWORD и проводной IRONCLAW, правки драйвера NXP (ветка more-mice-12)

- Запрос: «делай дальше».
- Опубликован Glaive RGB PRO (`458d50d`). Затем в OpenMouse (`9ad3834`) найден драйвер NXP, проверенный на настоящих NIGHTSWORD RGB и проводном IRONCLAW RGB, с захватами. Он показал, что на этом поколении прошивок ckb-next ошибается: профиль в мыши читается нулями, DPI в ответах идёт старшим байтом вперёд, отвечают только feature-отчёты.
- Добавлены NIGHTSWORD RGB (`1B5C`) и проводной IRONCLAW RGB (`1B5D`) с живыми настройками: DPI включённых ступеней с сохранением цвета, включение ступеней, текущая ступень, высота отрыва, привязка углов. У IRONCLAW четыре слота. Панель предупреждает, что настройки пропадают после отключения мыши.
- Glaive RGB PRO убран: он из того же поколения прошивок, что NIGHTSWORD, а его порядок байт никто не проверял. Добавлен он был по ckb-next, что оказалось недостаточно.
- Исправлено для всех мышей NXP: интерфейс выбирается только среди коллекций `FFC2`, в которые можно писать (вторая коллекция `FFC2` с usage 3 молчит); отказ выходного отчёта больше не обрывает опознание, а ведёт к feature-отчётам; между отправкой и чтением feature-отчёта 20 мс, устаревший ответ запрашивается повторно.
- Тесты: `tests/corsair-nxp.test.ts` (15): к прежним добавлены выбор коллекции, чтение живых настроек старшим байтом вперёд без входных отчётов, запись DPI младшим байтом вперёд с цветом и байтом 3 = 0, отказ писать DPI выключенной ступени, текущая ступень, высота и привязка с устаревшим ответом, четыре слота и «не задано» у IRONCLAW, отказ при чужом product id. Браузерный `tests/e2e/corsair-nxp.spec.ts` (теперь 2 сценария), эмуляция `fakeNightsword` с двумя интерфейсами в `tests/e2e/fake-mice.ts`.
- BROKE на настоящей мыши это не проверял: только эмуляция в тестах.

## 2026-12-08 / MCHOSE A7 V2 и L7 Pro+ (ветка more-mice-13)

- Запрос: «делай дальше».
- Опубликованы Corsair NIGHTSWORD и проводной IRONCLAW (`4226710`). Сверены последние изменения OpenMouse (`7b3b657`) с BROKE: не хватало старого поколения MCHOSE (инвертированные feature-отчёты), которое там разобрано и проверено записью на A7 V2 Ultra+, L7 Pro+ и A7 V2 Pro.
- Взято: A7 V2 Pro, Pro+, Ultra, Ultra+ и L7 Pro+ по кабелю и через приёмники `100B`, `1020`, Bluetooth `100A`. Меняются DPI ступеней, ступень в работе, число ступеней в цикле, частота (для той связи, через которую мышь подключена), высота отрыва, motion sync, angle snapping, ripple control, режим, debounce и сон; каждое изменение читается обратно. Блок настроек пишется целиком, как прочитан, чтобы не стереть кнопки и макросы.
- Не взято: модели под vendor `0x5253` (A7 Ultra, L7 Pro, L7 Ultra), кнопки, макросы, профили, angle tuning, док-станция MagDock.
- `src/services/hardware/mchoseV2.ts`, `src/components/controls/MchoseV2Console.tsx`, классификация в `browser.ts`, маршрут в `App.tsx`. Фильтр `0x3837` в запросе устройства уже был.
- Тесты: `tests/mchose-v2.test.ts` (10): id и коллекция, без пересечения с `mchose.ts`; чтение через запаздывающий общий буфер, длина коротких запросов по дескриптору; модель за приёмником по её id и запись в байт беспроводной связи; запись блока целиком с сохранением кнопок; ступень, число ступеней, debounce, сон; повтор медленной команды `0x42`; нумерация отрыва с 1 у L7 Pro+; отказы на значения вне диапазона без записи; неизвестная и молчащая мышь за приёмником; неподтверждённая запись. Браузерный `tests/e2e/mchose-v2.spec.ts`, эмуляция `fakeMchoseV2` в `tests/e2e/fake-mice.ts`.
- BROKE на настоящей мыши это не проверял: только эмуляция в тестах.

## 2026-12-08 / MCHOSE A5 Pro Max, первое поколение (ветка more-mice-14)

- Запрос: «делай дальше».
- Опубликованы MCHOSE A7 V2 и L7 Pro+ (`1eaeac7`). Следующий по OpenMouse (`7b3b657`): A5 Pro Max первого поколения, vendor `0x2023`. Там его кабель `F019` и приёмник 1K `F013` проверены на купленной мыши всеми командами настроек. Кадр тот же 64-байтный, что в `xvi.ts`, но частота, отрыв, переключатели и сон идут без байта профиля и отвечают в другом байте, поэтому драйвер отдельный.
- Взято: профиль, DPI ступеней, ступень в работе, число ступеней, частота (кабель до 1000 Гц без 250), отрыв, motion sync, angle snapping, ripple control, debounce, сон; каждое изменение читается обратно. Заряд и прошивка только читаются.
- Не взято: приёмник 4K `F015` (не проверялся в источнике), сон 0 (смысл не указан), кнопки, макросы, подсветка.
- `src/services/hardware/mchoseA5.ts`, `src/components/controls/MchoseA5Console.tsx`, фильтры и классификация в `browser.ts`, маршрут в `App.tsx`.
- Тесты: `tests/mchose-a5.test.ts` (11): id без пересечения с другими драйверами MCHOSE и XVI, коллекция `FFFF`; чтение без записи; опоздавший ответ и повтор запроса после четвёртого чтения; кадры без профиля и с профилем; DPI с сохранением остальных ступеней и ступени в работе; профили, ступень, число ступеней; отказы без записи; неподтверждённая запись; настройки без ответа скрываются; незнакомые значения; молчащая мышь. Браузерный `tests/e2e/mchose-a5.spec.ts`, эмуляция `fakeMchoseA5` в `tests/e2e/fake-mice.ts`.
- BROKE на настоящей мыши это не проверял: только эмуляция в тестах.

## 2026-12-08 / Клавиатуры Razer (ветка keyboards-1)

- Запрос: «клавиатуры начинай делать, сделай самые популярные не забывая про их особеносьти».
- Опубликован MCHOSE A5 Pro Max (`8ccc298`). Проверено, что у BROKE уже есть для клавиатур: VIA/QMK (Keychron и другие), K3 Pro, Logitech HID++ 2.0 (частота, профили) и общая панель Razer, рассчитанная на мыши. Её минусы для клавиатур: она подбирает transaction id наугад (без `0x9F`), не знает игрового режима и стандартной команды яркости старых моделей. В OpenMouse разбор Wooting есть, но только для чтения и не проверенный, поэтому Wooting не взят.
- Первыми взяты клавиатуры Razer (BlackWidow, Huntsman, Ornata, Cynosa, DeathStalker и другие, 70 моделей): игровой режим, яркость подсветки, частота и оптимизация переключателей Huntsman V2, каждая с тем transaction id и той командой, которые OpenRazer использует для конкретной модели. Каждое изменение читается обратно. Яркость моделей, где OpenRazer её не читает, не предлагается.
- `src/services/hardware/razerKeyboard.ts`, `src/components/controls/RazerKeyboardConsole.tsx`; в `browser.ts` клавиатура из таблицы всегда считается клавиатурой; в `App.tsx` для неё своя панель вместо общей.
- Тесты: `tests/razer-keyboard.test.ts` (9): модели и категория (Joro с коллекцией мыши); BlackWidow V3 с разными id для яркости и игрового режима; Huntsman V2 с NOSTORE, частотой 8000 и оптимизацией в обе стороны; стандартная команда у BlackWidow Chroma; слот активного профиля у Huntsman V3 Pro TKL; `0x9F` у беспроводной V4 TKL; отказы без записи; неподтверждённая запись; неверный id. Браузерный `tests/e2e/razer-keyboard.spec.ts`.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.
- Дальше по популярности: клавиатуры Logitech G (функции HID++ из Solaar).

## 2026-12-08 / Клавиатуры AULA (ветка keyboards-2)

- Запрос: «дальше добавь все клавиатуры от аулы, опять же не забудь за особенности магнитки и т.д».
- Опубликованы клавиатуры Razer (`07a5662`). Прочитаны как текст восемь открытых проектов по AULA. Подробно разобраны OpenAula (MINI 60 HE PRO), AulaToolkit (F75, S75 Pro, L99) и aula-studio (F75, проверки на железе). Протоколы есть не у всех клавиатур AULA, поэтому взяты только две модели, у которых источник описывает и запись, и чтение обратно.
- MINI 60 HE PRO (магнитная, `0C45:80A2/80B2`): точка срабатывания для всех 61 клавиш, rapid trigger с чувствительностью нажатия и отпускания, сброс к значениям прошивки, частота 125–8000 Гц, эффект Static/Breathing с цветом. Учтены особенности магнитных переключателей: блок 1008 байт пишется целиком после чтения, слоты без клавиш не трогаются, 0 означает значение прошивки (1,50 мм), диапазон 0,10–4,00 мм с шагом 0,05. Если у клавиш разные значения, панель так и пишет.
- F75 по кабелю (`258A:010C`): сначала проверяется 6-байтный идентификатор модели, потому что этот id общий для многих клавиатур SinoWealth. Меняются эффект (19), яркость 0–9 и скорость 0–4 текущего эффекта. Страница без подписи `5A A5` не пишется, после записи все 128 байт сверяются.
- Не взяты: S75 Pro (настройки только записываются), L99 (бета), приёмники 2,4 ГГц, F75 Max, F87, F108 Pro, Win 60/68 HE. Причины перечислены в `docs/HARDWARE_SUPPORT.md`.
- `src/services/hardware/aulaHe.ts`, `src/services/hardware/aulaF75.ts`, `src/components/controls/AulaConsole.tsx`. В `browser.ts` добавлены фильтры `0C45:80A2/80B2`, и оба id считаются клавиатурой. В `App.tsx` для них своя панель вместо VIA/общей. У `Choice` в `console.tsx` появилось необязательное число колонок: у F75 длинные названия эффектов.
- Тесты: `tests/aula.test.ts` (13). F75: id и интерфейс, без пересечения с мышиными драйверами SinoWealth; чтение с id в ответе и без него; чужой идентификатор без записи; страница без подписи без записи; меняется ровно один байт, цвет сохраняется; диапазоны; неподтверждённая запись. MINI 60 HE PRO: id кабеля без приёмника и 61 слот; чтение блоками по 24 байта (42 куска); повтор при молчании; актуация только в слотах клавиш; rapid trigger и сброс; разные значения у клавиш; частота и подсветка без порчи остального; неподтверждённая запись и отказы. Браузерный `tests/e2e/aula.spec.ts` (2).
- BROKE на настоящих клавиатурах это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE (ветка keyboards-3)

- Запрос: «aula hero84 почему ене добавил?», затем «Да, добавь».
- Причина пропуска: в первом поиске по AULA не оказалось проектов по HERO84. Отдельный поиск нашёл три: shizunavn/OpenAula (команды из официального веб-драйвера, на клавиатуре не запускались), HallJoy (только аналоговое чтение, без клавиатуры) и hero84-rgb-studio (проверен на клавиатуре, но только живая подсветка).
- Взято то, что читается обратно: блокировка Win, режим Windows/Mac, магнитный дебаунс, автокалибровка. Частота только показывается, потому что команды записи для этой платы нет. Модель проверяется по UUID. Актуация и rapid trigger не взяты: единица хода не доказана.
- `src/services/hardware/aulaHero84.ts`, панель `AulaHero84Console` в `AulaConsole.tsx`. В `browser.ts` добавлен фильтр vendor `0x372E`, и HERO84 считается клавиатурой. В `App.tsx` своя панель: интерфейс совпадает с VIA, поэтому ViaConsole для него не показывается.
- Тесты: в `tests/aula.test.ts` 5 новых (всего 18): id и VIA-подобный интерфейс, чтение без записи, чужой UUID без записи, четыре переключателя с чтением обратно, неподтверждённая запись и ответы с неверной суммой. В `tests/e2e/aula.spec.ts` третий сценарий: своя панель вместо VIA, блокировка Win применяется и читается.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE: все настройки хода и подсветка (ветка keyboards-4)

- Запрос: «там нету папит тригерра как у обычной, найди реальные протоклы как на сайте aula, надо тчо бы были прям все настройки».
- Нашёл разбор протокола нынешнего веб-драйвера AULA (hub.aulacn.com) в OpenAula: тот же SDK ByteTech v3 работает с HERO 68 HE и HERO 84 HE. Единицу хода клавиатура сообщает сама (`82`/8 и `82`/6), поэтому срабатывание и rapid trigger теперь можно делать без догадок.
- Добавлено: профили 1–3; точка срабатывания, rapid trigger (выкл / обычный / непрерывный) с чувствительностью нажатия и отпускания, мёртвые зоны сверху и снизу, всё на 84 клавиши с чтением обратно; подсветка клавиш (20 эффектов, цвет или палитра, яркость, скорость) и боковая полоса (6 режимов).
- Исправлено: зона 24 — это оптимизация комбинаций клавиш, а не дебаунс. Частота опроса убрана: два драйвера AULA нумеруют её в разном порядке, и прежний показ мог быть неверным.
- Тесты: в `tests/aula.test.ts` 13 тестов HERO84 (всего 26): полное чтение без записи, разные значения у клавиш, неизвестная единица хода, срабатывание по 11 клавиш, шаг 5 мкм, режимы rapid trigger и нули при выключении, мёртвые зоны, профиль, подсветка с сохранением направления, чужой UUID, переключатели, неподтверждённые записи. В `tests/e2e/aula.spec.ts` сценарий HERO84 меняет срабатывание, rapid trigger и блокировку Win и проверяет байты.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE: настройки отдельных клавиш и переключатели (ветка keyboards-5)

- Запрос: «вот скрины с официального сайта, там понимаешь есть полностью настройка, импортируй ее пожалуйста, это особенности клавы» (архив из 7 скриншотов: вкладки Performance, Advanced Keys, Lighting, Button, Device).
- Добавлено по вкладке Performance: «Global settings» / «Individual settings» со схемой 84 клавиш как на сайте AULA; тип переключателя (12 пресетов AULA, Black King и др.); мёртвые зоны вкл/выкл; одна или раздельная чувствительность rapid trigger. Всё пишется только в выбранные клавиши и читается обратно.
- Вкладка Device: переключатель зоны 24 снова назван «Debounce», как на сайте AULA (в коде драйвера он ComboKeyOptimization).
- Не взято и записано в панели: частота опроса (порядок уровней не доказан), режим калибровки и живой ход (команды трогают сохранённую калибровку, источники расходятся), переназначение, макросы, продвинутые клавиши (DKS, MT, TGL, SOCD, MPT, END), ритм-подсветка.
- Тесты: в `tests/aula.test.ts` 15 тестов HERO84 (всего 28), новые: только выбранные клавиши, порядок записи при смене переключателя, мёртвые зоны выкл и нижняя граница 0,05 мм. В `tests/e2e/aula.spec.ts` сценарий HERO84 выбирает W, A, S, D и проверяет, что остальные клавиши не тронуты.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE: частота опроса по HERO-драйверу (ветка keyboards-6)

- Запрос: «ничего не поменялось, для клаву hero84 HE https://hero.aulastar.com/keyboard».
- Прочитал код этого драйвера как текст (`app-CPb3bToC.js` и подгружаемые части, ничего не запускал). Страница Device для клавиатур поколения v3 читает и пишет частоту зоной 23 с таблицей 0 = 1000, 1 = 500, 2 = 250, 3 = 125, 4 = 8000, 5 = 4000, 6 = 2000 Гц. Это третья нумерация, отличная от двух прежних, и она из драйвера, которым пользуется владелец HERO84. Добавлен блок «Response rate» с чтением обратно.
- Там же подтверждено, что «debounce» на странице Device — это зона 24.
- «Ничего не поменялось»: сайт обновлён (проверено по опубликованному коду). Новые блоки видны только после подключения HERO84 кабелем; без клавиатуры панель не показывается. Спросил пользователя, что именно он видит.
- Тесты: в `tests/aula.test.ts` новый тест частоты (всего 29); e2e проверяет «Response rate» = 8000 Гц для уровня 4.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE: переназначение клавиш и макросы (ветка keyboards-7)

- Запрос: «теперь добавь переназначение клавиш и макросы».
- Источники прочитаны как текст, ничего не запускалось: HERO-драйвер AULA hero.aulastar.com (`app-CPb3bToC.js`, sha256 `095af1923cf4406a…`: `_fetch_keys` 83, `_sync_keys` 03, `_sync_macro` 05, каталог действий страницы BUTTON, раскладка `AULA_2829`, каталог событий макросов), hub-драйвер AULA (`BVL45sde.js`: чтение макросов 85), OpenAula 87446a8 (`MACRO_KEYBIND_CMD03_RE.md`, `remap.ts`).
- Новый файл `src/services/hardware/aulaHero84Keymap.ts`: чтение трёх слоёв, запись только изменённых клавиш с чтением обратно, библиотека макросов с записью пакетами и чтением обратно. Транспорт HERO84 теперь умеет многопакетные передачи (поля total и index).
- Панель: блок «Key remap» (слой Standard / Fn / Fn1, схема клавиш, выбор действия по группам, макрос с режимом и числом повторов, кнопка заводской клавиши) и блок «Macros» (список, имя, шаги «нажать / отпустить» с задержкой, добавление и удаление).
- Ограничение: HERO-драйвер не читает макросы обратно. BROKE пробует чтение `85` из hub-драйвера; если клавиатура молчит, блок макросов не показывается, а в панели пишется почему. Переназначение работает и без него.
- Не сделано: запись макроса с клавиатуры (BROKE не сохраняет нажатия), сброс слоя командой `11`, продвинутые клавиши.
- Тесты: в `tests/aula.test.ts` 10 новых тестов (всего 39): чтение слоёв по 9 клавиш, запись и отказ при непринятой записи, раскладка библиотеки байт в байт, разбиение на пакеты по 56 байт, макрос на клавише, проверки имён, задержек и размера, молчащий `85`, нечитаемая библиотека. E2e: W на слое Fn становится Mute, создаётся макрос «Copy», W на слое Standard запускает его 3 раза; всё читается обратно.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE: продвинутые клавиши (ветка keyboards-8)

- Запрос: «Продвинутые клавиши» (ответ на вопрос, что делать следующим для HERO84).
- Источник прочитан как текст, ничего не запускалось: HERO-драйвер AULA hero.aulastar.com, `app-CPb3bToC.js` (sha256 `095af1923cf4406a…`): чтение `92` (`_get_advanced_keys_all_pos`, `_get_advanced_keys_one`), запись `12` (`_sync_advanced_keys_tgl/mt/end/socd/dks/mpt/delete`), описания режимов и диапазон времени удержания со страницы Advanced Keys (`chunk-mY5YeNoh.js`).
- Драйвер: в `aulaHero84Keymap.ts` чтение продвинутых клавиш всех трёх слоёв вместе с раскладкой, установка TGL, MT, END и SOCD, снятие любой функции, после записи затронутые клавиши читаются обратно. Транспорт HERO84 теперь задаёт байт 2 и длину из драйвера и отдаёт заголовок ответа.
- Панель: блок «Advanced keys» (слой, схема клавиш, тип, действия, время удержания, вторая клавиша и режим SOCD, снятие).
- Не взято: запись DKS и MPT. В коде AULA у их глубин нет однозначной единицы, поэтому BROKE их только показывает и снимает.
- Тесты: в `tests/aula.test.ts` 7 новых тестов (всего 46): чтение по слоям, раскладка MT байт в байт, TGL и END, пара SOCD и её снятие, снятие DKS, отказы и непринятая запись, молчащий `92`. E2e: Caps становится Left Ctrl при удержании и Esc при нажатии, читается обратно.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE: запись DKS и MPT (ветка keyboards-9)

- Запрос: «делай дальше».
- Ритм-подсветку не взял: в драйвере AULA её ведёт Windows-служба HEROMusicServe.exe, а приложение для компьютера не нужно.
- Единица глубин нашлась: в коде AULA глубины DKS и MPT делятся на `precision_rt`, а это шаг rapid trigger из `82`/`06` (5 или 10 мкм). Источник тот же, прочитан как текст: `app-CPb3bToC.js` (`_sync_advanced_keys_dks`, `_sync_advanced_keys_mpt`, `to_advanced_key`, `from_advanced_key`).
- Драйвер: в `aulaHero84Keymap.ts` чтение и запись DKS (4 глубины, 4 слота с действием и фазами) и MPT (1–3 действия со своей глубиной). Проверяются шаг и диапазон 0,10–4,00 мм, сочетания фаз как в редакторе AULA, хотя бы одно действие. DKS с кодами, которых редактор AULA не пишет, и всё при незнакомом шаге показывается как настроенное в драйвере AULA. После записи клавиша читается обратно.
- Панель: в «Advanced keys» два новых типа. DKS: четыре ползунка глубин и четыре слота (действие и выбор по каждой фазе, недопустимые сочетания не предлагаются). MPT: три строки «действие + глубина», пустые не пишутся.
- Тесты: в `tests/aula.test.ts` 4 новых теста (всего 50): DKS байт в байт и коды фаз, MPT при шаге 10 и 5 мкм, отказы до записи, незнакомый шаг. E2e: DKS на D (A на нажатии, Esc на дне) и MPT на F (A на 0,50 мм, Esc на 1,00 мм), всё читается обратно.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE: сброс слоя (ветка keyboards-9)

- Запрос: «делай дальше» (после DKS и MPT, ещё не опубликованных).
- Что осталось в HERO-драйвере для HERO84: страница Device для магнитных клавиатур даёт частоту опроса, блокировку Win, режим Mac, переключатель debounce и автокалибровку, всё это в BROKE уже есть. Дебаунс с режимом и временем (`1d`/`1e`) драйвер показывает только механическим клавиатурам, сон только беспроводным. Из раскладки остался сброс слоя.
- Источник прочитан как текст: `reset_layer_keys` в `app-CPb3bToC.js` (пакет `[11, слой, 0, 1, 0, 1, 1]`, ответ с тем же номером команды) и `on_reset_current_layer_keys` в `chunk-B8s4SbiL.js` (после сброса драйвер перечитывает слой).
- Драйвер: `resetAulaHero84Layer` в `aulaHero84Keymap.ts`. Слой Standard после сброса сверяется с заводской раскладкой AULA_2829, слои Fn и Fn1 показываются такими, как прочитаны: их заводских значений в коде AULA нет.
- Панель: в «Key remap» строка «Reset the … layer» для выбранного слоя; у Standard видно, сколько клавиш отличается от заводских.
- Тесты: 1 новый юнит-тест (всего 51): пакет `11`, Standard и Fn1 возвращаются, чужие слои не трогаются, неизвестный слой и непринятый сброс отклоняются. E2e: после назначения Mute на W слоя Fn слой сбрасывается, и W снова W.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE: цвет отдельных клавиш (ветка keyboards-10)

- Запрос: «делай дальше».
- Эффект 19 «Per-key Color» в BROKE был, а красить клавиши было нельзя. Источник прочитан как текст: `fetch_custom_light` / `sync_custom_light` в `app-CPb3bToC.js` и страница подсветки в `chunk-pw_DgaHz.js` (там цвета читаются и пишутся только при этом эффекте, второй пункт списка `light_mode_custom`, `light_mode: 19`).
- Драйвер: в `aulaHero84.ts` чтение `86` по 11 клавиш вместе с остальными настройками, только при эффекте 19; запись `06` по 11 клавиш в пакете с числом пакетов и номером, затем все цвета читаются и сверяются. При другом эффекте запись отклоняется.
- Панель: блок «Key colours» (схема с полоской цвета под каждой клавишей, «All keys», «Clear selection», цвет). Пока эффект другой, на его месте подсказка включить Per-key Color. Номера блоков после него сдвинулись на один.
- Тесты: 1 новый юнит-тест (всего 52): без эффекта 19 ничего не читается и запись отклоняется, раскладка пакета байт в байт, все 84 клавиши восьмью пакетами, отказы и непринятая запись. E2e: эффект переключается на Per-key Color, Esc и W красятся в #00ff80, цвета читаются обратно.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-08 / AULA HERO84 HE: имена профилей и версия прошивки (ветка keyboards-11)

- Запрос: «делай дальше».
- Сверил оставшиеся методы класса магнитных клавиатур в HERO-драйвере. Не были взяты имена профилей и версия прошивки; остальное либо уже есть, либо исключено (калибровка, заводской сброс, ритм-подсветка).
- Источник прочитан как текст: `fetch_profile_name` / `sync_profile_name` и `fetch_firmware_version` в `app-CPb3bToC.js`, переименование профиля в `chunk-I6kW0Rs9.js`, показ версии в `chunk-XspVCFTb.js`.
- Драйвер: в `aulaHero84.ts` чтение версии (`82` / 2) и имён трёх профилей (`9A`) вместе с остальными настройками; молчание на них не мешает остальному. Запись имени `1A` с проверкой длины и чтением обратно.
- Панель: версия прошивки под вступлением, имена в выборе профиля, блок «Profile names» (профиль, поле имени со счётчиком байт, применение).
- Тесты: 2 новых юнит-теста (всего 54): версия, запись имени байт в байт с UTF-8, отказы и непринятая запись, клавиатура без ответа на эти чтения. E2e: версия 0x0222 видна, профиль 2 получает имя Work, имя читается обратно и появляется в выборе профиля.
- BROKE на настоящей клавиатуре это не проверял: только эмуляция в тестах.

## 2026-12-09 / Новая 3D-модель мыши B-02 (ветка mouse-b02-model)

- Запрос: «я скинул файлы в папку проэкта, добавь на сайт, не забудь накинуть еффект туда».
- Модель собрана процедурно в Blender 5.3.1 скриптом `build_mouse.py` (лежит вне репозитория, рядом с промптом). Надписи сделаны геометрией: BROKE и B-02 на ладони, DPI, наклейка на дне, OFF / 2.4G / BT, B-02 RX, шелкография платы, надпись на аккумуляторе. Внутри колесо с энкодером, микропереключатели, сенсор с линзой, плата с компонентами, USB-C, аккумулятор, рама, ножки и винты.
- Под сайт: корневые узлы названы как у прежней модели (`B02_GROUP_RearShell`, `…Wheel`, `…LeftButton`, `…MainPCB`, `…Battery`, `…Sensor` и ещё шесть), у каждого `broke_label`, `broke_offset_gltf_m` и `broke_explode_order`. Поэтому подписи деталей в открытой модели, подсветка деталей из панелей мыши и шоу на главной (поток частиц, рентген, раскрытие на детали) работают без правок кода.
- Первая сборка с крупными смещениями разборки не прошла `tests/models.test.ts` (ход задней накладки 0,91 при допустимых 0,6–0,8): смещения уменьшены, ход теперь в пределах.
- `public/models/broke-mouse.glb` заменён, `npm run models:optimize` выпустил `broke-mouse-ac6a796649a8.glb`, старая сжатая копия удалена. Файлы, скинутые в корень проекта (`broke-mouse.glb`, `.blend`, `-exploded.json`), в коммит не входят.
- Проверено в браузере на локальном сервере: на главной мышь собирается из частиц, светится рентгеном, раскрывается и закрывается; ошибок в консоли нет.

## 2026-12-12 / Кадр новой мыши в разделённом экране (ветка mouse-split-framing)

- Запрос: «делай дальше» (в ответ на вопрос, подвинуть ли камеру, чтобы разобранная мышь влезала в левую половину).
- Новая B-02 в открытом экране уходила за левый край: константы `SPLIT.mouse` подбирались под прежнюю модель. Тест открытия (`opening.spec.ts`) требует сдвиг модели влево больше 0,15, поэтому сдвиг оставлен 0,16, а приближение изменено с 0,62 на 1,0.
- `opening.spec.ts` в режиме `CI=1` пропускается (нужен GPU), поэтому прогнан локально; скриншот `outputs/broke-mouse-opening.png` показывает мышь целиком, подписи 01–06 на месте.

## 2026-12-12 / Logitech: расширенный DPI и дальность отрыва (ветка logitech-ext-dpi)

- Запрос: «добавь полностью их, так же настройки с программы г хаб» (про G Pro X Superlight 2, клавиатуру G512 и наушники G Pro X 2). Протокол самого G HUB закрыт, поэтому берутся только функции, описанные в открытых источниках.
- Источники прочитаны как текст: Solaar (`settings_templates.py`, `hidpp20_constants.py`, `descriptors.py`, `centurion*.py`, `headset_rgb.py`, `onboard_eq.py`, `logivoice.py`), g810-led (`Keyboard.cpp/.h`), HeadsetControl (`logitech_gpro_x2_lightspeed.hpp`). У g810-led протокол G512 только записывающий, без чтения цветов.
- Первый шаг, мышь: Superlight 2 меняет DPI через `0x2202`, а BROKE знал только `0x2201`. Теперь `0x2202` читается и пишется (функции 5 и 6, списки значений функцией 2 по осям), X и Y получают одно значение, как в G HUB. Добавлена дальность отрыва (низкая, средняя, высокая), каждое изменение читается обратно. Имя детали колеса в подсветке панели исправлено на `B02_GROUP_Wheel`.
- Тесты: 3 новых (всего 429): чтение `0x2202`, точные пакеты записи DPI и LOD, отказ там, где LOD нет, и при неподтверждённой записи.
- Не сделано: встроенные профили, кнопки, привязка к углу, клавиатура G512, наушники G Pro X 2. BROKE на железе не проверялся.

## 2026-12-12 / Logitech G512: подсветка, яркость, блокировка клавиш (ветка logitech-keyboard)

- Запрос: «Да, G512» (второй шаг после расширенного DPI мыши).
- Драйвер `logitechLighting.ts` и модули `LogitechKeyboardModules.tsx` в панели Logitech: эффекты по зонам с параметрами (цвет, период, скорость, яркость эффекта, насыщенность, направление), режим «хост / клавиатура», яркость, блокировка Caps / Num / Scroll Lock, Insert и клавиши Windows. Каждое изменение отправляется один раз и читается обратно; эффект без подтверждения не заявляется.
- Источники: Solaar и g810-led. У G512 в g810-led волна пишется иначе, чем в таблице Solaar, взята раскладка g810-led. Цвет отдельных клавиш не взят: протокол только записывающий.
- Тесты: 4 новых юнит-теста (всего 433) на чтение зон и эффектов, точные пакеты записи, волну, отказы (период вне диапазона, эффект не из списка, клавиатура не сообщает подсветку), яркость с переключателем и блокировку; e2e: клавиатура G512 читается, цвет зоны, яркость и блокировка клавиши Windows меняются и читаются обратно.
- BROKE на настоящей G512 не проверял: только эмуляция.

## 2026-12-12 / Logitech G PRO X 2: самотон, автоотключение, эквалайзер (ветка logitech-headset)

- Запрос: «Да, наушники» (третий шаг: G Pro X 2 после мыши и G512).
- Новый транспорт Centurion (`logitechCenturion.ts`): кадры отчёта `0x51`, мост на гарнитуру, фрагментация длинных сообщений, поиск функций через Root.getFeature, сообщение «гарнитура выключена». Источники: HeadsetControl и Solaar, прочитаны как текст.
- Панель `LogitechHeadsetConsole.tsx` (маршрут в `App.tsx` по ключу `046D:0AF7`, распознавание в `browser.ts`): батарея, самотон, автоотключение, пятиполосный эквалайзер с пятью пресетами G HUB. Каждое изменение отправляется один раз и читается обратно; без совпадения «применено» не пишется.
- Эквалайзер: полезная нагрузка с биквадными коэффициентами сверена с независимой переписью на Python (три набора усилений, 253 байта), отправляется фрагментами.
- Тесты: 7 новых юнит-тестов (всего 440) на чтение, точные пакеты записи, эталон эквалайзера, фрагменты, «гарнитура выключена», неподтверждённую запись и отказы; e2e: гарнитура читается, самотон, автоотключение и пресет меняются и читаются обратно.
- Не взято: подсветка, голосовые подсказки, микрофон, Blue VO!CE (нет подтверждённой раскладки). BROKE на настоящей гарнитуре не проверял.

## 2026-12-12 / Logitech: встроенные профили мыши (ветка logitech-profiles)

- Запрос: «Да, профили» (последний пункт списка после мыши, G512 и наушников).
- Драйвер `logitechProfiles.ts`: чтение памяти профилей (заголовки секторов, сектора по 16 байт, контрольная сумма), ступени DPI, частота профиля, назначения кнопок, активный профиль. Запись одним сектором: проверка контрольной суммы до правки, правка только нужных байт, пересчёт CRC, чтение обратно и сравнение байт в байт, при расхождении предыдущий профиль пишется обратно.
- Панель `LogitechProfilesModule.tsx`: профили читаются по кнопке (чтение всей памяти), выбор профиля, активный профиль, пять ступеней DPI, ступень по умолчанию, частота, кнопки с выбором действия.
- Источник: Solaar, прочитан как текст. Не взяты имя, подсветка, привязка к углу, макросы.
- Тесты: 7 новых юнит-тестов (всего 447): CRC (контрольный вектор `123456789`), кодирование кнопок, чтение, точные байты записи, отказы (значение DPI вне списка, макрос, неверная контрольная сумма, «ничего не изменится»), восстановление после испорченной записи, смена активного профиля; e2e: профили читаются, ступень DPI и кнопка меняются, сектор в памяти проверяется, активный профиль переключается.
- BROKE на настоящей мыши не проверял: только эмуляция.

## 2026-12-29 / README для GitHub (ветка readme-refresh)

- Запрос: «оформи красиво редми на гитхабе».
- `README.md` переписан: анимация открытия мыши, два снимка панелей, таблицы мышей, клавиатур и гарнитур, правила записи в устройство, браузеры, запуск, устройство проекта. Язык английский, как у сайта и описания репозитория.
- Исправлены устаревшие утверждения: «сайт ничего не хранит» (список открытых устройств хранится в `localStorage`), «публикации нет», «физических проверок не было». На железе запускались драйверы MAYA X (2026-11-26 и 2026-11-27) и Arctis Nova 5 (2026-11-29), в основном через `node-hid`; остальные названы проверенными только на эмуляции. Убран локальный путь к папке проекта.
- Картинки в `docs/images/` сняты с текущей версии сайта через Playwright. Панели HERO84 HE и G PRO X 2 сняты с эмулированными устройствами из тестов, под снимками это написано.
- Проверено: разметка через GitHub Markdown API в светлой и тёмной теме и на ширине 390 px, все относительные ссылки, сайт и значки (HTTP 200). На телефоне подпись под снимками накладывалась сама на себя из-за `<sub>`, исправлено.
- Код сайта не менялся. `npm run format:check` и `npm run check` проходят (447 тестов); браузерный набор с `CI=1`, тремя параллельными частями: 62 прошли, 7 пропущены.

## 2026-12-29 / без CONTRIBUTING.md и Claude в контрибьюторах (ветка readme-refresh)

- Запрос: «это удали с гитхаба и убери себя как кон» (на скриншотах вкладка Contributing и список Contributors с Claude).
- `CONTRIBUTING.md` удалён, в нём ещё было старое название GearFlow. Убраны ссылка из `README.md` (вместо раздела Contributing короткий Feedback) и имя файла из списка в `scripts/package.py`. Правила для кода остаются в `AGENTS.md`.
- Claude в списке контрибьюторов: в опубликованной истории `main` (91 коммит) строк `Co-Authored-By: Claude` нет с 2026-11-30, автор всех коммитов bbrokersha, API GitHub отдаёт одного контрибьютора. Боковая панель репозитория показывает двоих, то есть устаревшие данные GitHub; пуши после 2026-11-30 их не обновили. История повторно не переписывалась.
- Опубликовано (`e2cb12c`) после «Да, запости и обнови». Ветка `main` на GitHub переименована во временную `main-refresh` и сразу обратно; коммит и настройки Pages не изменились, проверки и выкладка прошли. Через несколько минут Claude пропал из списка контрибьюторов, остался только bbrokersha; число рядом с заголовком ещё показывало 2.

## 2026-12-31 / Razer Viper Ultimate (ветка razer-viper-ultimate)

- Запрос: «добавь настройку для razer viper ultimate».
- Мышь открывалась общей панелью Razer, но та знала только один номер транзакции, а OpenRazer для этой мыши использует `0xFF` для настроек и `0x3F` для подсветки. Добавлена запись модели (`1532:007A`, `1532:007B`): оба номера, пауза 60 мс, предел 20000 DPI, только логотип.
- Новые модули `RazerMouseModules.tsx`: ступени DPI (число, значения, активная), эффекты логотипа с Reactive и Breathing, подсветка при зарядке (только через приёмник). Порог батареи показывается в процентах.
- Подробности протокола и что не взято: `HARDWARE_SUPPORT.md`, раздел «Razer Viper Ultimate».
- Тесты: 4 новых юнит-теста со строгим эмулятором (молчит при чужом номере транзакции, любая не описанная для мыши команда валит тест): чтение, точные байты ступеней, отказы без записи, эффекты; 1 новый браузерный сценарий. Первые прогоны сценария упали на неточных локаторах, исправлено; кнопка «One charging colour» переименована, её имя совпадало с полем цвета.
- BROKE на настоящей мыши не проверял: только эмуляция. Не проверено и то, отдаёт ли Chrome сайту управляющий интерфейс этой мыши.
- Проверки: `npm run format:check` и `npm run check` проходят (451 тест); браузерный набор с `CI=1`, тремя частями: 63 прошли, 7 пропущены.

## 2026-12-31 / Подсветка Logitech G102 (ветка logitech-g102-lighting)

- Запросы: «почему для логитеч г102 не добавил возможность настраивать подсветку», затем «Да, добавь».
- Причина: подсветка Logitech делалась под клавиатуры и знала только функцию `0x8070`. G102 Lightsync, судя по OpenRGB, использует `0x8071`, поэтому раздел у неё не появлялся, и пользователю об этом не сказали.
- Добавлено для G102 / G203 Lightsync (`046d:c092`, `c09d`): эффекты Off, Static, Cycle, Wave, Breathe, Colour mix, цвет каждого из трёх светодиодов, переключатель «мышь / BROKE». Эффекты и цвета помечены как неподтверждённые, переключатель читается обратно.
- G102 / G203 Prodigy (`046d:c084`): если мышь не сообщает подсветку, эффект теперь отправляется с той же пометкой. Остальные устройства без чтения подсветки по-прежнему не получают команду.
- В разделе Lighting у мышей теперь написано «Mouse», раньше у всех было «Keyboard». Кнопка с пометкой «Not confirmed by the device» вынесена в `console.tsx`, её используют панели Razer и Logitech.
- Протокол и что не взято: `HARDWARE_SUPPORT.md`, раздел «Logitech G102 / G203».
- Тесты: 5 новых юнит-тестов (точные байты каждого эффекта по OpenRGB, цвета, отказы, непринятое переключение, Prodigy) и 1 браузерный сценарий. Первый прогон упал: в эмуляторе не было функции `0x8060`, заменена на `0x8100`.
- На настоящей G102 BROKE ничего не проверял: только эмуляция.
- Проверки: `npm run format:check` и `npm run check` проходят (456 тестов); браузерный набор с `CI=1`, тремя частями: 64 прошли, 7 пропущены.

## 2026-12-31 / Выключение подсветки G102, первая проверка на настоящей мыши (ветка g102-lighting-off)

- Запрос: «нету настроек подсветки, я ее вірубить хочу».
- Мышь пользователя (G102 LIGHTSYNC, `046d:c092`) подключена к этому Mac. Драйвер сайта прочитал её через временную программу-мост вне проекта. На мышь отправлены только две вещи: управление подсветкой BROKE и эффект Off. Обе приняты, управление прочитано обратно. Погас ли свет, может сказать только пользователь.
- Опубликованный сайт в отдельном временном профиле Chrome показал эту мышь и раздел Lighting с Off. Почему раздел не увидел пользователь, точно не установлено: он был пятым сверху, ниже экрана, а старая вкладка могла остаться без обновления.
- В памяти мыши записана Wave, поэтому Off, скорее всего, пропадёт после переподключения.
- Сделано: Lighting стоит выше настроек памяти; единственная зона называется «Mouse», а не «Logo»; добавлена кнопка «Save to mouse memory», она пишет эффект в активный профиль и читает его обратно. Colour mix не сохраняется, его формат в профиле не описан.
- Исправлена нумерация разделов: номера в дочернем блоке росли при каждом переключении внутри него.
- Текст панели и комментарии больше не говорят, что на устройствах Logitech ничего не проверено: названо, что именно проверено на G102.
- Тесты: 4 новых юнит-теста, образец профиля снят с настоящей мыши (`tests/g102-profile.ts`, без имени и серийного номера); браузерный сценарий G102 дополнен сохранением Off. Один старый тест упал, потому что ссылался на выдуманный эффект `0x07`; эмуляторы теперь отвечают как настоящая мышь.
- Второй запрос: «Да, запиши». Профиль мыши сверен с сохранённой копией (совпал байт в байт), затем драйвер сайта записал Off в активный профиль. Отдельное чтение: изменились только байты подсветки и контрольная сумма, она верна.
- Перед этой записью мышь уже сообщала DPI 1600 (раньше 800) и собственное управление подсветкой: по журналу пакетов это случилось до записи. Причина не установлена; так бывает после переподключения или нажатия кнопки DPI.
- Не проверено: погас ли свет и что мышь показывает после переподключения. Ответить может только пользователь.
- Проверки: `npm run format:check` и `npm run check` проходят (460 тестов); браузерный набор с `CI=1`, тремя частями: 64 прошли, 7 пропущены.
