# Stage a deployable FunctionWeb source package for the Trae one-click deploy CLI.
#
# The package root is the pnpm workspace root, so `build.sh` / `run.sh` from
# apps/web/deploy are placed at the package root and executed there.
#
# Usage (from the repository root):
#   powershell -NoProfile -File apps/web/deploy/prepare-source.ps1
#
# It prints the prepared source directory and execution config path.
# Runtime values are read from <repo>/.env and written only into
# execution-config.json; nothing secret is printed.

param(
    [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
)

$ErrorActionPreference = 'Stop'

# Only these names are injected into the server runtime. No NEXT_PUBLIC_* value
# is ever forwarded to the browser bundle.
$RuntimeEnvNames = @(
    'APP_DATABASE_URL',
    'APP_DB_SSL',
    'APP_DB_POOL_MAX',
    'APP_DB_QUERY_TIMEOUT_MS',
    'APP_DB_STATEMENT_TIMEOUT_MS',
    'APP_DB_HEALTH_TIMEOUT_MS',
    'APP_DB_DIAG',
    'APP_DB_DIAG_TOKEN',
    'SESSION_COOKIE_NAME',
    'SESSION_COOKIE_SECURE',
    'SESSION_TTL_DAYS',
    'APP_VERSION',
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'S3_FORCE_PATH_STYLE'
)

function Read-DotEnv([string]$path) {
    $values = @{}
    foreach ($line in Get-Content -LiteralPath $path -Encoding UTF8) {
        if ($line -match '^\s*#' -or $line -match '^\s*$') { continue }
        $match = [regex]::Match($line, '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$')
        if (-not $match.Success) { continue }
        $value = $match.Groups[2].Value.Trim()
        if ($value.Length -ge 2) {
            $first = $value.Substring(0, 1)
            $last = $value.Substring($value.Length - 1, 1)
            if (($first -eq '"' -and $last -eq '"') -or ($first -eq "'" -and $last -eq "'")) {
                $value = $value.Substring(1, $value.Length - 2)
            }
        }
        $values[$match.Groups[1].Value] = $value
    }
    return $values
}

$envPath = Join-Path $RepoRoot '.env'
if (-not (Test-Path -LiteralPath $envPath)) {
    throw "missing $envPath"
}
$dotenv = Read-DotEnv $envPath

$runtimeEnv = [ordered]@{}
foreach ($name in $RuntimeEnvNames) {
    if (-not $dotenv.ContainsKey($name) -or [string]::IsNullOrWhiteSpace($dotenv[$name])) {
        throw "missing runtime value for $name in .env"
    }
    $runtimeEnv[$name] = $dotenv[$name]
}

# Production always serves HTTPS on <site-id>.traesite.cn, so the session
# cookie must carry the Secure attribute even when the local .env keeps
# SESSION_COOKIE_SECURE=false for http://localhost development.
$runtimeEnv['SESSION_COOKIE_SECURE'] = 'true'

$tempRoot = [System.IO.Path]::GetTempPath()
$sourceDir = Join-Path $tempRoot ('trae-kb-web-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $sourceDir | Out-Null

$excludeDirs = @('node_modules', '.next', '.turbo')
$excludeFiles = @('tsconfig.tsbuildinfo')

foreach ($item in @('package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', '.npmrc')) {
    $src = Join-Path $RepoRoot $item
    if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $sourceDir $item)
    }
}

# Application sources. Never ship the local node_modules, builds, or logs.
$copyTargets = @(
    @{ From = 'apps\web'; To = 'apps\web' },
    @{ From = 'packages\contracts'; To = 'packages\contracts' }
)
foreach ($target in $copyTargets) {
    $from = Join-Path $RepoRoot $target.From
    $to = Join-Path $sourceDir $target.To
    if (-not (Test-Path -LiteralPath $from)) { continue }
    $null = robocopy $from $to /E /XD $excludeDirs /XF $excludeFiles /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed for $($target.From) with exit code $LASTEXITCODE" }
}

foreach ($script in @('build.sh', 'run.sh')) {
    $src = Join-Path $RepoRoot "apps\web\deploy\$script"
    if (-not (Test-Path -LiteralPath $src)) { throw "missing $src" }
    $raw = [System.IO.File]::ReadAllText($src)
    if ($raw.Contains("`r`n")) { throw "$script contains CRLF line endings; POSIX sh requires LF" }
    Copy-Item -LiteralPath $src -Destination (Join-Path $sourceDir $script)
}

$executionConfig = [ordered]@{
    schema_version = 1
    build          = [ordered]@{
        runtime_key     = 'nodejs20'
        build_script    = 'build.sh'
        output_dir      = 'dist'
        environment     = [ordered]@{}
        timeout_seconds = 3600
    }
    runtime        = [ordered]@{
        runtime_key  = 'nodejs20'
        start_script = 'run.sh'
        port         = 8000
        environment  = $runtimeEnv
    }
}

$configPath = Join-Path $tempRoot ('trae-kb-web-exec-' + [guid]::NewGuid().ToString('N') + '.json')
$executionConfig | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $configPath -Encoding UTF8

Write-Output "SOURCE_DIR=$sourceDir"
Write-Output "EXECUTION_CONFIG=$configPath"
