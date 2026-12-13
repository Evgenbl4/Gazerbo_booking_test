@echo off
echo.
echo === Решение проблемы с зависимостями проекта gazebo-booking ===
echo.

REM Скрипт для ручной очистки и установки зависимостей
REM Запустите этот скрипт от имени администратора

echo 1. Удаление существующих зависимостей...
if exist "node_modules" (
    echo Удаление node_modules...
    rmdir /s /q "node_modules"
    echo node_modules удалены
) else (
    echo node_modules не найдены
)

if exist "package-lock.json" (
    echo Удаление package-lock.json...
    del "package-lock.json"
    echo package-lock.json удален
) else (
    echo package-lock.json не найден
)

echo.
echo 2. Очистка npm кэша...
npm cache verify

echo.
echo 3. Создание временного package.json с минимальными зависимостями...
echo {
echo   "name": "gazebo-booking-test",
echo   "version": "1.0.0",
echo   "description": "Test deployment of gazebo booking application",
echo   "main": "index.js",
echo   "scripts": {
echo     "build": "next build",
echo     "dev": "next dev",
echo     "start": "next start",
echo     "deploy": "wrangler deploy",
echo     "test-env": "node scripts/switch-env.js test",
echo     "main-env": "node scripts/switch-env.js main"
echo   },
echo   "dependencies": {
echo     "next": "^14.2.35",
echo     "react": "^18.3.1",
echo     "react-dom": "^18.3.1",
echo     "date-fns": "^2.30.0"
echo   },
echo   "devDependencies": {
echo     "wrangler": "^3.114.17",
echo     "eslint": "^9",
echo     "eslint-config-next": "^14.2.35",
echo     "typescript": "^5"
echo   }
echo } > temp-package.json

echo.
echo 4. Установка базовых зависимостей...
npm install --no-save

echo.
echo 5. Восстановление полных зависимостей...
npm install

echo.
echo 6. Проверка установки...
npm list

echo.
echo Готово! Теперь вы можете запустить проект:
echo npm run dev
echo.

pause