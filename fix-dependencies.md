# Скрипт для исправления зависимостей проекта

## Проблема:
В проекте возникли конфликты версий зависимостей между package.json и package-lock.json.
Ошибка: `npm ci` can only install packages when your package.json and package-lock.json are in sync.

## Решение:

1. Удалите существующие файлы зависимостей
2. Очистите npm кэш
3. Пересоздайте package-lock.json
4. Установите зависимости

### Шаги выполнения:

```bash
# 1. Удалить текущие зависимости
rm -rf node_modules package-lock.json

# 2. Очистить npm кэш
npm cache clean --force

# 3. Пересоздать package-lock.json
npm install

# 4. Проверить установку
npm list
```

## Альтернативный способ (если выше не работает):

```bash
# Если возникают ошибки с правами доступа:
# Запустите PowerShell от имени администратора и выполните:

# Удаление зависимостей
rmdir -Recurse -Force node_modules
Remove-Item package-lock.json -Force

# Очистка кэша npm
npm cache verify

# Пересоздание зависимостей
npm install
```

## Для Windows (через CMD):

```batch
@echo off
echo Удаление зависимостей...
rmdir /s /q node_modules
del package-lock.json

echo Очистка кэша npm...
npm cache verify

echo Установка зависимостей...
npm install

echo Готово!
pause
```

## Для Linux/Mac:

```bash
#!/bin/bash
echo "Удаление зависимостей..."
rm -rf node_modules package-lock.json

echo "Очистка кэша npm..."
npm cache verify

echo "Установка зависимостей..."
npm install

echo "Готово!"
```