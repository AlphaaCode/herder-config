# Alpha desk: the Herdr desktop app with your projects, an Images panel, and Instagram, Discord and Claude Duet beside the terminal.
#   powershell -ExecutionPolicy Bypass -File install.ps1
# 1. installs the Herdr desktop app with its official installer, if it is not there
# 2. builds the two small helpers (web pages, MobaXterm) from the source in helper-src (needs Rust)
# 3. copies the setup into %USERPROFILE%\.config\herdr-app and switches it on
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$app = Join-Path $env:LOCALAPPDATA "Programs\herdr-app\herdr-app.exe"
$appHome = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $env:USERPROFILE ".config\herdr-app" }

foreach ($need in "node", "git") {
    if (-not (Get-Command $need -ErrorAction SilentlyContinue)) { throw "$need was not found. Install it, open a new terminal, and run this again." }
}

if (-not (Test-Path $app)) {
    Write-Host "1/3 Installing the Herdr desktop app (official installer from releases.herdr.dev)"
    Invoke-RestMethod "https://releases.herdr.dev/app/install.ps1" | Invoke-Expression
    if (-not (Test-Path $app)) { throw "The Herdr app did not install." }
} else { Write-Host "1/3 The Herdr desktop app is already installed" }

Write-Host "2/3 Helpers for Instagram, Discord and Duet, and for MobaXterm"
$helpers = @{ "herdr-webview.exe" = "alpha-web"; "herdr-dockapp.exe" = "alpha-app" }
if (-not ($helpers.GetEnumerator() | Where-Object { -not (Test-Path (Join-Path $here "mods\$($_.Value)\bin\$($_.Key)")) })) { Write-Host "    already built" }
elseif (Get-Command cargo -ErrorAction SilentlyContinue) {
    Write-Host "    building from source, this can take several minutes the first time"
    Push-Location (Join-Path $here "helper-src")
    # Windows PowerShell turns a program's progress text into errors under Stop, so relax it for the build.
    $ErrorActionPreference = "Continue"
    cargo build --release --locked
    $built = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    Pop-Location
    if ($built -eq 0) {
        foreach ($h in $helpers.GetEnumerator()) {
            $bin = Join-Path $here "mods\$($h.Value)\bin"
            New-Item -ItemType Directory -Force $bin | Out-Null
            Copy-Item (Join-Path $here "helper-src\target\release\$($h.Key)") $bin -Force
        }
    } else { Write-Warning "The helpers did not build. Everything else still works; Instagram, Discord, Duet and MobaXterm will say a part is missing. The error is above." }
} else { Write-Warning "Rust (cargo) was not found, so Instagram, Discord, Duet and MobaXterm stay off for now. Install it from https://rustup.rs and run this again." }

Write-Host "3/3 Turning it on"
Get-Process herdr-webview, herdr-dockapp -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$appHome*" } | Stop-Process -Force
if (-not (Get-Process herdr-app -ErrorAction SilentlyContinue)) { Start-Process $app }
for ($i = 0; $i -lt 60 -and -not (Test-Path (Join-Path $appHome "keys.json")); $i++) { Start-Sleep -Milliseconds 500 }
Start-Sleep -Seconds 2
node (Join-Path $here "setup.mjs") $app
if ($LASTEXITCODE) { throw "The setup did not finish. The reason is above." }
