# Veilryn Tor mode (docs/tor-mode-plan.md). Run before `mach build`;
# C:\mozilla-source\mach.cmd does this automatically.
#
# Before the build: copies Tor Browser's tor launcher files (tor\tree\, see
# tor\README.md) into the Firefox tree at the same paths, Veilryn's Tor-mode
# component (tor\veilryn\) as browser\components\veilryn-tor, and the
# verified bundle's pt_config.json (built-in bridges) as
# toolkit\content\pt_config.json.
#
# -AfterBuild: copies the verified Tor Expert Bundle into the build output as
# <dist\bin>\tor\ and writes tor\data\torrc-defaults with the pluggable
# transport lines (tor runs with tor\ as its working directory). It refuses
# a bundle whose VERIFIED.txt hash differs from build\tor-bundle.json; run
# build\tor-bundle.ps1 first.
#
# Usage:  powershell -ExecutionPolicy Bypass -File tor\build.ps1 [-AfterBuild] [-ObjDir obj-full] [-Tree <firefox source>]

param([switch]$AfterBuild, [string]$Tree = (Get-Content "$PSScriptRoot\..\build\firefox-tree.txt" -TotalCount 1).Trim(), [string]$ObjDir = 'obj-full',
      [string]$BundleRoot = 'C:\mozilla-source\tor-bundle')
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot

# The verified bundle, matching the pinned hash.
$m = Get-Content (Join-Path $repo 'build\tor-bundle.json') -Raw | ConvertFrom-Json
$bundle = Join-Path $BundleRoot $m.version
$stamp = Join-Path $bundle 'VERIFIED.txt'
if (-not (Test-Path $stamp) -or -not (Select-String -Path $stamp -SimpleMatch "sha256 $($m.sha256)" -Quiet) -or -not $m.sha256) {
    throw "No verified Tor Expert Bundle $($m.version) in $bundle. Run build\tor-bundle.ps1 first."
}

if ($AfterBuild) {
    $out = Join-Path $Tree "$ObjDir\dist\bin\tor"
    if (Test-Path $out) { Remove-Item -Recurse -Force $out }
    New-Item -ItemType Directory -Force $out | Out-Null
    Copy-Item (Join-Path $bundle 'tor\*') $out -Recurse
    Copy-Item (Join-Path $bundle 'data') $out -Recurse
    Copy-Item (Join-Path $bundle 'docs') $out -Recurse
    Copy-Item $stamp $out

    # torrc-defaults: one ClientTransportPlugin line per transport, from the
    # bundle's own pt_config.json, with paths relative to tor's working dir.
    $pt = Get-Content (Join-Path $bundle 'tor\pluggable_transports\pt_config.json') -Raw | ConvertFrom-Json
    $lines = @('# Written by Veilryn tor\build.ps1 from the Tor Expert Bundle''s pt_config.json.')
    foreach ($p in $pt.pluggableTransports.PSObject.Properties) {
        $lines += $p.Value.Replace('${pt_path}', 'pluggable_transports\')
    }
    [IO.File]::WriteAllLines((Join-Path $out 'data\torrc-defaults'), [string[]]$lines)
    Write-Host "Copied Tor Expert Bundle $($m.version) (sha256 $($m.sha256.Substring(0, 12))...) to $out"
    return
}

# /MIR keeps each copy identical (removes files deleted here); exit codes < 8 are success.
$treeSrc = Join-Path $PSScriptRoot 'tree'
Get-ChildItem $treeSrc -Directory -Recurse | Where-Object {
    Get-ChildItem $_.FullName -File | Select-Object -First 1
} | ForEach-Object {
    $rel = $_.FullName.Substring($treeSrc.Length + 1)
    # Only the files Veilryn carries; never /MIR into shared Firefox folders.
    robocopy $_.FullName (Join-Path $Tree $rel) *.* /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed for $rel ($LASTEXITCODE)" }
}
robocopy (Join-Path $PSScriptRoot 'veilryn') (Join-Path $Tree 'browser\components\veilryn-tor') /MIR /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed for veilryn-tor ($LASTEXITCODE)" }
Copy-Item (Join-Path $bundle 'tor\pluggable_transports\pt_config.json') (Join-Path $Tree 'toolkit\content\pt_config.json') -Force
$global:LASTEXITCODE = 0
Write-Host "Copied the Tor-mode files into $Tree"
