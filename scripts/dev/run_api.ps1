$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$Python = Join-Path $Root ".venv\Scripts\python.exe"
if (-not (Test-Path $Python)) {
    throw "未找到 .venv，请先执行: py -3.12 -m venv .venv; .\.venv\Scripts\python.exe -m pip install -e `"services/backend[dev]`""
}
Push-Location (Join-Path $Root "services\backend")
try {
    & $Python -m uvicorn app.main:app --host 127.0.0.1 --port 8010 --reload
} finally {
    Pop-Location
}
