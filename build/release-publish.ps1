# Signs and publishes a Veilryn release. Run on YOUR machine, after build\release.ps1.
# Needs: node, git, the GitHub CLI (gh, logged in), and your encrypted Windows key file (never inside this repository).
# Docs: docs/update-signing.md.
#
# Where things go:
#   GitHub release v<v>   the installer and the portable zip, plus the Linux tarball and AppImage when they are in
#                         release\<v>\ (GitHub adds the source code archives itself).
#   GitHub Pages          the signed update files that installed browsers read:
#                         https://veilryn.github.io/veilryn/update/  (delegations.json, latest-win-x64.json, and .sig)
#                         They live on the gh-pages branch, which this script updates.
#
#   powershell -File build\release-publish.ps1 -KeyFile C:\VeilrynKeys\veilryn-win.vkey [-PreRelease]
#       -> makes and signs release\<v>\latest-win-x64.json (asks for your passphrase), verifies it, then (after you
#          type YES) uploads the installer and zip to a DRAFT release v<v>. Nobody sees a draft.
#   powershell -File build\release-publish.ps1 -Version <v> -Publish
#       -> after you looked at the draft: makes it public; for a full release (not a pre-release) it then, after
#          another YES, puts the signed update files on GitHub Pages and checks them there. Installed browsers with
#          the update check on are offered the update only from that moment.
#   -PreRelease  a trial: the release is public but the update files are NOT put on Pages, so nobody is offered it.
#
# Nothing here runs automatically and no CI is involved: the signing key and passphrase never leave your machine.
param(
    [string]$KeyFile,
    [string]$Version,
    [switch]$Publish,
    [switch]$PreRelease,
    [int]$Days = 30
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$tool = "$repo\build\release-sign.mjs"
$slug = 'veilryn/veilryn'
$pages = 'https://veilryn.github.io/veilryn/update'   # must match BASE_URL in privacy/modules/VeilrynUpdates.sys.mjs
$meta = "$repo\release-metadata"   # delegations.json(.sig): public, root-signed, tracked in git (docs/update-architecture.md)
$os = 'win'; $arch = 'x64'; $channel = 'release'; $format = 'nsis-setup'
$manifestName = "latest-$os-$arch.json"
$updateFiles = @('delegations.json', 'delegations.json.sig', $manifestName, "$manifestName.sig")

function Confirm-Step($what) {
    $a = Read-Host "$what  Type YES to continue"
    if ($a -ne 'YES') { throw 'Stopped by you.' }
}
foreach ($c in 'gh', 'node', 'git') { if (-not (Get-Command $c -ErrorAction SilentlyContinue)) { throw "$c is needed (GitHub CLI: winget install GitHub.cli, then gh auth login)." } }

if (-not $Version) {
    $src = (Get-Content "$repo\build\firefox-tree.txt" -TotalCount 1).Trim()
    $ff = (Get-Content "$src\browser\config\version_display.txt" -Raw).Trim()
    $m = Select-String -Path "$repo\branding\firefox\pref\firefox-branding.js" -Pattern 'pref\("veilryn\.release",\s*(\d+)\)'
    $Version = "$ff-$($m.Matches[0].Groups[1].Value)"
}
$tag = "v$Version"
$out = "$repo\release\$Version"
$setup = "$out\Veilryn-$Version-setup.exe"
# Local copies of the four update files for this release (the manifest is made by the draft step).
$local = @{ 'delegations.json' = "$meta\delegations.json"; 'delegations.json.sig' = "$meta\delegations.json.sig";
            $manifestName = "$out\$manifestName"; "$manifestName.sig" = "$out\$manifestName.sig" }

function Test-Local {
    foreach ($f in $updateFiles) { if (-not (Test-Path $local[$f])) { throw "Missing $($local[$f]). Run the draft step first." } }
    node $tool verify --file $local[$manifestName] --sig $local["$manifestName.sig"] --delegations $local['delegations.json'] --delegations-sig $local['delegations.json.sig']
    if ($LASTEXITCODE) { throw 'The local update files do not verify against the root keys built into the browser.' }
}

# Copies the update files to update/ on the gh-pages branch and pushes it. Files are copied byte for byte and the
# branch never converts line endings (the signatures cover the exact bytes).
function Publish-Pages {
    $wt = Join-Path ([IO.Path]::GetTempPath()) "veilryn-pages-$(Get-Random)"
    git -C $repo worktree add --detach $wt | Out-Null
    try {
        Push-Location $wt
        # cmd /c keeps git's "no such branch" message from becoming a PowerShell error on the first release.
        cmd /c "git fetch -q origin gh-pages 2>nul"
        if ($LASTEXITCODE -eq 0) { git checkout -q -B gh-pages FETCH_HEAD }
        else {
            git checkout -q --orphan gh-pages
            cmd /c "git rm -rq --cached . 2>nul"
            Get-ChildItem -Force | Where-Object Name -ne '.git' | Remove-Item -Recurse -Force
        }
        [IO.File]::WriteAllText("$wt\.gitattributes", "* -text`n")
        [IO.File]::WriteAllText("$wt\.nojekyll", "")
        New-Item -ItemType Directory -Force "$wt\update" | Out-Null
        foreach ($f in $updateFiles) { Copy-Item $local[$f] "$wt\update\$f" -Force }
        git add -A
        $env:GIT_AUTHOR_NAME = 'Veilryn'; $env:GIT_AUTHOR_EMAIL = 'veilryn@users.noreply.github.com'
        $env:GIT_COMMITTER_NAME = 'Veilryn'; $env:GIT_COMMITTER_EMAIL = 'veilryn@users.noreply.github.com'
        # A re-run (for example after turning Pages on) finds the files already there: nothing to commit or push.
        if (git status --porcelain) {
            git commit -q -m "Update files for Veilryn $Version"
            if ($LASTEXITCODE) { throw 'git commit on gh-pages failed' }
            git push -q origin gh-pages
            if ($LASTEXITCODE) { throw 'git push of gh-pages failed' }
        } else { "The update files for $Version are already on gh-pages." }
    } finally {
        foreach ($v in 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL') { Remove-Item "Env:\$v" -ErrorAction SilentlyContinue }
        Pop-Location
        git -C $repo worktree remove --force $wt
    }
}

if ($Publish) {
    Test-Local
    Confirm-Step "Make draft $tag public for everyone?"
    gh release edit $tag --repo $slug --draft=false
    if ($LASTEXITCODE) { throw 'gh release edit failed' }
    # The installer must be downloadable before any update file points browsers at it.
    $setupUrl = "https://github.com/$slug/releases/download/$tag/Veilryn-$Version-setup.exe"
    Invoke-WebRequest $setupUrl -Method Head -UseBasicParsing | Out-Null
    "Installer downloadable: $setupUrl"
    $pre = (gh release view $tag --repo $slug --json isPrerelease -q .isPrerelease) -eq 'true'
    if ($pre) { "Published as a pre-release. The update files were NOT put on GitHub Pages, so installed browsers are not offered it."; return }

    Confirm-Step "Put the signed update files for $Version on GitHub Pages ($pages)? Installed browsers will then be offered it."
    Publish-Pages
    # GitHub Pages takes a minute or two to deploy; wait until it serves exactly these bytes, then verify.
    $tmp = Join-Path ([IO.Path]::GetTempPath()) "veilryn-check-$Version-$(Get-Random)"
    New-Item -ItemType Directory -Force $tmp | Out-Null
    $deadline = (Get-Date).AddMinutes(10); $same = $false
    while (-not $same -and (Get-Date) -lt $deadline) {
        Start-Sleep 20
        $same = $true
        foreach ($f in $updateFiles) {
            try { Invoke-WebRequest "$pages/$f" -OutFile "$tmp\$f" -UseBasicParsing -Headers @{ 'Cache-Control' = 'no-cache' } }
            catch { $same = $false; break }
            if ((Get-FileHash "$tmp\$f").Hash -ne (Get-FileHash $local[$f]).Hash) { $same = $false; break }
        }
        if (-not $same) { "Waiting for GitHub Pages to serve the new files..." }
    }
    if (-not $same) { throw "GitHub Pages did not serve the new files within 10 minutes. Check that Pages is on (Settings > Pages > Deploy from branch gh-pages, folder /), then run -Publish again." }
    node $tool verify --file "$tmp\$manifestName" --sig "$tmp\$manifestName.sig" --delegations "$tmp\delegations.json" --delegations-sig "$tmp\delegations.json.sig"
    if ($LASTEXITCODE) { throw "The files on GitHub Pages do not verify against the root keys built into the browser!" }
    "Published. Update files verified at $pages"
    return
}

if (-not $KeyFile) { throw "-KeyFile is required: your encrypted $os platform key (role '$os'), outside this repository." }
if (-not (Test-Path "$meta\delegations.json.sig")) { throw "Missing $meta\delegations.json(.sig): sign the delegations with a root key first (docs/update-signing.md section 4)." }
if (-not (Test-Path $setup)) { throw "Missing $setup. Run build\release.ps1 first." }
$keys = node $tool check-keys
if ($LASTEXITCODE -or ($keys -join ' ') -match 'no root keys are built in') { throw 'No root keys are built into this source yet (docs/update-signing.md section 1).' }
if (Get-ChildItem $out -Recurse -Include *.vkey, *.key, *.pem -ErrorAction SilentlyContinue) { throw "A key file is inside $out. Remove it." }

# Refuse to publish an installer that was not built from the key list that is in the source now.
Confirm-Step "Release $tag. Built-in keys:`n$($keys -join "`n")`nThe installer in $out must have been built AFTER those keys were embedded."

$url = "https://github.com/$slug/releases/download/$tag/Veilryn-$Version-setup.exe"
node $tool manifest --installer $setup --os $os --arch $arch --channel $channel --format $format --version $Version --url $url --days $Days --page "https://github.com/$slug/releases/tag/$tag" --out "$out\$manifestName"
if ($LASTEXITCODE) { throw 'manifest failed' }
node $tool sign --file "$out\$manifestName" --key $KeyFile --delegations "$meta\delegations.json"
if ($LASTEXITCODE) { throw 'signing failed' }
Test-Local

# The Linux files (build/linux/release.sh) and the macOS dmg (build/mac/release.sh), copied into the same folder, go up
# too when they are there. The dmg has no update manifest: updates are off on macOS for now.
$assets = @($setup, "$out\Veilryn-$Version-portable.zip",
    "$out\Veilryn-$Version-linux-x86_64.tar.xz", "$out\Veilryn-$Version-x86_64.AppImage",
    "$out\Veilryn-$Version-macos-arm64.dmg") | Where-Object { Test-Path $_ }
Confirm-Step "Upload these to a DRAFT release $tag on $slug`n  $($assets -join "`n  ")"
# Release notes: docs\release-notes\<version>.md when there is one.
$notesFile = "$repo\docs\release-notes\$Version.md"
$notes = if (Test-Path $notesFile) { @('--notes-file', $notesFile) } else { @('--notes', "Veilryn $Version") }
$flags = @('--draft', '--title', "Veilryn $Version") + $notes
if ($PreRelease) { $flags += '--prerelease' }
gh release create $tag @assets --repo $slug @flags
if ($LASTEXITCODE) { throw 'gh release create failed' }
"Draft created. Look at it on GitHub, then: powershell -ExecutionPolicy Bypass -File build\release-publish.ps1 -Version $Version -Publish"
