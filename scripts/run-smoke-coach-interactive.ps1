# Interactive Admin-Only Live Groq Smoke Test (max 3 requests, Preview only).
# - Pure ASCII for Windows PowerShell 5.1 and 7+ compatibility.
# - Prompts privately for Admin email and hidden password (never echoed/logged).
# - Obtains a short-lived Supabase session token in memory, runs smoke-coach.cjs
#   against the V3 Preview endpoint, and clears all credentials in finally.

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$PreviewBase = "https://vocal-chess-v3.vocal-chess.pages.dev"
$p = $null
$tok = $null

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Vocal Chess 3.0 - Admin-Only Live Groq Smoke Test (3 req)" -ForegroundColor Cyan
Write-Host " Target: $PreviewBase" -ForegroundColor DarkGray
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

try {
    Set-Location $RepoRoot
    $envLines = Get-Content ".env"
    $supaUrl = ($envLines | Where-Object { $_ -match "^VITE_SUPABASE_URL=" } | Select-Object -First 1) -replace "^VITE_SUPABASE_URL=", ""
    $supaKey = ($envLines | Where-Object { $_ -match "^VITE_SUPABASE_ANON_KEY=" } | Select-Object -First 1) -replace "^VITE_SUPABASE_ANON_KEY=", ""
    $supaUrl = $supaUrl.Trim().TrimEnd("/")
    $supaKey = $supaKey.Trim()

    if (-not $supaUrl -or -not $supaKey) {
        throw "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env"
    }

    $email = Read-Host "Admin account email"
    $p = Read-Host "Admin account password (hidden)" -AsSecureString
    $plain = [System.Net.NetworkCredential]::new("", $p).Password

    $loginBody = @{ email = $email; password = $plain } | ConvertTo-Json -Compress
    Remove-Variable plain -ErrorAction SilentlyContinue

    $resp = Invoke-RestMethod -Method Post -Uri "$supaUrl/auth/v1/token?grant_type=password" `
        -Headers @{ apikey = $supaKey; "Content-Type" = "application/json" } `
        -Body $loginBody
    Remove-Variable loginBody -ErrorAction SilentlyContinue

    $tok = $resp.access_token
    if (-not $tok) { throw "No access token returned from Supabase Auth." }

    $env:API_BASE = $PreviewBase
    $env:COACH_AUTH_TOKEN = $tok
    & node scripts/smoke-coach.cjs --confirm-live
}
catch {
    Write-Host ("Smoke test error: " + $_.Exception.Message) -ForegroundColor Red
}
finally {
    Remove-Item Env:COACH_AUTH_TOKEN, Env:API_BASE -ErrorAction SilentlyContinue
    Remove-Variable tok, email, resp, plain, loginBody -ErrorAction SilentlyContinue
    if ($null -ne $p) {
        $p.Dispose()
        Remove-Variable p -ErrorAction SilentlyContinue
    }
    [System.GC]::Collect()
    Write-Host "Temporary credentials cleared from memory and environment." -ForegroundColor Cyan
}
