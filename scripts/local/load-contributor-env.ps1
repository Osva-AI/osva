# Contributor Journey B environment for Windows (not auto-loaded by Node).
# Usage: . ./scripts/local/load-contributor-env.ps1
# Optional REMOTE_HTTP dev: . ./scripts/local/load-contributor-env.ps1 -RemoteHttpDev
# Secrets: read from gitignored .osva/* files; never printed to the console.

param(
  [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path,
  [switch]$RemoteHttpDev
)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "contributor-stack-process.ps1")

$pgPort = Get-ContributorPostgresHostPort -RepoRoot $RepoRoot
if (-not $env:OSVA_POSTGRES_HOST_PORT) {
  $env:OSVA_POSTGRES_HOST_PORT = [string]$pgPort
}

if (-not $env:OSVA_DATABASE_URL) {
  $env:OSVA_DATABASE_URL = "postgres://osva:osva@127.0.0.1:$pgPort/osva"
}

if (-not $env:OSVA_VALKEY_URL) {
  $env:OSVA_VALKEY_URL = "redis://127.0.0.1:6379"
}

# Worker-only (do not export for M19.2 / Example 19 REMOTE_HTTP — TRUSTED root forces STDIO MCP).
$script:OsvaWorkerTrustedRuntimeRoot = Join-Path $RepoRoot "trusted-runtime"

if (-not $env:OSVA_ARTIFACT_FILESYSTEM_ROOT) {
  $env:OSVA_ARTIFACT_FILESYSTEM_ROOT = Join-Path $RepoRoot ".osva\artifacts"
}
if (-not $env:OSVA_ARTIFACT_STORAGE_DRIVER) {
  $env:OSVA_ARTIFACT_STORAGE_DRIVER = "filesystem"
}
if (-not $env:OSVA_ARTIFACT_MAX_BYTES) {
  $env:OSVA_ARTIFACT_MAX_BYTES = "67108864"
}
if (-not $env:OSVA_WEB_HOST) {
  $env:OSVA_WEB_HOST = "127.0.0.1"
}
if (-not $env:OSVA_WEB_PORT) {
  $env:OSVA_WEB_PORT = "3000"
}
if (-not $env:OSVA_KNOWLEDGE_EMBEDDING_PROVIDER) {
  $env:OSVA_KNOWLEDGE_EMBEDDING_PROVIDER = "DETERMINISTIC"
}
if (-not $env:OSVA_KNOWLEDGE_EMBEDDING_MODEL) {
  $env:OSVA_KNOWLEDGE_EMBEDDING_MODEL = "deterministic-v1"
}
if (-not $env:OSVA_KNOWLEDGE_EMBEDDING_DIMENSIONS) {
  $env:OSVA_KNOWLEDGE_EMBEDDING_DIMENSIONS = "384"
}

# Managed credential master key (web + worker). Never printed. Never overwritten.
if (-not $env:OSVA_CREDENTIAL_MASTER_KEY -and -not $env:OSVA_CREDENTIAL_MASTER_KEY_FILE) {
  $keyDir = Join-Path $RepoRoot ".osva"
  if (-not (Test-Path $keyDir)) {
    New-Item -ItemType Directory -Path $keyDir | Out-Null
  }
  $keyFile = Join-Path $keyDir "credential-master.key"
  if (-not (Test-Path $keyFile)) {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    Set-Content -Path $keyFile -Value ([Convert]::ToBase64String($bytes)) -NoNewline
  }
  $env:OSVA_CREDENTIAL_MASTER_KEY_FILE = $keyFile
  if (-not $env:OSVA_CREDENTIAL_KEY_ID) {
    $env:OSVA_CREDENTIAL_KEY_ID = "local-1"
  }
}

# Human auth (web + console). Console BFF forwards the browser (or console) origin on
# mutations; the web process must trust that origin for CSRF, not only its own base URL.
if (-not $env:OSVA_CONSOLE_PORT) {
  $env:OSVA_CONSOLE_PORT = "4174"
}
if (-not $env:OSVA_CONSOLE_VITE_PORT) {
  $env:OSVA_CONSOLE_VITE_PORT = "5173"
}
$contributorWebOrigin = "http://127.0.0.1:$($env:OSVA_WEB_PORT)"
$contributorConsoleOrigin = "http://127.0.0.1:$($env:OSVA_CONSOLE_PORT)"
$contributorViteOrigin = "http://127.0.0.1:$($env:OSVA_CONSOLE_VITE_PORT)"
if (-not $env:OSVA_AUTH_BASE_URL) {
  $env:OSVA_AUTH_BASE_URL = $contributorWebOrigin
}
if (-not $env:OSVA_AUTH_TRUSTED_ORIGINS) {
  $env:OSVA_AUTH_TRUSTED_ORIGINS = @(
    $contributorWebOrigin,
    $contributorConsoleOrigin,
    $contributorViteOrigin
  ) -join ","
} else {
  $mergedTrustedOrigins = [System.Collections.Generic.HashSet[string]]::new(
    [StringComparer]::Ordinal
  )
  foreach ($required in @(
      $contributorWebOrigin,
      $contributorConsoleOrigin,
      $contributorViteOrigin
    )) {
    [void]$mergedTrustedOrigins.Add($required)
  }
  foreach ($segment in $env:OSVA_AUTH_TRUSTED_ORIGINS.Split(",")) {
    $origin = $segment.Trim()
    if ($origin.Length -gt 0) {
      [void]$mergedTrustedOrigins.Add($origin)
    }
  }
  $env:OSVA_AUTH_TRUSTED_ORIGINS = ($mergedTrustedOrigins | ForEach-Object { $_ }) -join ","
}

if (-not $env:OSVA_AUTH_SECRET -or $env:OSVA_AUTH_SECRET.Length -lt 32) {
  $authFile = Join-Path $RepoRoot ".osva\auth-secret.txt"
  if (Test-Path $authFile) {
    $env:OSVA_AUTH_SECRET = (Get-Content $authFile -Raw).Trim()
  } else {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $env:OSVA_AUTH_SECRET = [Convert]::ToBase64String($bytes)
    Set-Content -Path $authFile -Value $env:OSVA_AUTH_SECRET -NoNewline
  }
}

$enableRemoteHttp = $RemoteHttpDev.IsPresent -or ($env:OSVA_REMOTE_HTTP_DEV_PROFILE -eq "true")
if ($enableRemoteHttp) {
  if (-not $env:OSVA_RUNTIME_CAPABILITY_SECRET) {
    $capFile = Join-Path $RepoRoot ".osva\runtime-capability-secret.txt"
    if (Test-Path $capFile) {
      $env:OSVA_RUNTIME_CAPABILITY_SECRET = (Get-Content $capFile -Raw).Trim()
    } else {
      $bytes = New-Object byte[] 32
      [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
      $env:OSVA_RUNTIME_CAPABILITY_SECRET = [Convert]::ToBase64String($bytes)
      Set-Content -Path $capFile -Value $env:OSVA_RUNTIME_CAPABILITY_SECRET -NoNewline
    }
  }
  $env:OSVA_RUNTIME_CAPABILITY_HOST = "127.0.0.1"
  $env:OSVA_RUNTIME_CAPABILITY_PORT = "8787"
  $env:OSVA_RUNTIME_CAPABILITY_BASE_URL = "http://127.0.0.1:8787"
  $env:OSVA_REMOTE_HTTP_ALLOW_PRIVATE_NETWORKS = "true"
  $env:OSVA_MCP_CONNECTOR_ALLOW_PRIVATE_NETWORKS = "true"
}

$bootstrapPath = Join-Path $RepoRoot ".osva\bootstrap-output.txt"
if (Test-Path $bootstrapPath) {
  $lines = Get-Content $bootstrapPath
  $keyLine = $lines | Where-Object { $_ -match "^osva_ak_" } | Select-Object -First 1
  if ($keyLine -and -not $env:OSVA_API_KEY) {
    $env:OSVA_API_KEY = $keyLine.Trim()
  }
}

$localSecrets = Join-Path $RepoRoot ".osva\local-secrets.ps1"
if (Test-Path $localSecrets) {
  . $localSecrets
}

# Example 19 / M19.2 live defaults (host stack; no secrets)
if (-not $env:OSVA_BASE_URL) {
  $env:OSVA_BASE_URL = "http://127.0.0.1:3000"
}
if (-not $env:OSVA_AGENT_RUNTIME_URL) {
  $env:OSVA_AGENT_RUNTIME_URL = "http://127.0.0.1:8799/execute"
}
if (-not $env:OSVA_MCP_CONNECTOR_URL) {
  $env:OSVA_MCP_CONNECTOR_URL = "http://127.0.0.1:8798/mcp"
}
if (-not $env:OSVA_MODEL_PROFILE_VERSION_ID) {
  $env:OSVA_MODEL_PROFILE_VERSION_ID = "b992963f-1708-48a5-990e-144cec402259"
}

Write-Host "Contributor env loaded (PostgreSQL host port $pgPort, web :$($env:OSVA_WEB_PORT)). API key present: $($null -ne $env:OSVA_API_KEY -and $env:OSVA_API_KEY.Length -gt 0). REMOTE_HTTP dev profile: $enableRemoteHttp."
