# Installs the Veilryn UI prototype (userChrome.css + userContent.css)
# into a LibreWolf/Firefox profile.
#
# Usage:
#   .\install.ps1 -ProfilePath "C:\Users\<you>\AppData\Roaming\librewolf\Profiles\xxxx.Profile"
#
# What it does:
#   1. Checks the folder really is a browser profile (has prefs.js).
#   2. Backs up any existing userChrome.css / userContent.css with a timestamp.
#   3. Copies the Veilryn files into <profile>\chrome\.
#   4. Makes sure custom CSS is enabled
#      (toolkit.legacyUserProfileCustomizations.stylesheets = true in user.js).

param(
    [Parameter(Mandatory = $true)]
    [string]$ProfilePath
)

$ErrorActionPreference = 'Stop'
# The CSS lives with the browser branding; the profile needs Firefox's file names.
$source = Join-Path $PSScriptRoot '..\branding\firefox\content'
$files  = [ordered]@{ 'userChrome.css' = 'veilryn-chrome.css'; 'userContent.css' = 'veilryn-content.css' }

if (-not (Test-Path -LiteralPath (Join-Path $ProfilePath 'prefs.js'))) {
    throw "Not a browser profile (no prefs.js): $ProfilePath"
}

$chrome = Join-Path $ProfilePath 'chrome'
New-Item -ItemType Directory -Force -Path $chrome | Out-Null

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
foreach ($name in $files.Keys) {
    $target = Join-Path $chrome $name
    if (Test-Path -LiteralPath $target) {
        $backup = Join-Path $chrome ($name -replace '\.css$', ".backup-$stamp.css")
        Copy-Item -LiteralPath $target -Destination $backup
        Write-Host "Backed up $name -> $(Split-Path $backup -Leaf)"
    }
    Copy-Item -LiteralPath (Join-Path $source $files[$name]) -Destination $target -Force
    Write-Host "Installed $name"
}

# Enable custom CSS. user.js is applied at every start; only add the line if missing.
$userJs = Join-Path $ProfilePath 'user.js'
$prefLine = 'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);'
$hasPref = (Test-Path -LiteralPath $userJs) -and
           (Select-String -LiteralPath $userJs -SimpleMatch 'toolkit.legacyUserProfileCustomizations.stylesheets' -Quiet)
if (-not $hasPref) {
    # Write without a byte-order mark (PowerShell 5.1's utf8 adds one); start on a new line.
    $prefix = if ((Test-Path -LiteralPath $userJs) -and
                  -not ([IO.File]::ReadAllText($userJs)).EndsWith("`n") -and
                  (Get-Item -LiteralPath $userJs).Length -gt 0) { "`r`n" } else { '' }
    [IO.File]::AppendAllText($userJs, "$prefix$prefLine`r`n", (New-Object Text.UTF8Encoding $false))
    Write-Host 'Enabled custom CSS in user.js'
}

if (Get-Process librewolf, firefox -ErrorAction SilentlyContinue) {
    Write-Host 'Browser is running: fully quit and restart it to load Veilryn.' -ForegroundColor Yellow
} else {
    Write-Host 'Done. Start the browser to load Veilryn.'
}
