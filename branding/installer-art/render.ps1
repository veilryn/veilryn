# Renders the installer images from the HTML in this folder and writes them, as the 24-bit BMPs the NSIS
# installer needs, to branding\firefox\: wizWatermark.bmp (164x314), wizHeader.bmp and wizHeaderRTL.bmp (150x57).
# Uses Veilryn's own build in headless mode (exact pixel size, real fonts). Serves the repository on a local
# port only while rendering, so the fonts load.
#   powershell -ExecutionPolicy Bypass -File branding\installer-art\render.ps1
param([string]$Firefox = "$((Get-Content "$PSScriptRoot\..\..\build\firefox-tree.txt" -TotalCount 1).Trim())\obj-full\dist\bin\firefox.exe", [int]$Port = 8798)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$repo = Resolve-Path "$PSScriptRoot\..\.."
$out = "$repo\branding\firefox"
$tmp = Join-Path ([IO.Path]::GetTempPath()) "veilryn-art-$(Get-Random)"
New-Item -ItemType Directory $tmp | Out-Null
$server = Start-Process python -ArgumentList '-I', '-m', 'http.server', $Port, '--bind', '127.0.0.1', '--directory', "`"$repo`"" -WindowStyle Hidden -PassThru
try {
    Start-Sleep 2
    $jobs = @(
        @{ Page = 'watermark.html'; W = 164; H = 314; Bmp = 'wizWatermark.bmp' },
        @{ Page = 'header.html'; W = 150; H = 57; Bmp = 'wizHeader.bmp' },
        @{ Page = 'header.html?rtl'; W = 150; H = 57; Bmp = 'wizHeaderRTL.bmp' }
    )
    foreach ($j in $jobs) {
        $prof = Join-Path $tmp "p-$(Get-Random)"; New-Item -ItemType Directory $prof | Out-Null
        $png = Join-Path $tmp "$($j.Bmp).png"
        $env:MOZ_NO_REMOTE = '1'
        $p = Start-Process $Firefox -ArgumentList '-headless', '-profile', "`"$prof`"", '-no-remote', '--screenshot', "`"$png`"", "--window-size=$($j.W),$($j.H)", "http://127.0.0.1:$Port/branding/installer-art/$($j.Page)" -WindowStyle Hidden -PassThru
        Remove-Item Env:\MOZ_NO_REMOTE
        if (-not $p.WaitForExit(60000)) { $p.Kill(); throw "render of $($j.Page) timed out" }
        if (-not (Test-Path $png)) { throw "no screenshot for $($j.Page)" }
        $src = [Drawing.Image]::FromFile($png)
        if ($src.Width -ne $j.W -or $src.Height -ne $j.H) { $src.Dispose(); throw "$($j.Page) rendered $($src.Width)x$($src.Height), expected $($j.W)x$($j.H)" }
        $bmp = New-Object Drawing.Bitmap $j.W, $j.H, ([Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $g = [Drawing.Graphics]::FromImage($bmp); $g.DrawImage($src, 0, 0, $j.W, $j.H); $g.Dispose(); $src.Dispose()
        $bmp.Save("$out\$($j.Bmp)", [Drawing.Imaging.ImageFormat]::Bmp); $bmp.Dispose()
        "wrote $out\$($j.Bmp) ($($j.W)x$($j.H), 24-bit)"
    }
} finally {
    Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
