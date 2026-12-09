$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$Python = Join-Path $Root ".venv\Scripts\python.exe"
Push-Location (Join-Path $Root "services\backend")
try {
    & $Python -m alembic upgrade head
} finally {
    Pop-Location
}
