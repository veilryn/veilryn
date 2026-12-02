# Builds every Veilryn icon from the master artwork, source\veilryn-logo.png
# (a transparent PNG of the V).
#
# Usage (from anywhere):  powershell -ExecutionPolicy Bypass -File branding\build-icons.ps1
#
# Output in branding\icons\:
#   veilryn-<size>.png  for 16-1024 (see $sizes)
#   veilryn.ico         Windows icon (16-256)
#   veilryn.icns        macOS icon (16-1024, incl. Retina variants)
# and copies into branding\firefox\ under Firefox's file names (step 5).
#
# Uses only what ships with Windows: WPF crops the artwork to the V, centres
# it in a square and scales it; the ICO and ICNS containers are written
# directly (both just wrap PNG images).

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, WindowsBase

$source  = Join-Path $PSScriptRoot 'source\veilryn-logo.png'
$outDir  = Join-Path $PSScriptRoot 'icons'
$sizes   = 16, 22, 24, 32, 48, 64, 128, 142, 192, 256, 300, 384, 512, 1024
$margin  = 0.04   # empty border around the V, as a share of the icon's size
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function Save-Png($bitmap, [string]$path) {
    $enc = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $enc.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
    $fs = [IO.File]::Create($path)
    try { $enc.Save($fs) } finally { $fs.Close() }
}

# Draws $image into a $size x $size transparent square at $rect.
function Render-Square($image, [int]$size, $rect) {
    $visual = New-Object Windows.Media.DrawingVisual
    [Windows.Media.RenderOptions]::SetBitmapScalingMode($visual, 'HighQuality')
    $ctx = $visual.RenderOpen()
    $ctx.DrawImage($image, $rect)
    $ctx.Close()
    $rtb = New-Object Windows.Media.Imaging.RenderTargetBitmap $size, $size, 96, 96, ([Windows.Media.PixelFormats]::Pbgra32)
    $rtb.Render($visual)
    $rtb
}

# --- 1. Crop the artwork to the V and centre it in a 1024 px square ----------
Add-Type -TypeDefinition @'
public static class Alpha {
  // Bounding box of pixels more than 1/16 opaque in a BGRA32 buffer: x, y, w, h.
  public static int[] Bounds(byte[] px, int w, int h) {
    int x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (int y = 0; y < h; y++)
      for (int x = 0; x < w; x++)
        if (px[(y * w + x) * 4 + 3] > 16) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
    return x1 < 0 ? null : new int[] { x0, y0, x1 - x0 + 1, y1 - y0 + 1 };
  }
}
'@
$fs = [IO.File]::OpenRead($source)
try { $art = [Windows.Media.Imaging.BitmapDecoder]::Create($fs, 'PreservePixelFormat', 'OnLoad').Frames[0] }
finally { $fs.Close() }
$art = New-Object Windows.Media.Imaging.FormatConvertedBitmap $art, ([Windows.Media.PixelFormats]::Bgra32), $null, 0
$pw = $art.PixelWidth; $ph = $art.PixelHeight
$px = New-Object byte[] ($pw * $ph * 4)
$art.CopyPixels($px, $pw * 4, 0)
$b = [Alpha]::Bounds($px, $pw, $ph)
if (-not $b) { throw "$source has no visible pixels." }
$crop = New-Object Windows.Media.Imaging.CroppedBitmap $art, (New-Object Windows.Int32Rect $b[0], $b[1], $b[2], $b[3])

$box = 1024 * (1 - 2 * $margin)
$scale = [Math]::Min($box / $b[2], $box / $b[3])
$dw = $b[2] * $scale; $dh = $b[3] * $scale
$master = Join-Path $outDir 'veilryn-1024.png'
Save-Png (Render-Square $crop 1024 (New-Object Windows.Rect ((1024 - $dw) / 2), ((1024 - $dh) / 2), $dw, $dh)) $master

# --- 2. Scale down to every size --------------------------------------------
$fs = [IO.File]::OpenRead($master)
try { $src = [Windows.Media.Imaging.BitmapDecoder]::Create($fs, 'PreservePixelFormat', 'OnLoad').Frames[0] }
finally { $fs.Close() }
$png = @{ 1024 = [IO.File]::ReadAllBytes($master) }
foreach ($s in $sizes | Where-Object { $_ -ne 1024 }) {
    $path = Join-Path $outDir "veilryn-$s.png"
    Save-Png (Render-Square $src $s (New-Object Windows.Rect 0, 0, $s, $s)) $path
    $png[$s] = [IO.File]::ReadAllBytes($path)
}

# --- 3. Windows .ico (PNG-compressed entries, Vista+) -----------------------
$icoSizes = 16, 24, 32, 48, 64, 128, 256
$ms = New-Object IO.MemoryStream
$w  = New-Object IO.BinaryWriter $ms
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]$icoSizes.Count)
$offset = 6 + 16 * $icoSizes.Count
foreach ($s in $icoSizes) {
    $dim = if ($s -ge 256) { 0 } else { $s }      # 0 means 256 in the ICO format
    $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([UInt16]1); $w.Write([UInt16]32)
    $w.Write([UInt32]$png[$s].Length); $w.Write([UInt32]$offset)
    $offset += $png[$s].Length
}
foreach ($s in $icoSizes) { $w.Write($png[$s]) }
[IO.File]::WriteAllBytes((Join-Path $outDir 'veilryn.ico'), $ms.ToArray())

# --- 4. macOS .icns (big-endian chunks of PNG data) --------------------------
function BigEndian([UInt32]$n) { $b = [BitConverter]::GetBytes($n); [Array]::Reverse($b); $b }
$icnsTypes = [ordered]@{
    'icp4' = 16;  'icp5' = 32;  'icp6' = 64;  'ic07' = 128; 'ic08' = 256; 'ic09' = 512; 'ic10' = 1024
    'ic11' = 32;  'ic12' = 64;  'ic13' = 256; 'ic14' = 512    # Retina (@2x) variants
}
$body = New-Object IO.MemoryStream
foreach ($t in $icnsTypes.Keys) {
    $data = $png[$icnsTypes[$t]]
    $body.Write([Text.Encoding]::ASCII.GetBytes($t), 0, 4)
    $body.Write((BigEndian ($data.Length + 8)), 0, 4)
    $body.Write($data, 0, $data.Length)
}
$icns = New-Object IO.MemoryStream
$icns.Write([Text.Encoding]::ASCII.GetBytes('icns'), 0, 4)
$icns.Write((BigEndian ($body.Length + 8)), 0, 4)
$body.WriteTo($icns)
[IO.File]::WriteAllBytes((Join-Path $outDir 'veilryn.icns'), $icns.ToArray())

Write-Host "Built $($sizes.Count) PNGs, veilryn.ico and veilryn.icns in $outDir"

# --- 5. Copy into the Firefox branding folder (branding\firefox) -------------
# Firefox's file names on the left, our icon on the right.
$ff = Join-Path $PSScriptRoot 'firefox'
$map = [ordered]@{
    'default16.png' = 'veilryn-16.png';  'default22.png' = 'veilryn-22.png'
    'default24.png' = 'veilryn-24.png';  'default32.png' = 'veilryn-32.png'
    'default48.png' = 'veilryn-48.png';  'default64.png' = 'veilryn-64.png'
    'default128.png' = 'veilryn-128.png'; 'default256.png' = 'veilryn-256.png'
    'VisualElements_70.png' = 'veilryn-142.png';  'VisualElements_150.png' = 'veilryn-300.png'
    'PrivateBrowsing_70.png' = 'veilryn-142.png'; 'PrivateBrowsing_150.png' = 'veilryn-300.png'
    'content\about-logo.png' = 'veilryn-192.png';  'content\about-logo@2x.png' = 'veilryn-384.png'
    'content\about-logo-private.png' = 'veilryn-192.png'; 'content\about-logo-private@2x.png' = 'veilryn-384.png'
    'firefox.ico' = 'veilryn.ico'; 'firefox64.ico' = 'veilryn.ico'
    # Not firefox.icns: the macOS app icon comes from source\AppIcon.icon (Icon Composer), compiled on a Mac
    # into Assets.car, with firefox.icns as its full-size fallback (see the commit that added AppIcon.icon).
    'pbmode.ico' = 'veilryn.ico'   # private windows and private_browsing.exe
    'disk.icns' = 'veilryn.icns'   # the macOS dmg's volume icon
}
foreach ($k in $map.Keys) { Copy-Item (Join-Path $outDir $map[$k]) (Join-Path $ff $k) -Force }
# Firefox's own pages load about-logo.svg; it wraps the 512 px PNG.
$b64 = [Convert]::ToBase64String($png[512])
[IO.File]::WriteAllText((Join-Path $ff 'content\about-logo.svg'),
    "<svg xmlns=`"http://www.w3.org/2000/svg`" xmlns:xlink=`"http://www.w3.org/1999/xlink`" viewBox=`"0 0 512 512`"><image width=`"512`" height=`"512`" href=`"data:image/png;base64,$b64`" xlink:href=`"data:image/png;base64,$b64`"/></svg>")
Write-Host "Updated $($map.Count + 1) files in $ff"
