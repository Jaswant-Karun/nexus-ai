param(
  [string]$DatabaseUrl = $env:DATABASE_URL,
  [string]$BackupDir = ".\backups",
  [int]$RetentionDays = 14,
  [string]$QdrantUrl = $env:QDRANT_URL,
  [string]$QdrantApiKey = $env:QDRANT_API_KEY
)

$ErrorActionPreference = "Stop"

if (-not $DatabaseUrl) {
  Write-Error "[backup] ERROR: DATABASE_URL is not set."
  exit 1
}

if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
  Write-Error "[backup] ERROR: pg_dump is not installed on PATH."
  exit 1
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$pgFile = Join-Path $BackupDir "nexus_pg_${timestamp}.dump"

Write-Output "[backup] Dumping PostgreSQL to $pgFile..."
& pg_dump --format=custom --no-owner --no-privileges --dbname="$DatabaseUrl" --file="$pgFile"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$hash = (Get-FileHash -Algorithm SHA256 $pgFile).Hash.ToLower()
"$hash  $(Split-Path $pgFile -Leaf)" | Out-File -Encoding ascii "$pgFile.sha256"

if ($QdrantUrl) {
  $qUrl = "$($QdrantUrl.TrimEnd('/'))/snapshots"
  Write-Output "[backup] Triggering Qdrant snapshot at $qUrl..."
  try {
    $headers = @{}
    if ($QdrantApiKey) { $headers["api-key"] = $QdrantApiKey }
    $snap = Invoke-WebRequest -Uri $qUrl -Method POST -Headers $headers -UseBasicParsing
    $snap.Content | Out-File -Encoding utf8 (Join-Path $BackupDir "qdrant_snapshot_${timestamp}.json")
  } catch {
    Write-Warning "[backup] Qdrant snapshot skipped/unavailable: $($_.Exception.Message)"
  }
}

$cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem -Path $BackupDir -File | Where-Object {
  ($_.Name -like "nexus_pg_*.dump*" -or $_.Name -like "qdrant_snapshot_*.json") -and $_.LastWriteTime -lt $cutoff
} | Remove-Item -Force -ErrorAction SilentlyContinue

Write-Output "[backup] Completed: $pgFile"
