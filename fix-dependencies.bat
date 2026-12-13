@echo off
echo.
echo === Исправление зависимостей проекта gazebo-booking ===
echo.

REM Шаг 1: Удаление существующих зависимостей
echo Удаление node_modules...
if exist "node_modules" (
    rmdir /s /q "node_modules"
    echo node_modules удалены
) else (
    echo node_modules не найдены
)

echo Удаление package-lock.json...
if exist "package-lock.json" (
    del "package-lock.json"
    echo package-lock.json удален
) else (
    echo package-lock.json не найден
)

echo.

REM Шаг 2: Очистка npm кэша
echo Очистка npm кэша...
npm cache verify
if %errorlevel% equ 0 (
    echo Кэш успешно очищен
) else (
    echo Ошибка при очистке кэша
)

echo.

REM Шаг 3: Пересоздание зависимостей
echo Установка новых зависимостей...
npm install
if %errorlevel% equ 0 (
    echo Зависимости успешно установлены!
    echo.
    echo Для запуска проекта используйте:
    echo npm run dev
) else (
    echo Ошибка при установке зависимостей
    echo Проверьте наличие интернет соединения и прав доступа
)

echo.
echo Готово!
pause