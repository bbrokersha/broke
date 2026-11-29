# MAYA X — батарея и частота опроса

Дата: 2026-11-18. Драйвер BROKE реализован независимо по опубликованным фактам протокола. Сторонние программы не устанавливались, не запускались и не включались в bundle.

## Подтверждённое основание для батареи

- Первичная реализация автора: https://github.com/Sheroune/lamzu-battery-monitory/blob/5c6c9db98037207c89ea6bf613ff51e5e1905102/src/device.rs (MIT).
- Независимая реализация с указанием проверки на MAYA X 8K: https://github.com/HeyOkay/HaloBattery/blob/73e229cbee2e97fad659fcd96c78afdfa78488fb/providers/lamzu.py .
- Описание и тесты конкретных коллекций: https://github.com/HeyOkay/HaloBattery/blob/73e229cbee2e97fad659fcd96c78afdfa78488fb/tests/test_lamzu.py .
- WebHID feature API: https://developer.mozilla.org/en-US/docs/Web/API/HIDDevice/sendFeatureReport и https://developer.mozilla.org/en-US/docs/Web/API/HIDDevice/receiveFeatureReport .

Allowlist: VID 0x373e, PID 0x001c (кабель), 0x001e (8K receiver). Варианты 1K/другие модели/bootloader не включены. Нужна единственная collection с feature report 0, usage page 0xffff, usage 0 и payload 512 bits. WebHID не предоставляет номер USB interface; проверяется точный доступный collection descriptor, не имя продукта.

Запрос: report ID 0 передаётся отдельным аргументом WebHID. Payload 64 bytes, первые шесть `00 00 02 02 00 83`, остальные нули. Это запрос состояния, не изменение настроек.

Ответ WebHID без report ID: строго 64 bytes, начало `a1 00 02 02 00 83`, byte 6 charging (0/1), byte 7 battery (0..100). Нулевой заряд допустим. Не искать сигнатуру на произвольном смещении и не принимать a2/неизвестные ответы за успех.

Одна отправка запроса, до трёх receive через 100ms, общий timeout 2500ms. Исключение — 8K-донгл: если на запрос чтения все receive дали `A0` (донгл не получил ответ от мыши), тот же запрос чтения отправляется повторно, всего до трёх раз; на железе после записи терялся ровно один запрос, и повторная отправка сразу получала ответ. Запись (`set*`) всегда отправляется ровно один раз; если её подтверждение потерялось (`A0`), результат решает обязательное обратное чтение. Спящая мышь отвечает `A0` на всё, пока её не сдвинуть. Нет фонового polling. Повтор по кнопке очищает старые показания. Disconnect/unmount отменяют результат, закрывается только собственное соединение; позднее завершение open не приводит к отправке. Незавершённая операция удерживает per-device lock, исключая гонку повторных запросов. Значения и идентификаторы не сохраняются.

## Дальнейшее исследование настроек

Обнаружен первичный репозиторий OpenMouse: https://github.com/OpenMouse-Project/mouse-protocol/tree/93c4cc601d448ea481eb59d7b785eec75ae16ec2/src/drivers/lamzu . Он содержит реализацию чтения профиля, частоты и DPI. Это открытая сторонняя реализация, не официальная спецификация LAMZU; библиотека имеет AGPL-3.0 и не добавлена в проект. Код не копируется. Формат polling дополнительно сверен с опубликованным клиентом производителя, описан ниже. Переключение существующего DPI preset описано ниже; редактирование X/Y активного preset описано далее; базовое переназначение кнопок описано ниже.

Ранее в HARDWARE_SUPPORT фиксировалось отсутствие протокола в просмотренных официальных страницах. Новые исходники дают основание для ограниченного чтения; они не подтверждают совместимость всех вариантов и не заменяют физический тест BROKE.

## Проверка

Unit и браузерные тесты используют искусственный HID-ответ, проверяют точный пакет и отсутствие автозапроса, неверные descriptors/replies, timeout/cancel/late-open, занятое соединение и disconnect. Это НЕ физическая проверка.

## Профиль и polling — сверка с Aurora

2026-11-18 прочитаны без запуска опубликованные материалы производителя:

- https://www.lamzu.net/Config/env-models.json — Maya X: VID 373E, wired PID 001C, 8K PID 001E, IsNewProtocol=1. Кабель: 125/250/500/1000 Hz; 8K receiver: 500/1000/2000/4000/8000 Hz. Новые модели MAYA X(54H20)/LM20 с VID 37B0 и 1K receiver не входят в allowlist.
- https://www.lamzu.net/static/js/index-DG9BUtoG.js — getProfileID/getPollingRate/setPollingRate подтверждают расположение данных для new protocol. Код клиента не копируется и не включается в поставку.
- Независимая сверка: OpenMouse commit выше, `src/compx/codec.ts`, `src/drivers/lamzu/hid.ts`, `src/lamzu/index.ts`; https://github.com/anany1702/lamzu-ctl/blob/90bdff67482ab806336e0e36ecdbe715d2b53d5e/lamzu_ctl.py (MIT). В последнем смешаны карты rate разных протоколов; для BROKE используется подтверждённая Aurora new-protocol карта, не универсальный decoder.

64-byte payload, report ID 0 отдельно; неуказанные bytes нулевые:

- Read profile: `00 00 02 01 00 85`; ответ active profile в byte 6. Ноль отклоняется, не заменяется guessed profile 1.
- Read polling: `00 00 02 02 01 80 PP`; ответ profile echo byte 6, rate code byte 7.
- Write polling: `00 00 02 02 01 00 PP RR`. Codes hex: 125=08, 250=04, 500=02, 1000=01, 2000=20, 4000=40, 8000=80. Read code 10 также 1000 (подтверждено Aurora).

Каждый ответ проверяется по размеру, status a1, target/length/page/command; a2 отклоняется. Снимок читает profile → rate → profile и отклоняет смену профиля. Apply разрешён только после снимка; перед записью новый снимок должен совпасть с показанным. Одна запись, без повторной отправки; затем новый снимок должен совпасть с выбранным значением. Несовпадение/ошибка очищает UI и требует нового чтения; не выдаётся сообщение об успешном применении. Timeout записи 5000ms, чтения 2500ms. Все операции только по отдельному действию пользователя, без записи на выбор значения или выбор устройства.

Автоматически проверены точные пакеты, реальные изменения fake-device state, отказ readback, stale profile/rate, транспортные диапазоны, отмена и отсутствие retries. **Физическая запись на пользовательскую мышь не выполнялась; аппаратная совместимость BROKE ещё не подтверждена.**

## Существующие DPI presets

В том же официальном Aurora bundle проверены getDPIStageInfo, getActiveDPI и setActiveDPI. Само переключение preset не перезаписывает таблицу; отдельное редактирование значений описано ниже.

- Read table: `00 00 02 0a 01 81 PP 06`. Payload всегда 64 bytes. Ответ: profile echo byte 6, count byte 7 (1..6); пары X/Y uint16 big-endian начиная с byte 8, stride 4. Нулевые значения отклоняются, X/Y не объединяются.
- Read active: `00 00 02 02 01 82 PP`; active index byte 7, диапазон 1..count (one-based).
- Set active: `00 00 02 02 01 02 PP II`, одна отправка. Не меняет количество или значения presets.

Снимок profile → table → active → profile. Apply сверяет свежий снимок со всем показанным состоянием (включая каждую X/Y пару), переключает существующий индекс и требует readback того же профиля, нужного индекса и неизменной таблицы. UI не показывает выдуманные DPI и не записывает при выборе option. Ошибка требует нового чтения. Чтение timeout 3000ms, apply 5000ms. Физическая проверка не выполнялась.

## 2026-11-19 — редактирование X/Y активного preset

Повторно прочитаны официальный `https://www.lamzu.net/Config/env-models.json` (точная запись ModelEN=Maya X: DPIMax=30000, DPIMaxStageNum=5) и опубликованный `index-DG9BUtoG.js`, метод setActiveDPIValue. Формат подтверждён: сначала получить таблицу, изменить только пару активной ступени, отправить `00 00 02 1a 01 01 PP CC`, затем пары uint16 big-endian с byte 8; остаток 64-byte payload нулевой. Report ID отдельно 0. Код производителя не запускался/не копировался.

Границы 50..30000, шаг 50 независимо сверены по первичной реализации OpenMouse `src/drivers/lamzu/hid.ts` (тот же pinned commit): DPI_STEP, getDpiOptions и setDpi. Библиотека не добавлялась. GetDPIMax также изучен, но не вызывается: текущая функция ограничена уже подтверждённым exact model allowlist, не универсальными sensor families.

BROKE редактирует только таблицы 1..5 с валидными X/Y. Неизвестные значения/шестиступенчатая таблица остаются доступны для чтения/существующего переключения, но редактор скрывается. Количество и активный индекс не изменяются. Перед записью полный свежий снимок должен совпасть с показанным. После единственной записи readback сравнивает профиль, активный индекс и ВСЕ пары с ожидаемой таблицей; изменение соседнего preset тоже считается ошибкой. Никаких retries записи, silent rounding или сохранения настройки как будто она применена. Ошибка очищает редактор до нового чтения.

UI: отдельные поля X/Y активного preset, диапазон/шаг/disabled Apply при invalid/no-op; изменение поля не отправляет HID-команду. Физическая запись на мышь пользователя не выполнялась. Тесты — fake HID, не аппаратная сертификация.

## 2026-11-19 — базовые назначения кнопок

Официальный `https://www.lamzu.net/static/js/index-DG9BUtoG.js`: GetButton/SetButton, enum mouse action. Дополнительно прочитан `https://www.lamzu.net/static/js/index-CgI6Hb-7.js`: Qr/GetButton(profile,button,255,[],10), X2 (physical button IDs), F2 (action type/payload), Fr (decoding). `Config/env-models.json`, Maya X KeyBindingSeq: 01;02;03;04;05. Все JS только прочитаны, не скопированы/не исполнены. Найденный remapping в OpenMouse относится к LunaFury и не использован как подтверждение MAYA X.

Физические IDs: 1 Left, 2 Right, 3 Middle, 4 Back, 5 Forward. Read packet: `00 00 02 0f 03 80 PP BB 00 ff 0a`, до 64 bytes нули. Ответ проверяет status a1, target 2, page 3/command80, profile/button/reserved byte echo; type byte9, argument length byte10 <=10, args с byte11. Length byte3 принимается только как запрошенные 15 либо 5+argument length; большие/несогласованные ответы отклоняются. Длинные/неподдержанные ответы не превращаются в guessed values.

Обычные действия: type1, length1, codes 1 left click, 2 right click, 3 middle click, 4 back, 5 forward, 16 scroll up, 17 scroll down. Остальные типы/неизвестные коды отображаются read-only. Запись одного обычного действия: `00 00 02 06 03 00 PP BB 00 01 01 AA`, остаток нулевой; report ID0 отдельно.

Снимок profile → пять кнопок → profile. Запись только secondary IDs2..5, только если physical Left уже имеет обычный left click и текущая целевая кнопка имеет известное обычное действие. Макросы/unknown сохраняются. Перед Apply полный fresh snapshot сравнивается с показанным, после одной записи проверяется весь снимок с единственным ожидаемым изменением. Никаких retries, автозаписи или восстановления defaults. Timeout read4000ms/write6000ms. Физическая проверка пока отсутствует.
