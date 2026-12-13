# Установка SSH ключа для GitHub

## Шаги установки SSH ключа

### 1. Создание SSH ключа (если его нет)

Откройте PowerShell или Git Bash и выполните команду:
```bash
ssh-keygen -t rsa -b 4096 -C "ваш_email@example.com"
```

При запросе:
- Укажите путь сохранения (по умолчанию: `~/.ssh/id_rsa`)
- Установите пароль для ключа (необязательно, но рекомендуется)

### 2. Запуск SSH агента

Если используете Windows:
```bash
# Запустить ssh-agent
eval "$(ssh-agent -s)"

# Добавить ключ в агент
ssh-add ~/.ssh/id_rsa
```

### 3. Добавление ключа в GitHub

1. Скопируйте содержимое публичного ключа:
```bash
cat ~/.ssh/id_rsa.pub
```

2. Перейдите в GitHub:
   - В левом верхнем углу нажмите на ваш аватар
   - Выберите "Settings"
   - В левом меню выберите "SSH and GPG keys"
   - Нажмите "New SSH key"
   - В поле "Title" введите имя (например, "My Windows PC")
   - В поле "Key" вставьте скопированный ключ
   - Нажмите "Add SSH key"

### 4. Проверка подключения

Проверьте соединение с GitHub:
```bash
ssh -T git@github.com
```

Если всё успешно, вы увидите сообщение: `Hi username! You've successfully authenticated, but GitHub does not provide shell access.`

## Альтернативный способ (через VS Code)

Если вы уже использовали VS Code для работы с GitHub:
1. В VS Code откройте командную панель (Ctrl+Shift+P)
2. Найдите и выберите "Git: Clone Repository"
3. Введите URL репозитория в формате `git@github.com:ваш_логин/имя_репозитория.git`
4. VS Code автоматически предложит использовать SSH ключ

## Для вашего проекта

После установки SSH ключа выполните:
```bash
cd D:\AI\Projects\gazebo-booking
git remote set-url origin git@github.com:ваш_логин/Gazerbo_booking_test.git
git push -u origin main
```