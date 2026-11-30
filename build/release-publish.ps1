# Signs and publishes a Veilryn release on GitHub. Run on YOUR machine, after build\release.ps1.
# Needs: node, the GitHub CLI (gh, logged in), and your encrypted update-key file on an offline drive
# (never inside this repository). Docs: docs/update-signing.md.
#
#   powershell -File build\release-publish.ps1 -KeyFile E:\keys\veilryn-active.vkey
#       -> makes release\<v>\latest-win-x64.json, asks for your key passphrase (typed into the terminal, never stored),
#          signs, verifies, then (after you confirm) uploads everything to a DRAFT release v<v>. Nobody sees a draft.
#   powershell -File build\release-publish.ps1 -Version 160.0.1-2 -Publish
#       -> after you looked at the draft: makes it public, then downloads the metadata from the stable address and
#          verifies it. Existing Veilryn installs with the update check on will then be offered the update.
#   -PreRelease  uploads a pre-release instead (installed browsers do NOT see it: "latest" ignores pre-releases).
#
# Nothing here is run automatically and no CI is involved: the signing key and passphrase never leave your machine.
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
$base = "https://github.com/$slug/releases/latest/download"
$meta = "$repo\release-metadata"   # delegations.json(.sig): public, root-signed, tracked in git (docs/update-architecture.md)
$os = 'win'; $arch = 'x64'; $channel = 'release'; $format = 'nsis-setup'
$manifestName = "latest-$os-$arch.json"

function Confirm-Step($what) {
    $a = Read-Host "$what  Type YES to continue"
    if ($a -ne 'YES') { throw 'Stopped by you.' }
}
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'Install the GitHub CLI first: winget install GitHub.cli, then gh auth login.' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'node is needed.' }

if (-not $Version) {
    $src = 'C:\mozilla-source\firefox-160.0.1'
    $ff = (Get-Content "$src\browser\config\version_display.txt" -Raw).Trim()
    $m = Select-String -Path "$repo\branding\firefox\pref\firefox-branding.js" -Pattern 'pref\("veilryn\.release",\s*(\d+)\)'
    $Version = "$ff-$($m.Matches[0].Groups[1].Value)"
}
$tag = "v$Version"
$out = "$repo\release\$Version"
$setup = "$out\Veilryn-$Version-setup.exe"

if ($Publish) {
    Confirm-Step "Make draft $tag public for everyone?"
    gh release edit $tag --repo $slug --draft=false
    if ($LASTEXITCODE) { throw 'gh release edit failed' }
    # A pre-release is not "latest", so check this release's own files; a full release is also checked at the
    # stable address installed browsers use.
    $pre = (gh release view $tag --repo $slug --json isPrerelease -q .isPrerelease) -eq 'true'
    $sources = @("https://github.com/$slug/releases/download/$tag") + $(if ($pre) { @() } else { @($base) })
    foreach ($from in $sources) {
        $tmp = Join-Path ([IO.Path]::GetTempPath()) "veilryn-check-$Version-$(Get-Random)"
        New-Item -ItemType Directory -Force $tmp | Out-Null
        foreach ($f in 'delegations.json', 'delegations.json.sig', $manifestName, "$manifestName.sig") {
            Invoke-WebRequest "$from/$f" -OutFile "$tmp\$f" -UseBasicParsing
        }
        node $tool verify --file "$tmp\$manifestName" --sig "$tmp\$manifestName.sig" --delegations "$tmp\delegations.json" --delegations-sig "$tmp\delegations.json.sig"
        if ($LASTEXITCODE) { throw "The metadata at $from does not verify against the root keys built into the browser!" }
        "Verified from $from"
    }
    if ($pre) { "Published as a pre-release: installed browsers do not see it (the stable address ignores pre-releases)." }
    return
}

if (-not $KeyFile) { throw "-KeyFile is required: your encrypted $os platform key (role '$os'), outside this repository." }
if (-not (Test-Path "$meta\delegations.json.sig")) { throw "Missing $meta\delegations.json(.sig): sign the delegations with a root key first (docs/update-signing.md section 4)." }
if (-not (Test-Path $setup)) { throw "Missing $setup. Run build\release.ps1 first." }
$keys = node $tool check-keys
if ($LASTEXITCODE -or ($keys -join ' ') -match 'no keys are built in') { throw 'No production public keys are built into this source yet (docs/update-signing.md section 6 step 6).' }
if (Get-ChildItem $out -Recurse -Include *.vkey, *.key, *.pem -ErrorAction SilentlyContinue) { throw "A key file is inside $out. Remove it." }

# Refuse to publish an installer that was not built from the key list that is in the source now.
Confirm-Step "Release $tag. Built-in keys:`n$($keys -join "`n")`nThe installer in $out must have been built AFTER those keys were embedded."

$url = "https://github.com/$slug/releases/download/$tag/Veilryn-$Version-setup.exe"
node $tool manifest --installer $setup --os $os --arch $arch --channel $channel --format $format --version $Version --url $url --days $Days --page "https://github.com/$slug/releases/tag/$tag" --out "$out\$manifestName"
if ($LASTEXITCODE) { throw 'manifest failed' }
node $tool sign --file "$out\$manifestName" --key $KeyFile --delegations "$meta\delegations.json"
if ($LASTEXITCODE) { throw 'signing failed' }
node $tool verify --file "$out\$manifestName" --sig "$out\$manifestName.sig" --delegations "$meta\delegations.json" --delegations-sig "$meta\delegations.json.sig"
if ($LASTEXITCODE) { throw 'verification failed' }

$assets = @($setup, "$out\Veilryn-$Version-portable.zip", "$out\SHA256SUMS.txt", "$out\$manifestName", "$out\$manifestName.sig", "$meta\delegations.json", "$meta\delegations.json.sig") | Where-Object { Test-Path $_ }
Confirm-Step "Upload these to a DRAFT release $tag on $slug`n  $($assets -join "`n  ")"
$flags = @('--draft', '--title', "Veilryn $Version", '--notes', "Veilryn $Version")
if ($PreRelease) { $flags += '--prerelease' }
gh release create $tag @assets --repo $slug @flags
if ($LASTEXITCODE) { throw 'gh release create failed' }
"Draft created. Look at it on GitHub, then: powershell -File build\release-publish.ps1 -Version $Version -Publish"
