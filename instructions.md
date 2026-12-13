# Скрипт для создания нового репозитория и установки проекта

## Шаг 1: Создание нового репозитория на GitHub через API

1. Перейдите в ваш профиль GitHub
2. Нажмите кнопку "New repository"
3. Введите имя репозитория (например, `gazebo-booking`)
4. Выберите публичный доступ
5. Не выбирайте "Initialize this repository with a README"

## Шаг 2: Клонирование нового репозитория

```bash
git clone https://github.com/ваш_логин/gazebo-booking.git
cd gazebo-booking
```

## Шаг 3: Копирование файлов проекта

Скопируйте все файлы из экспортированной директории в новую папку:

```bash
# Удалите существующие файлы (если есть)
rm -rf ./*
rm -rf .git

# Скопируйте файлы из экспорта
cp -r /path/to/gazebo-booking-export/* ./

# Или если вы на Windows:
xcopy "D:\AI\Projects\gazebo-booking-export\*" . /E /I
```

## Шаг 4: Настройка Git

```bash
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/ваш_логин/gazebo-booking.git
git branch -M main
git push -u origin main
```

## Шаг 5: Установка зависимостей

```bash
npm install
```

## Шаг 6: Запуск проекта

```bash
npm run dev
```

Этот процесс создаст новый репозиторий с полным содержимым проекта. 