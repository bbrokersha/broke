# Следующие аппаратные интеграции

Дата исследования: 2026-11-18. Реализован ограниченный драйвер K3 Pro, проверенный автоматизированно; физическая совместимость ещё не подтверждена.

## Keychron K3 Pro — первый кандидат

Пользователь назвал модель. Официальная страница подтверждает настройку через Keychron Launcher по USB (wired mode), в поддерживаемом браузере. Содержит ссылку на QMK source именно K3 Pro.

Источники:

- https://www.keychron.com/products/keychron-k3-pro-qmk-via-wireless-custom-mechanical-keyboard
- https://github.com/Keychron/qmk_firmware/tree/bluetooth_playground/keyboards/keychron/k3_pro
- https://launcher.keychron.com/

Реализованы чтение четырёх слоёв и изменение базовых назначений клавиш ANSI/ISO RGB/White по USB. Перед открытием проверяются точный вариант и raw-HID reports; затем VIA 10/12 и число слоёв. Запись только по Apply, с проверкой прежнего значения и повторным чтением. Не реализованы RGB, макросы, прошивка или сброс. Специальные назначения сохранены без редактирования.

Подключённая пользователем клавиатура сообщает K3 и не предоставляет требуемый VIA raw-HID интерфейс. Маркировка пользователя не подтверждает ревизию Pro. Поэтому драйвер ей не отправляет команды; физический remapping не проверен. Для завершения нужна совместимая K3 Pro с ответом VIA. Не подменять это проверкой mocks.

Первичные источники протокола и геометрии раскладки:

- https://github.com/Keychron/qmk_firmware/blob/bluetooth_playground/keyboards/keychron/k3_pro/info.json
- https://github.com/Keychron/qmk_firmware/blob/bluetooth_playground/quantum/via.h
- https://github.com/Keychron/qmk_firmware/blob/bluetooth_playground/quantum/via.c
- https://github.com/qmk/qmk_firmware/blob/0.18.0/quantum/via.h
- https://develop-docs.qmk.fm/features/rawhid

## LAMZU MAYA X 8K — второй кандидат

Пользователь написал «lamzu atlantis maya x 8k». MAYA X и Atlantis нельзя считать одной моделью. Для исследования выбрана MAYA X 8K; принадлежность конкретного устройства проверять по USB identity/протоколу, не по названию.

Страница производителя-партнёра Fnatic отличает MAYA X 8K (web driver) от MAYA 8K (PC driver), направляя к LAMZU Aurora. Страница LAMZU Aurora содержит инструменты MAYA X; документированный формат HID-команд в просмотренных источниках не найден. Поддержка настройки из BROKE, включая macOS, не подтверждена.

Источники:

- https://fnatic.com/products/maya-x-lamzu-x-fnatic-gaming-mouse
- https://lamzu.com/pages/aurora-tech

Нужны точная ревизия/VID/PID, интерфейс ресивера и проверенная спецификация команд. Пока не реализовывать запись DPI/polling, не угадывать report IDs и не утверждать, что наличие официального web driver автоматически означает совместимость BROKE.

## Что работает сейчас

Обнаружение разрешённых браузером устройств; сведения о доступных capabilities; тест ввода страницы; тест звука и локальная громкость. Это не аппаратные профили. Выполнено только read-only определение интерфейсов подключённой клавиатуры. Запись настроек на физическое устройство не проверена.

## Повторная проверка первичных источников — 2026-11-18

Keychron прямо различает старую K series без QMK/VIA и K Pro: https://www.keychron.com/pages/differences-of-low-profile-keyboards . Это подтверждает, что обычному K3/K3 V2 нужен иной, системный способ переназначения. Не переносить утверждение на новые одноимённые ревизии без проверки.

LAMZU перечисляет MAYA X как совместимую с Aurora: https://lamzu.com/ja/blogs/faq/what-is-aurora . Проверенные страницы не публикуют спецификацию HID-команд. В BROKE добавлен только явный переход на https://lamzu.com/pages/download ; устройство по имени не считается распознанным. Внешние настройки не называются настройками BROKE, macOS-совместимость не обещается.

## MAYA X battery — найден и реализован ограниченный протокол

Опубликованные первичные реализации позволили добавить однократное чтение заряда для exact cable/8K variants. Сверка и pinned sources находятся в MAYA_PROTOCOL.md. Автоматические tests прошли, физическая проверка BROKE ожидается. Дополнительно проверены официальный Aurora client/config и точные команды polling; реализованы чтение/Apply/readback. Также реализован выбор существующего DPI preset с сохранением таблицы. С 2026-11-19 добавлены X/Y активного preset, 50..30000 step 50, с проверкой всей таблицы. Добавлены обычные действия secondary buttons с full snapshot readback; макросы/unknown остаются read-only. Это обновляет прежний исследовательский блокер выше, но не заменяет физическую проверку.
