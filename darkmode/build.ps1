# Builds the Rust engine to WebAssembly (extension\engine.wasm) and copies the
# add-on into the Firefox tree as browser\extensions\veilryn-dark-mode.
# Run before `mach build` (C:\mozilla-source\mach.cmd does this automatically).
#
# A copy, not a junction: dev builds link packaged files back to their source,
# and the web-content sandbox can't read links that lead outside the Firefox
# tree, so content scripts would fail to load.
#
# -AfterBuild (run after `mach build`): replaces the build output's links to
# the add-on files with real copies. Windows dev builds link packaged files to
# their source, and Firefox refuses to serve an extension file whose real
# location is outside the extension folder (ExtensionProtocolHandler.cpp,
# "On Windows, non-package builds don't use symlinks"), so content scripts
# would fail with "Unable to load script". Packaged builds aren't affected.
#
# Usage:  powershell -ExecutionPolicy Bypass -File darkmode\build.ps1 [-Test] [-AfterBuild] [-Tree <firefox source>]

param([switch]$Test, [switch]$AfterBuild, [string]$Tree = (Get-Content "$PSScriptRoot\..\build\firefox-tree.txt" -TotalCount 1).Trim(), [string]$ObjDir = 'obj-artifact')
$ErrorActionPreference = 'Stop'

if ($AfterBuild) {
    $out = Join-Path $Tree "$ObjDir\dist\bin\browser\chrome\browser\builtin-addons\veilryn-dark-mode"
    $src = Join-Path $PSScriptRoot 'extension'
    Get-ChildItem $src -File -Recurse | ForEach-Object {
        $dest = Join-Path $out $_.FullName.Substring($src.Length + 1)
        [void](New-Item -ItemType Directory -Force (Split-Path $dest))
        if (Test-Path -LiteralPath $dest) { [IO.File]::Delete($dest) }   # removes a link, not its target
        Copy-Item -LiteralPath $_.FullName -Destination $dest
    }
    Write-Host "Copied the dark mode files into the build output"
    return
}
$target = Join-Path $PSScriptRoot 'target'

# The GNU Rust toolchain needs its bundled dlltool on PATH to build tests natively.
$dlltool = Get-ChildItem "$env:USERPROFILE\.rustup\toolchains\*\lib\rustlib\*\bin\self-contained\dlltool.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($dlltool) { $env:PATH = "$($dlltool.DirectoryName);$env:PATH" }

Push-Location $PSScriptRoot
try {
    if ($Test) {
        cargo test --target-dir $target
        if ($LASTEXITCODE) { throw "cargo test failed" }
    }
    cargo build --release --target wasm32-unknown-unknown --target-dir $target
    if ($LASTEXITCODE) { throw "cargo build failed" }
    Copy-Item "$target\wasm32-unknown-unknown\release\veilryn_dark_mode.wasm" (Join-Path $PSScriptRoot 'extension\engine.wasm') -Force
    Write-Host "Built extension\engine.wasm ($([math]::Round((Get-Item extension\engine.wasm).Length / 1KB)) KB)"

    $dest = Join-Path $Tree 'browser\extensions\veilryn-dark-mode'
    if ((Get-Item $dest -ErrorAction SilentlyContinue).LinkType) { [IO.Directory]::Delete($dest) }   # old junction
    # /MIR keeps the copy identical (removes files deleted here); exit codes < 8 are success.
    robocopy $PSScriptRoot $dest moz.build jar.mn /NJH /NJS /NP | Out-Null
    robocopy (Join-Path $PSScriptRoot 'extension') (Join-Path $dest 'extension') /MIR /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }
    $global:LASTEXITCODE = 0
    Write-Host "Copied the add-on to $dest"
} finally {
    Pop-Location
}
