# Builds the privacy core and copies the Veilryn Privacy Panel into the
# Firefox tree as browser\components\veilryn. Run before `mach build`
# (C:\mozilla-source\mach.cmd does this automatically).
#
# The core is Rust (privacy\core) compiled to wasm32, then converted to a
# plain JavaScript module (modules\VeilrynPrivacyCore.sys.mjs) with Binaryen's
# wasm2js: Firefox doesn't allow WebAssembly in its parent process, where the
# panel runs. Binaryen: https://github.com/WebAssembly/binaryen/releases
# (version_133 used; -Wasm2Js points at wasm2js.exe).
#
# Usage:  powershell -ExecutionPolicy Bypass -File privacy\build.ps1 [-Test] [-Tree <firefox source>] [-Wasm2Js <path>]

param(
    [switch]$Test,
    [string]$Tree = (Get-Content "$PSScriptRoot\..\build\firefox-tree.txt" -TotalCount 1).Trim(),
    [string]$Wasm2Js = 'C:\Projects\tools\binaryen-version_133\bin\wasm2js.exe'
)
$ErrorActionPreference = 'Stop'

$core = Join-Path $PSScriptRoot 'core'

# The hub calls the core by operation name (core("cleanUrl", ...)), which no
# compiler checks: a misspelt name would only fail at runtime with "unknown op".
# Every name the JS uses must be one dispatch() handles; unused ones are flagged.
$rustOps = [regex]::Matches((Get-Content -Raw (Join-Path $core 'src\lib.rs')), '(?m)^\s+"(\w+)" =>') | ForEach-Object { $_.Groups[1].Value }
# Callers: the hub and panel (privacy\modules) and Settings > Veilryn (branding).
$jsOps = @(Get-ChildItem (Join-Path $PSScriptRoot 'modules') -Filter *.mjs) + @(Get-Item (Join-Path $PSScriptRoot '..\branding\firefox\content\veilryn-settings.mjs')) |
    Where-Object Name -ne 'VeilrynPrivacyCore.sys.mjs' |
    ForEach-Object { [regex]::Matches((Get-Content -Raw $_.FullName), 'core\("(\w+)"') } | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique -CaseSensitive
$unknown = $jsOps | Where-Object { $_ -cnotin $rustOps }
if ($unknown) { throw "privacy core: the hub calls operations dispatch() doesn't handle: $($unknown -join ', ') (privacy/core/src/lib.rs)" }
$unused = $rustOps | Where-Object { $_ -cnotin $jsOps }
if ($unused) { Write-Warning "privacy core: dispatch() operations the hub never calls: $($unused -join ', ')" }
Write-Host "Checked $($jsOps.Count) core operation names against dispatch()"
$target = Join-Path $core 'target'
# The GNU Rust toolchain needs its bundled dlltool on PATH to build tests natively.
$dlltool = Get-ChildItem "$env:USERPROFILE\.rustup\toolchains\*\lib\rustlib\*\bin\self-contained\dlltool.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($dlltool) { $env:PATH = "$($dlltool.DirectoryName);$env:PATH" }

Push-Location $core
try {
    if ($Test) {
        cargo test --target-dir $target
        if ($LASTEXITCODE) { throw "cargo test failed" }
    }
    cargo build --release --target wasm32-unknown-unknown --target-dir $target
    if ($LASTEXITCODE) { throw "cargo build failed" }
} finally {
    Pop-Location
}
if (-not (Test-Path $Wasm2Js)) { throw "wasm2js not found at $Wasm2Js (see the header of this script)" }
$coreJs = Join-Path $PSScriptRoot 'modules\VeilrynPrivacyCore.sys.mjs'
$body = & $Wasm2Js "$target\wasm32-unknown-unknown\release\privacy_core.wasm" --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals -O2 2>&1
if ($LASTEXITCODE) { throw "wasm2js failed: $body" }
$header = @'
/* GENERATED FILE - do not edit. Built by privacy/build.ps1 from privacy/core
 * (Rust, MPL-2.0) via wasm32 and Binaryen's wasm2js. */
'@
[IO.File]::WriteAllText($coreJs, $header + "`n" + ($body -join "`n") + "`n", (New-Object Text.UTF8Encoding $false))
Write-Host "Built modules\VeilrynPrivacyCore.sys.mjs ($([math]::Round((Get-Item $coreJs).Length / 1KB)) KB)"

$dest = Join-Path $Tree 'browser\components\veilryn'
# /MIR keeps the copy identical to this folder; exit codes below 8 mean success.
robocopy $PSScriptRoot $dest moz.build jar.mn /NJH /NJS /NP | Out-Null
foreach ($dir in 'modules', 'panel') {
    robocopy (Join-Path $PSScriptRoot $dir) (Join-Path $dest $dir) /MIR /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }
}
# The Customization Studio page (about:studio), packaged by this component's jar.mn.
robocopy (Join-Path $PSScriptRoot '..\studio') (Join-Path $dest 'studio') /MIR /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }
$global:LASTEXITCODE = 0
Write-Host "Copied the privacy panel to $dest"
