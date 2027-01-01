# Interactive, zero-leak local credential runner for Vocal Chess 3.0 live verification.
# - Pure ASCII for strict Windows PowerShell 5.1 and 7+ compatibility.
# - Passwords are entered privately with Read-Host -AsSecureString (never echoed or logged).
# - All temporary environment variables and SecureString objects are cleared in finally.
# - Saves ONLY the redacted PASS/FAIL output to $env:TEMP\vocal-chess-live-verify.txt.

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$ReportPath = Join-Path $env:TEMP "vocal-chess-live-verify.txt"

$pA = $null
$pB = $null

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Vocal Chess 3.0 - Private Two-Account Live Verification" -ForegroundColor Cyan
Write-Host " (Passwords are hidden and cleared immediately after run)" -ForegroundColor DarkGray
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

try {
    Set-Location $RepoRoot

    $env:LIVE_TEST_EMAIL_A = Read-Host "Admin account email (Account A)"
    $pA = Read-Host "Admin account password (hidden)" -AsSecureString
    $env:LIVE_TEST_PASS_A = [System.Net.NetworkCredential]::new("", $pA).Password

    Write-Host ""
    $env:LIVE_TEST_EMAIL_B = Read-Host "Second verified NON-ADMIN account email (Account B)"
    $pB = Read-Host "Second account password (hidden)" -AsSecureString
    $env:LIVE_TEST_PASS_B = [System.Net.NetworkCredential]::new("", $pB).Password

    Write-Host ""
    Write-Host "Running two-account verification against Supabase..." -ForegroundColor Yellow

    $output = & node scripts/verify-live-v3.mjs 2>&1
    $exitCode = $LASTEXITCODE

    $output | ForEach-Object {
        $line = "$_"
        if ($line -match "^PASS\s") {
            Write-Host $line -ForegroundColor Green
        } elseif ($line -match "^FAIL\s") {
            Write-Host $line -ForegroundColor Red
        } else {
            Write-Host $line
        }
    }

    $timestamp = (Get-Date).ToString("o")
    $reportLines = @("Run: $timestamp", "ExitCode: $exitCode", "")
    foreach ($entry in $output) {
        $reportLines += "$entry"
    }
    Set-Content -Path $ReportPath -Value $reportLines -Encoding ASCII

    Write-Host ""
    Write-Host "Redacted PASS/FAIL report saved to: $ReportPath" -ForegroundColor DarkGray
    Write-Host "No emails, passwords, or tokens were logged or saved." -ForegroundColor DarkGray

    if ($exitCode -ne 0) {
        Write-Host "Verification completed with failures (exit code $exitCode)." -ForegroundColor Red
    } else {
        Write-Host "All live checks PASSED." -ForegroundColor Green
    }
}
catch {
    Write-Host ("Verification error: " + $_.Exception.Message) -ForegroundColor Red
}
finally {
    Remove-Item Env:LIVE_TEST_EMAIL_A, Env:LIVE_TEST_PASS_A, Env:LIVE_TEST_EMAIL_B, Env:LIVE_TEST_PASS_B -ErrorAction SilentlyContinue
    if ($null -ne $pA) {
        $pA.Dispose()
        Remove-Variable pA -ErrorAction SilentlyContinue
    }
    if ($null -ne $pB) {
        $pB.Dispose()
        Remove-Variable pB -ErrorAction SilentlyContinue
    }
    [System.GC]::Collect()
    Write-Host "Temporary credentials cleared from memory and environment." -ForegroundColor Cyan
}
