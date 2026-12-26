param(
  [Parameter(Mandatory = $true)][string]$BackupFile,
  [string]$DatabaseUrl = $env:DATABASE_URL,
  [string]$ConfirmRestore = $env:CONFIRM_RESTORE
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $BackupFile)) {
  Write-Error "[restore] ERROR: Backup file not found: $BackupFile"
  exit 1
}

if (-not $DatabaseUrl) {
  Write-Error "[restore] ERROR: DATABASE_URL is not set."
  exit 1
}

if ($ConfirmRestore -ne "YES") {
  Write-Error "[restore] ABORTED: Set CONFIRM_RESTORE=YES to confirm overwriting target database."
  exit 1
}

$shaFile = "$BackupFile.sha256"
if (Test-Path $shaFile) {
  Write-Output "[restore] Verifying SHA-256 checksum..."
  $expected = ((Get-Content $shaFile -TotalCount 1) -split "\s+")[0].Trim().ToLower()
  $actual = (Get-FileHash -Algorithm SHA256 $BackupFile).Hash.ToLower()
  if ($expected -ne $actual) {
    Write-Error "[restore] ERROR: Checksum mismatch (expected $expected, got $actual)."
    exit 1
  }
}

if (-not (Get-Command pg_restore -ErrorAction SilentlyContinue)) {
  Write-Error "[restore] ERROR: pg_restore is not installed on PATH."
  exit 1
}

Write-Output "[restore] Restoring $BackupFile..."
& pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DatabaseUrl" "$BackupFile"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "[restore] Database restore finished successfully."
