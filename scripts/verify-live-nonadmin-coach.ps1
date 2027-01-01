# Live Non-Admin Rejection Verification for /api/coach (V3 Preview).
# - Pure ASCII for Windows PowerShell 5.1 and 7+ compatibility.
# - Signs in locally with hidden password and sends ONE POST /api/coach call.
# - Expected result: HTTP 403 ADMIN_REQUIRED (zero Groq quota consumed).

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$PreviewUrl = "https://vocal-chess-v3.vocal-chess.pages.dev/api/coach"
$p = $null
$tok = $null

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Vocal Chess 3.0 - Non-Admin /api/coach Rejection Check" -ForegroundColor Cyan
Write-Host " Expected: HTTP 403 ADMIN_REQUIRED (0 Groq tokens)" -ForegroundColor DarkGray
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

try {
    Set-Location $RepoRoot
    $envLines = Get-Content ".env"
    $supaUrl = ($envLines | Where-Object { $_ -match "^VITE_SUPABASE_URL=" } | Select-Object -First 1) -replace "^VITE_SUPABASE_URL=", ""
    $supaKey = ($envLines | Where-Object { $_ -match "^VITE_SUPABASE_ANON_KEY=" } | Select-Object -First 1) -replace "^VITE_SUPABASE_ANON_KEY=", ""
    $supaUrl = $supaUrl.Trim().TrimEnd("/")
    $supaKey = $supaKey.Trim()

    $email = Read-Host "Non-admin verified account email (Account B)"
    $p = Read-Host "Non-admin account password (hidden)" -AsSecureString
    $plain = [System.Net.NetworkCredential]::new("", $p).Password
    $loginBody = @{ email = $email; password = $plain } | ConvertTo-Json -Compress
    Remove-Variable plain -ErrorAction SilentlyContinue

    $auth = Invoke-RestMethod -Method Post -Uri "$supaUrl/auth/v1/token?grant_type=password" `
        -Headers @{ apikey = $supaKey; "Content-Type" = "application/json" } `
        -Body $loginBody
    Remove-Variable loginBody -ErrorAction SilentlyContinue
    $tok = $auth.access_token

    try {
        $payload = '{"task":"explain","userInput":"test","groundedFacts":["White played e4."]}'
        Invoke-RestMethod -Method Post -Uri $PreviewUrl `
            -Headers @{ Authorization = "Bearer $tok"; "Content-Type" = "application/json" } `
            -Body $payload | Out-Null
        Write-Host "FAIL  Non-admin unexpectedly received HTTP 200!" -ForegroundColor Red
    }
    catch {
        $resp = $_.Exception.Response
        $status = if ($resp) { [int]$resp.StatusCode } else { 0 }
        $body = ""
        if ($resp) {
            $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
            $body = $reader.ReadToEnd()
            $reader.Close()
        }
        if ($status -eq 403 -and $body -match "ADMIN_REQUIRED") {
            Write-Host "PASS  Non-admin rejected cleanly: HTTP 403 ADMIN_REQUIRED" -ForegroundColor Green
        } else {
            Write-Host "FAIL  Unexpected response: HTTP $status body=$body" -ForegroundColor Red
        }
    }
}
catch {
    Write-Host ("Error: " + $_.Exception.Message) -ForegroundColor Red
}
finally {
    Remove-Variable tok, email, auth, plain, loginBody -ErrorAction SilentlyContinue
    if ($null -ne $p) {
        $p.Dispose()
        Remove-Variable p -ErrorAction SilentlyContinue
    }
    [System.GC]::Collect()
    Write-Host "Temporary credentials cleared from memory." -ForegroundColor Cyan
}
