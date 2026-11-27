# Veilryn branding

| File | What it is |
|---|---|
| `source/veilryn-logo.png` | **Master logo**: the V on a transparent background (1254 × 1254). Replace this file to change the logo. |
| `build-icons.ps1` | Regenerates everything in `icons/` from it and copies the results into `firefox/`. |
| `icons/veilryn-<size>.png` | 16 – 1024 px PNGs: the V cropped, centred and scaled, transparent around it. |
| `icons/veilryn.ico` | Windows icon (16, 24, 32, 48, 64, 128, 256), also embedded into `firefox.exe` by `build/brand-exe.ps1`. |
| `icons/veilryn.icns` | macOS icon (16 – 1024, including Retina sizes). |

After changing the logo, rebuild the icons:

```powershell
powershell -ExecutionPolicy Bypass -File brandinguild-icons.ps1
```

It needs only Windows itself (WPF does the cropping and scaling).

The small monochrome Vs (the Settings icon, `firefox/content/veilryn-settings-icon.svg`, and the
privacy panel button) are separate line drawings that follow the theme colour.
