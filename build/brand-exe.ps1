# Brands the prebuilt executables that artifact builds reuse as Veilryn.
#
# Mozilla's firefox.exe and private_browsing.exe carry Firefox's icon and
# names. Windows, docks and Task Manager read these directly from the file
# (title-bar/taskbar icon, hover name, process name), so this rewrites them:
#
#   Icons (branding\icons\veilryn.ico):
#     firefox.exe           IDI_APPICON (1), IDI_PBMODE (5, private windows),
#                           IDI_APPLICATION (32512)    -- browser/app/splash.rc
#     private_browsing.exe  IDI_APPICON (1)            -- browser/app/pbproxy/pbproxy.rc
#   Version info (both): FileDescription, ProductName, InternalName,
#     CompanyName -> Veilryn; the Firefox trademark line is cleared.
#     LegalCopyright is kept: the code is Mozilla's, under the MPL.
#   String 103, IDS_STARTMENU_APPNAME (firefox.exe) -> Veilryn.
#
# Then clears Windows' cached display names for these files, so the new name
# shows up. Docks that keep their own copy (e.g. MacDock) need a restart.
#
# Usage:  powershell -ExecutionPolicy Bypass -File build\brand-exe.ps1 [-BinDir <dist\bin>]
# Re-run after anything that reinstalls the artifacts (a clobber or a new
# Firefox version); ordinary `mach build` runs leave the executables alone.
# Editing the files invalidates Mozilla's code signature, which local builds
# don't need. Quit the browser first: Windows can't edit a running program.

param(
    [string]$BinDir = "$((Get-Content "$PSScriptRoot\firefox-tree.txt" -TotalCount 1).Trim())\obj-artifact\dist\bin",
    [string]$IcoPath = (Join-Path $PSScriptRoot '..\branding\icons\veilryn.ico'),
    # Brand only this installer stub (7-Zip SFX, icon 1) instead of the browser in BinDir: build\release.ps1.
    [string]$Exe
)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class VeilrynExe {
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr LoadLibraryEx(string path, IntPtr file, uint flags);
    [DllImport("kernel32")] static extern bool FreeLibrary(IntPtr module);
    delegate bool EnumLangProc(IntPtr module, IntPtr type, IntPtr name, ushort lang, IntPtr param);
    [DllImport("kernel32")]
    static extern bool EnumResourceLanguages(IntPtr module, IntPtr type, IntPtr name, EnumLangProc proc, IntPtr param);
    [DllImport("kernel32", SetLastError = true)]
    static extern IntPtr FindResourceEx(IntPtr module, IntPtr type, IntPtr name, ushort lang);
    [DllImport("kernel32", SetLastError = true)] static extern IntPtr LoadResource(IntPtr module, IntPtr res);
    [DllImport("kernel32")] static extern IntPtr LockResource(IntPtr data);
    [DllImport("kernel32")] static extern uint SizeofResource(IntPtr module, IntPtr res);
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr BeginUpdateResource(string path, bool deleteExisting);
    [DllImport("kernel32", SetLastError = true)]
    static extern bool UpdateResource(IntPtr update, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
    [DllImport("kernel32", SetLastError = true)]
    static extern bool EndUpdateResource(IntPtr update, bool discard);

    const int RT_ICON = 3, RT_STRING = 6, RT_GROUP_ICON = 14, RT_VERSION = 16;
    const uint LOAD_LIBRARY_AS_DATAFILE = 2;

    // Existing languages of a resource, plus its bytes in the first one.
    // Replacing must reuse the language, or Windows adds a second copy and
    // may keep showing the old one.
    static List<ushort> Read(string exe, int type, int id, out byte[] data) {
        var langs = new List<ushort>();
        data = null;
        IntPtr m = LoadLibraryEx(exe, IntPtr.Zero, LOAD_LIBRARY_AS_DATAFILE);
        if (m == IntPtr.Zero) throw new Win32Exception();
        try {
            EnumResourceLanguages(m, (IntPtr)type, (IntPtr)id,
                (mod, t, n, lang, p) => { langs.Add(lang); return true; }, IntPtr.Zero);
            if (langs.Count > 0) {
                IntPtr r = FindResourceEx(m, (IntPtr)type, (IntPtr)id, langs[0]);
                int size = (int)SizeofResource(m, r);
                data = new byte[size];
                Marshal.Copy(LockResource(LoadResource(m, r)), data, 0, size);
            }
        } finally { FreeLibrary(m); }
        return langs;
    }

    // --- Icons: RT_ICON data is each ICO image as-is; RT_GROUP_ICON is the ICO
    // directory with the 4-byte file offset replaced by a 2-byte resource id.
    static void BuildIcons(string ico, int firstId, out List<byte[]> images, out byte[] group) {
        byte[] f = File.ReadAllBytes(ico);
        if (BitConverter.ToUInt16(f, 0) != 0 || BitConverter.ToUInt16(f, 2) != 1)
            throw new InvalidDataException("Not an .ico file: " + ico);
        int count = BitConverter.ToUInt16(f, 4);
        images = new List<byte[]>();
        var ms = new MemoryStream();
        var w = new BinaryWriter(ms);
        w.Write((ushort)0); w.Write((ushort)1); w.Write((ushort)count);
        for (int i = 0; i < count; i++) {
            int e = 6 + 16 * i;
            int size = BitConverter.ToInt32(f, e + 8), offset = BitConverter.ToInt32(f, e + 12);
            var img = new byte[size];
            Array.Copy(f, offset, img, 0, size);
            images.Add(img);
            w.Write(f, e, 12);                       // width .. bytes-in-resource
            w.Write((ushort)(firstId + i));
        }
        group = ms.ToArray();
    }

    // --- Version info: a tree of { wLength, wValueLength, wType, key, value,
    // children }, every part 32-bit aligned. Parse, edit strings, re-serialize.
    class Node {
        public string Key; public ushort Type; public byte[] Value; public ushort ValueLength;
        public List<Node> Children = new List<Node>();
    }
    static int Align(int n) { return (n + 3) & ~3; }
    static Node Parse(byte[] b, int off) {
        int len = BitConverter.ToUInt16(b, off);
        var n = new Node { ValueLength = BitConverter.ToUInt16(b, off + 2), Type = BitConverter.ToUInt16(b, off + 4) };
        int p = off + 6, k = p;
        while (BitConverter.ToUInt16(b, k) != 0) k += 2;
        n.Key = Encoding.Unicode.GetString(b, p, k - p);
        p = Align(k + 2);
        int vsize = n.Type == 1 ? n.ValueLength * 2 : n.ValueLength;
        vsize = Math.Max(0, Math.Min(vsize, off + len - p));
        n.Value = new byte[vsize];
        Array.Copy(b, p, n.Value, 0, vsize);
        p = Align(p + vsize);
        while (p < off + len) {
            var c = Parse(b, p);
            n.Children.Add(c);
            p = Align(p + BitConverter.ToUInt16(b, p));
        }
        return n;
    }
    static byte[] Serialize(Node n) {
        var ms = new MemoryStream();
        var w = new BinaryWriter(ms);
        w.Write((ushort)0); w.Write(n.ValueLength); w.Write(n.Type);
        w.Write(Encoding.Unicode.GetBytes(n.Key + "\0"));
        while (ms.Length % 4 != 0) w.Write((byte)0);
        w.Write(n.Value);
        foreach (var c in n.Children) {
            while (ms.Length % 4 != 0) w.Write((byte)0);
            w.Write(Serialize(c));
        }
        byte[] r = ms.ToArray();
        BitConverter.GetBytes((ushort)r.Length).CopyTo(r, 0);
        return r;
    }
    static int SetStrings(Node n, IDictionary<string, string> values) {
        int changed = 0;
        if (n.Type == 1 && values.ContainsKey(n.Key)) {
            string v = values[n.Key];
            n.Value = Encoding.Unicode.GetBytes(v + "\0");
            n.ValueLength = (ushort)(v.Length + 1);
            changed++;
        }
        foreach (var c in n.Children) changed += SetStrings(c, values);
        return changed;
    }

    // --- String table: block (id / 16) + 1 holds 16 length-prefixed UTF-16 strings.
    static byte[] SetTableString(byte[] block, int index, string value) {
        var strings = new List<string>();
        int p = 0;
        for (int i = 0; i < 16; i++) {
            int len = block != null && p + 2 <= block.Length ? BitConverter.ToUInt16(block, p) : 0;
            p += 2;
            strings.Add(len > 0 ? Encoding.Unicode.GetString(block, p, len * 2) : "");
            p += len * 2;
        }
        strings[index] = value;
        var ms = new MemoryStream();
        var w = new BinaryWriter(ms);
        foreach (var s in strings) { w.Write((ushort)s.Length); w.Write(Encoding.Unicode.GetBytes(s)); }
        return ms.ToArray();
    }

    public static string Apply(string exe, string ico, int[] groupIds, int firstIconId,
                               IDictionary<string, string> versionStrings, int stringId, string stringValue) {
        var report = new List<string>();
        var updates = new List<Tuple<int, int, ushort, byte[]>>();   // type, id, lang, data
        byte[] unused;

        // Icons
        List<byte[]> images; byte[] group;
        BuildIcons(ico, firstIconId, out images, out group);
        var iconLangs = new HashSet<ushort>();
        foreach (int g in groupIds) {
            var langs = Read(exe, RT_GROUP_ICON, g, out unused);
            if (langs.Count == 0) continue;
            foreach (ushort l in langs) { iconLangs.Add(l); updates.Add(Tuple.Create(RT_GROUP_ICON, g, l, group)); }
            report.Add("icon " + g);
        }
        foreach (ushort l in iconLangs)
            for (int i = 0; i < images.Count; i++)
                updates.Add(Tuple.Create(RT_ICON, firstIconId + i, l, images[i]));

        // Version info
        byte[] ver;
        var verLangs = Read(exe, RT_VERSION, 1, out ver);
        if (ver != null) {
            Node root = Parse(ver, 0);
            int n = SetStrings(root, versionStrings);
            byte[] data = Serialize(root);
            foreach (ushort l in verLangs) updates.Add(Tuple.Create(RT_VERSION, 1, l, data));
            report.Add(n + " version strings");
        }

        // String table entry
        if (stringId > 0) {
            int block = stringId / 16 + 1;
            byte[] old;
            var strLangs = Read(exe, RT_STRING, block, out old);
            if (strLangs.Count > 0) {
                byte[] data = SetTableString(old, stringId % 16, stringValue);
                foreach (ushort l in strLangs) updates.Add(Tuple.Create(RT_STRING, block, l, data));
                report.Add("string " + stringId);
            }
        }

        IntPtr h = BeginUpdateResource(exe, false);
        if (h == IntPtr.Zero) throw new Win32Exception();
        bool ok = false;
        try {
            foreach (var u in updates)
                if (!UpdateResource(h, (IntPtr)u.Item1, (IntPtr)u.Item2, u.Item3, u.Item4, (uint)u.Item4.Length))
                    throw new Win32Exception();
            ok = true;
        } finally {
            if (!EndUpdateResource(h, !ok) && ok) throw new Win32Exception();
        }
        return string.Join(", ", report);
    }
}
'@

$ico = (Resolve-Path -LiteralPath $IcoPath).Path
if ($Exe) {
    $strings = New-Object 'System.Collections.Generic.Dictionary[string,string]'
    $strings['FileDescription'] = 'Veilryn Setup'
    foreach ($k in 'ProductName', 'InternalName', 'CompanyName') { $strings[$k] = 'Veilryn' }
    $result = [VeilrynExe]::Apply((Resolve-Path -LiteralPath $Exe).Path, $ico, @(1), 0x7E00, $strings, 0, '')
    Write-Host "Branded $Exe ($result)"
    return
}
$bin = (Resolve-Path -LiteralPath $BinDir).Path
$targets = [ordered]@{
    'firefox.exe'          = @{ Icons = @(1, 5, 32512); Description = 'Veilryn'; StartMenuString = 103 }
    'private_browsing.exe' = @{ Icons = @(1); Description = 'Veilryn Private Browsing'; StartMenuString = 0 }
}
foreach ($name in $targets.Keys) {
    $exe = Join-Path $bin $name
    if (Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) {
        throw "Quit the browser first: $exe is running."
    }
}

$muiCache = 'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache'
foreach ($name in $targets.Keys) {
    $exe = Join-Path $bin $name
    if (-not (Test-Path -LiteralPath $exe)) { Write-Host "Skipped $name (not found)"; continue }
    $t = $targets[$name]
    $strings = New-Object 'System.Collections.Generic.Dictionary[string,string]'
    $strings['FileDescription'] = $t.Description
    $strings['ProductName'] = 'Veilryn'
    $strings['InternalName'] = 'Veilryn'
    $strings['CompanyName'] = 'Veilryn'
    $strings['LegalTrademarks'] = ''
    # New RT_ICON ids well above Firefox's own (those stay in the file, unused).
    $result = [VeilrynExe]::Apply($exe, $ico, $t.Icons, 0x7E00, $strings, $t.StartMenuString, 'Veilryn')
    Write-Host "Branded $name ($result)"

    # Windows caches each program's display name; drop the stale "Firefox" ones.
    if (Test-Path $muiCache) {
        $props = (Get-Item $muiCache).Property | Where-Object { $_ -like "$exe.*" }
        foreach ($p in $props) { Remove-ItemProperty -Path $muiCache -Name $p }
        if ($props) { Write-Host "  cleared $(@($props).Count) cached name(s)" }
    }
}

# The crash reporter is compiled into the prebuilt binaries and would send
# reports to Mozilla. Turn it off and drop the server address in
# application.ini (read at startup); Veilryn sends no crash reports.
$ini = Join-Path $bin 'application.ini'
if (Test-Path -LiteralPath $ini) {
    $text = [IO.File]::ReadAllText($ini)
    $new = [regex]::Replace($text, '(?ms)(^\[Crash Reporter\]\s*$.*?)(?=^\[|\z)', "[Crash Reporter]`r`nEnabled=0`r`nServerURL=`r`n`r`n")
    if ($new -ne $text) {
        [IO.File]::WriteAllText($ini, $new, (New-Object Text.UTF8Encoding $false))
        Write-Host "Turned off the crash reporter in application.ini"
    }
}
