# PowerShell script to fix npm permissions and install dependencies
# Run this as Administrator

Write-Host "=== Fixing npm permissions and installing dependencies ==="

# Stop any npm processes that might be running
Get-Process | Where-Object {$_.ProcessName -like "*npm*"} | Stop-Process -Force -ErrorAction SilentlyContinue

# Clear npm cache
Write-Host "Clearing npm cache..."
npm cache verify

# Try to delete the problematic cache directory manually
$cachePath = "$env:APPDATA\npm-cache\_cacache"
if (Test-Path $cachePath) {
    Write-Host "Removing npm cache directory..."
    Remove-Item -Recurse -Force $cachePath -ErrorAction SilentlyContinue
}

# Create a new package.json with compatible versions
$packageJson = @{
    name = "gazebo-booking-test"
    version = "1.0.0"
    description = "Test deployment of gazebo booking application"
    main = "index.js"
    scripts = @{
        build = "next build"
        dev = "next dev"
        start = "next start"
        deploy = "wrangler deploy"
        "test-env" = "node scripts/switch-env.js test"
        "main-env" = "node scripts/switch-env.js main"
    }
    dependencies = @{
        "next" = "^14.2.35"
        "react" = "^18.3.1"
        "react-dom" = "^18.3.1"
        "date-fns" = "^2.30.0"
        "@supabase/supabase-js" = "^2.119.2"
        "@tma.js/init-data-node" = "^2.0.8"
        "@tma.js/sdk" = "^3.3.0"
    }
    devDependencies = @{
        "wrangler" = "^3.114.17"
        "@types/node" = "^20"
        "@types/react" = "^18.3.1"
        "@types/react-dom" = "^18.3.1"
        "eslint" = "^8.57.0"
        "eslint-config-next" = "^14.2.35"
        "typescript" = "^5"
    }
}

# Convert to JSON and write to file
$packageJson | ConvertTo-Json -Depth 3 | Set-Content package.json

Write-Host "Package.json created successfully"

# Install dependencies with legacy peer deps
Write-Host "Installing dependencies..."
npm install --legacy-peer-deps --no-audit

Write-Host "Installation completed!"