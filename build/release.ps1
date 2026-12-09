# Makes a Veilryn release from the full build (C:\mozilla-source\mach-full.cmd):
#   release\<version>\Veilryn-<version>-setup.exe      Windows installer
#   release\<version>\Veilryn-<version>-portable.zip   runs from any folder
#   release\<version>\SHA256SUMS.txt
# then prints the command that publishes them on GitHub Releases
# (github.com/veilryn/veilryn; not run here: publishing is a separate step).
#
# Version: <Firefox version>-<veilryn.release> (branding/firefox/pref/firefox-branding.js).
# Bump veilryn.release before each release of the same Firefox; set it back to 1
# after moving to a new Firefox version.
#
# Use: powershell -File build\release.ps1 [-SkipBuild]
param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$src = (Get-Content "$repo\build\firefox-tree.txt" -TotalCount 1).Trim()
$dist = "$src\obj-full\dist"
$mach = 'C:\mozilla-source\mach-full.cmd'

# The installer must carry the update root keys, or the browser inside it cannot verify the next update.
$keys = node "$repo\build\release-sign.mjs" check-keys
if ($LASTEXITCODE -or (@($keys) | Where-Object { $_ -match '^root-' }).Count -ne 2) { throw 'The two update root keys are not built into the source (docs/update-signing.md section 1).' }
"Update root keys in this build:"; $keys

$ff = (Get-Content "$src\browser\config\version_display.txt" -Raw).Trim()
$m = Select-String -Path "$repo\branding\firefox\pref\firefox-branding.js" -Pattern 'pref\("veilryn\.release",\s*(\d+)\)'
if (-not $m) { throw 'veilryn.release not found in firefox-branding.js' }
$version = "$ff-$($m.Matches[0].Groups[1].Value)"
"Veilryn $version"

if (-not $SkipBuild) {
    # The installer's outer program is Mozilla's 7-Zip stub, with Firefox's icon and name: use a Veilryn-branded copy.
    $stub = "$src\obj-full\veilryn-7zSD.Win32.sfx"
    Copy-Item "$src\other-licenses\7zstub\firefox\7zSD.Win32.sfx" $stub -Force
    & "$repo\build\brand-exe.ps1" -Exe $stub
    # The installer step is what Mozilla's `installer` make rule runs
    # (toolkit/mozapps/installer/windows/nsis/makensis.mk); setup.exe comes from the build.
    $installer = "repackage installer -o obj-full/dist/install/sea/firefox-$ff.en-US.win64.installer.exe" +
        " --package-name firefox --package obj-full/dist/firefox-$ff.en-US.win64.zip" +
        ' --tag browser/installer/windows/app.tag --setupexe obj-full/browser/installer/windows/instgen/setup.exe' +
        " --sfx-stub obj-full/veilryn-7zSD.Win32.sfx"
    foreach ($step in @('build', 'package', $installer)) {
        "mach $($step.Split(' ')[0..1] -join ' ')..."
        cmd /c "$mach $step" | Out-Null
        if ($LASTEXITCODE) { throw "mach $step failed (exit $LASTEXITCODE)" }
    }
}

$zip = Get-Item "$dist\firefox-$ff.en-US.win64.zip"
$setup = Get-Item "$dist\install\sea\firefox-$ff.en-US.win64.installer.exe"
$out = "$repo\release\$version"
# Keep the folder: the Linux and macOS packages are copied into it too.
New-Item -ItemType Directory $out -Force | Out-Null

Copy-Item $setup.FullName "$out\Veilryn-$version-setup.exe"

# Portable: the packaged app in Veilryn\, plus a launcher that keeps the
# profile next to it (Profile\) instead of in the user's AppData.
$tmp = Join-Path ([IO.Path]::GetTempPath()) "veilryn-portable-$version"
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
Expand-Archive $zip.FullName $tmp
Rename-Item "$tmp\firefox" 'Veilryn'
# Tells the browser it is portable (VeilrynUpdatePlatform isPortable): Tor mode's profile stays in this folder,
# and updates offer the download page instead of running the installer.
[IO.File]::WriteAllText("$tmp\Veilryn\veilryn-portable", "")
[IO.File]::WriteAllLines("$tmp\Veilryn Portable.cmd", @(
    '@echo off',
    'rem Runs Veilryn with its profile in the Profile folder next to this file.',
    'if not exist "%~dp0Profile" mkdir "%~dp0Profile"',
    'start "" "%~dp0Veilryn\firefox.exe" -profile "%~dp0Profile" -no-remote %*'))
Compress-Archive -Path "$tmp\*" -DestinationPath "$out\Veilryn-$version-portable.zip" -CompressionLevel Optimal
Remove-Item -Recurse -Force $tmp

$sums = Get-ChildItem $out -File | ForEach-Object {
    "$((Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower())  $($_.Name)"
}
[IO.File]::WriteAllLines("$out\SHA256SUMS.txt", $sums)
Get-ChildItem $out | ForEach-Object { '{0,-40} {1,8:N1} MB' -f $_.Name, ($_.Length / 1MB) }

''
"Next: sign and publish with the update metadata (never upload these files unsigned):"
"  powershell -ExecutionPolicy Bypass -File build\release-publish.ps1 -KeyFile <your win key> -PreRelease"
