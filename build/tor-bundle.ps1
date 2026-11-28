# Fetches the official Tor Expert Bundle for Veilryn's Tor mode and verifies
# it before anything is extracted (docs/tor-mode-plan.md, section 5):
#   1. the Tor Browser Developers signing key must have the pinned fingerprint
#      (build/tor-bundle.json); the key is kept in build/keys/ after first use;
#   2. the bundle's .asc signature must be valid and made by that key;
#   3. the signed checksum list (sha256sums-signed-build.txt) must verify too,
#      and must list the bundle's SHA-256;
#   4. the SHA-256 must equal the one recorded in build/tor-bundle.json
#      (recorded on first run, after steps 1-3 passed; review that diff).
# Any failure stops the script; nothing unverified is extracted or run.
#
# Output: C:\mozilla-source\tor-bundle\<version>\ (tor.exe, pluggable
# transports, geoip, licences). Nothing is executed here.
#
# Use: powershell -File build\tor-bundle.ps1 [-OutRoot <folder>]
param([string]$OutRoot = 'C:\mozilla-source\tor-bundle')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$manifestPath = Join-Path $PSScriptRoot 'tor-bundle.json'
$m = Get-Content $manifestPath -Raw | ConvertFrom-Json
$pinned = ($m.signingKeyFingerprint -replace '\s', '').ToUpper()
if ($pinned -notmatch '^[0-9A-F]{40}$') { throw 'signingKeyFingerprint in tor-bundle.json is not a 40-character fingerprint.' }

# Git for Windows ships GnuPG; use it unless gpg is already on PATH.
$gitUsrBin = Join-Path ${env:ProgramFiles} 'Git\usr\bin'
function Find-Tool([string]$name) {
    $c = Get-Command $name -ErrorAction SilentlyContinue
    if ($c) { return $c.Source }
    $p = Join-Path $gitUsrBin "$name.exe"
    if (Test-Path $p) { return $p }
    throw "$name not found (install Git for Windows or GnuPG)."
}
$gpg = Find-Tool 'gpg'; $gpgv = Find-Tool 'gpgv'; $tar = Find-Tool 'tar'
# Git's GnuPG and tar are MSYS programs: they need /c/... paths, not C:\...
$msys = $gpg -like "*\usr\bin\*"
function P([string]$path) {
    if (-not $msys) { return $path }
    $full = [IO.Path]::GetFullPath($path)
    '/' + $full.Substring(0, 1).ToLower() + ($full.Substring(2) -replace '\\', '/')
}
# Native tools write progress to stderr; that's not a failure (exit codes are checked).
# (Arguments go in one array: PowerShell would read "--x" as a parameter of Run.)
function Run([string]$exe, [string[]]$argv) {
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { & $exe @argv 2>$null } finally { $ErrorActionPreference = $old }
}

$work = Join-Path ([IO.Path]::GetTempPath()) "veilryn-tor-bundle-$PID"
New-Item -ItemType Directory -Force $work | Out-Null
try {
    # --- 1. The signing key, pinned by fingerprint ------------------------------
    $keyDir = Join-Path $PSScriptRoot 'keys'
    $keyFile = Join-Path $keyDir 'tor-browser-developers.asc'
    $gnupgHome = Join-Path $work 'gnupg'
    New-Item -ItemType Directory -Force $gnupgHome | Out-Null
    if (-not (Test-Path $keyFile)) {
        "Fetching the Tor Browser Developers key ($($m.signingKeyEmail)) over WKD..."
        Run $gpg @('--homedir', (P $gnupgHome), '--batch', '--quiet', '--auto-key-locate', 'nodefault,wkd', '--locate-keys', $m.signingKeyEmail) | Out-Null
        $armored = Run $gpg @('--homedir', (P $gnupgHome), '--batch', '--armor', '--export', $pinned)
        if (-not $armored) { throw "No key with fingerprint $pinned was found for $($m.signingKeyEmail)." }
        New-Item -ItemType Directory -Force $keyDir | Out-Null
        [IO.File]::WriteAllLines($keyFile, [string[]]$armored)
    }
    Run $gpg @('--homedir', (P $gnupgHome), '--batch', '--quiet', '--import', (P $keyFile)) | Out-Null
    $fprs = Run $gpg @('--homedir', (P $gnupgHome), '--batch', '--with-colons', '--fingerprint') |
        Where-Object { $_ -like 'fpr:*' } | ForEach-Object { ($_ -split ':')[9] }
    if ($fprs -notcontains $pinned) { throw "build/keys/tor-browser-developers.asc does not contain the pinned key $pinned." }
    $keyring = Join-Path $work 'tor.keyring'
    Run $gpg @('--homedir', (P $gnupgHome), '--batch', '--output', (P $keyring), '--export', $pinned) | Out-Null
    if (-not (Test-Path $keyring)) { throw "Could not export the pinned key." }
    "Signing key: $pinned"

    # --- 2. Download the bundle and the signed checksum list ------------------
    $file = "tor-expert-bundle-$($m.platform)-$($m.version).tar.gz"
    $sums = 'sha256sums-signed-build.txt'
    $base = "$($m.baseUrl)/$($m.version)"
    foreach ($f in @($file, "$file.asc", $sums, "$sums.asc")) {
        Invoke-WebRequest -UseBasicParsing -Uri "$base/$f" -OutFile (Join-Path $work $f)
    }
    "Downloaded $file ($([Math]::Round((Get-Item (Join-Path $work $file)).Length / 1MB, 1)) MB) from $base"

    # --- 3. Signatures: valid, and made by the pinned key ---------------------
    function Test-Signature([string]$target) {
        $status = Run $gpgv @('--status-fd', '1', '--keyring', (P $keyring), (P (Join-Path $work "$target.asc")), (P (Join-Path $work $target)))
        if ($LASTEXITCODE -ne 0) { throw "Bad or missing signature on $target." }
        # VALIDSIG <signing-key-fpr> ... <primary-key-fpr>
        $valid = $status | Where-Object { $_ -match '^\[GNUPG:\] VALIDSIG ' } | Select-Object -First 1
        if (-not $valid -or ($valid -split ' ')[-1] -ne $pinned) { throw "$target is not signed by the pinned key." }
        "Good signature: $target"
    }
    Test-Signature $file
    Test-Signature $sums

    # --- 4. Checksums ----------------------------------------------------------
    $hash = (Get-FileHash (Join-Path $work $file) -Algorithm SHA256).Hash.ToLower()
    $listed = Get-Content (Join-Path $work $sums) | Where-Object { $_ -match "^([0-9a-f]{64})\s+\*?$([regex]::Escape($file))$" } |
        ForEach-Object { ($_ -split '\s+')[0] }
    if ($listed -ne $hash) { throw "SHA-256 of $file is not in the signed checksum list." }
    if ($m.sha256) {
        if ($m.sha256 -ne $hash) { throw "SHA-256 of $file ($hash) differs from the one recorded in tor-bundle.json ($($m.sha256))." }
        "SHA-256 matches tor-bundle.json"
    } else {
        $m.sha256 = $hash
        ($m | ConvertTo-Json) | Set-Content -Encoding utf8 $manifestPath
        "Recorded SHA-256 $hash in tor-bundle.json (first run: review and commit it)"
    }

    # --- 5. Extract (only now) ------------------------------------------------
    $out = Join-Path $OutRoot $m.version
    if (Test-Path $out) { Remove-Item -Recurse -Force $out }
    New-Item -ItemType Directory -Force $out | Out-Null
    Run $tar @('-xzf', (P (Join-Path $work $file)), '-C', (P $out)) | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Extracting $file failed." }
    [IO.File]::WriteAllText((Join-Path $out 'VERIFIED.txt'),
        "$file`r`nsha256 $hash`r`nsigned by $pinned`r`nverified $((Get-Date).ToUniversalTime().ToString('u'))`r`n")
    "Extracted to $out"
    Get-ChildItem -Recurse -File $out | ForEach-Object { '  {0,-60} {1,8:N0} KB' -f $_.FullName.Substring($out.Length + 1), ($_.Length / 1KB) }
}
finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
