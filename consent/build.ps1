# Copies the Veilryn Cookie and Consent Management add-on into the Firefox
# tree as browser\extensions\veilryn-consent (run before `mach build`;
# C:\mozilla-source\mach.cmd does this automatically).
#
# -AfterBuild (after `mach build`): replaces the build output's links to the
# add-on files with real copies. Firefox refuses extension files that are
# links outside the extension folder on Windows dev builds (see
# darkmode\build.ps1 for details).
#
# The consent engine and rules are Consent-O-Matic's (MIT, LICENSE-consent-o-matic).
# Rules are bundled: update them with consent\update-rules.py, then run
# privacy\build.ps1 -Test, which validates every rule.
#
# Usage:  powershell -ExecutionPolicy Bypass -File consent\build.ps1 [-AfterBuild] [-Tree <firefox source>]

param([switch]$AfterBuild, [string]$Tree = (Get-Content "$PSScriptRoot\..\build\firefox-tree.txt" -TotalCount 1).Trim(), [string]$ObjDir = 'obj-artifact')
$ErrorActionPreference = 'Stop'
$src = Join-Path $PSScriptRoot 'extension'

if ($AfterBuild) {
    $out = Join-Path $Tree "$ObjDir\dist\bin\browser\chrome\browser\builtin-addons\veilryn-consent"
    Get-ChildItem $src -File -Recurse | ForEach-Object {
        $dest = Join-Path $out $_.FullName.Substring($src.Length + 1)
        [void](New-Item -ItemType Directory -Force (Split-Path $dest))
        if (Test-Path -LiteralPath $dest) { [IO.File]::Delete($dest) }   # removes a link, not its target
        Copy-Item -LiteralPath $_.FullName -Destination $dest
    }
    Write-Host "Copied the consent add-on files into the build output"
    return
}

$dest = Join-Path $Tree 'browser\extensions\veilryn-consent'
# /MIR keeps the copy identical (removes files deleted here); exit codes < 8 are success.
robocopy $PSScriptRoot $dest moz.build jar.mn /NJH /NJS /NP | Out-Null
robocopy $src (Join-Path $dest 'extension') /MIR /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }
$global:LASTEXITCODE = 0
Write-Host "Copied the consent add-on to $dest"
