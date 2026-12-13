# Скрипт для экспорта проекта в новый репозиторий
param(
    [string]$DestinationPath = "D:\AI\Projects\gazebo-booking-export"
)

# Создаем директорию назначения
if (!(Test-Path $DestinationPath)) {
    New-Item -ItemType Directory -Path $DestinationPath
}

# Копируем основные файлы проекта
Copy-Item -Path ".gitignore", "README.md", "package.json", "package-lock.json", "next.config.js", "tsconfig.json", "eslint.config.mjs", "postcss.config.mjs" -Destination $DestinationPath

# Копируем директории
Copy-Item -Path "src" -Recurse -Destination $DestinationPath
Copy-Item -Path "scripts" -Recurse -Destination $DestinationPath

# Копируем документацию
Copy-Item -Path "AGENTS.md", "TESTING.md" -Destination $DestinationPath

# Создаем .env файлы
Copy-Item -Path ".env.local", ".env.local.test" -Destination $DestinationPath

Write-Host "Проект успешно экспортирован в $DestinationPath"