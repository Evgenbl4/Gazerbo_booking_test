# Скрипт установки проекта

## Как использовать

1. Установите Node.js (версия 18 или выше)
2. Откройте командную строку в директории проекта
3. Запустите скрипт:

```bash
# Для Windows
install-project.bat

# Для Linux/Mac
chmod +x install-project.sh && ./install-project.sh
```

## Содержание скрипта

```bash
#!/bin/bash
echo "Установка проекта gazebo-booking..."

# Проверка установленного Node.js
if ! command -v node &> /dev/null; then
    echo "Node.js не установлен. Пожалуйста, установите Node.js версии 18 или выше."
    exit 1
fi

# Установка зависимостей
echo "Установка зависимостей..."
npm install

# Проверка успешной установки
if [ $? -eq 0 ]; then
    echo "Проект успешно установлен!"
    echo "Для запуска используйте: npm run dev"
else
    echo "Ошибка при установке проекта"
    exit 1
fi
```

## Для Windows

```batch
@echo off
echo Установка проекта gazebo-booking...
echo.

REM Проверка установленного Node.js
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo Node.js не установлен. Пожалуйста, установите Node.js версии 18 или выше.
    pause
    exit /b 1
)

REM Установка зависимостей
echo Установка зависимостей...
npm install

REM Проверка успешной установки
if %errorlevel% equ 0 (
    echo Проект успешно установлен!
    echo Для запуска используйте: npm run dev
) else (
    echo Ошибка при установке проекта
    pause
    exit /b 1
)
```