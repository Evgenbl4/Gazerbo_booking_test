# Установка и запуск проекта gazebo-booking

## Предварительные требования

- Node.js (версия 18 или выше)
- npm или yarn

## Шаги установки

### 1. Клонирование репозитория
```bash
git clone https://github.com/ваш_логин/Gazerbo_booking_test.git
cd Gazerbo_booking_test
```

### 2. Установка зависимостей
```bash
npm install
```

### 3. Настройка переменных окружения
Создайте файл `.env.local` в корне проекта со следующими переменными:
```
# Пример содержимого .env.local
NEXT_PUBLIC_API_URL=http://localhost:3000/api
DATABASE_URL=postgresql://user:password@localhost:5432/gazebo_booking
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=your_google_maps_api_key
```

### 4. Запуск проекта
```bash
# Для разработки
npm run dev

# Для продакшена
npm run build
npm run start
```

## Структура проекта

- `src/` - основной код приложения
- `scripts/` - вспомогательные скрипты
- `public/` - статические файлы
- `styles/` - файлы стилей

## Команды npm

- `npm run dev` - запуск разработческого сервера
- `npm run build` - сборка для продакшена
- `npm run start` - запуск собранного приложения
- `npm run test` - запуск тестов