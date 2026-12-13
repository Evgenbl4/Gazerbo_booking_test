#!/bin/bash

# Альтернативный скрипт для установки зависимостей в Linux/Mac среде
echo "=== Установка зависимостей для gazebo-booking ==="

# Создание временного каталога
TEMP_DIR="/tmp/npm-temp-$$"
mkdir -p "$TEMP_DIR"
echo "Используем временный каталог: $TEMP_DIR"

# Установка npm с флагом --cache
echo "Установка зависимостей..."
npm install --cache="$TEMP_DIR/npm-cache" --prefer-offline

# Проверка установки
if [ $? -eq 0 ]; then
    echo "Зависимости успешно установлены!"
    echo "Очистка временного каталога..."
    rm -rf "$TEMP_DIR"
else
    echo "Ошибка при установке зависимостей"
    rm -rf "$TEMP_DIR"
    exit 1
fi

echo "Готово!"