$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

function New-SlawSecret {
    $bytes = New-Object byte[] 32
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $generator.GetBytes($bytes)
        return [Convert]::ToBase64String($bytes)
    }
    finally { $generator.Dispose() }
}

Push-Location $Root
try {
    if (-not (Test-Path -LiteralPath ".env")) {
        @(
            "POSTGRES_PASSWORD=$(New-SlawSecret)"
            "JWT_SECRET=$(New-SlawSecret)"
            "APP_PORT=3000"
        ) | Set-Content -LiteralPath ".env" -Encoding ascii
    }
    if (-not (Test-Path -LiteralPath "backend/.env")) {
        Copy-Item -LiteralPath "backend/.env.example" -Destination "backend/.env"
    }
    docker compose up -d --build --wait
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed. Check docker compose logs." }
    docker compose ps
    Write-Host "Set GEMINI_API_KEY in backend/.env for AI features, then run docker compose up -d."
}
finally { Pop-Location }
