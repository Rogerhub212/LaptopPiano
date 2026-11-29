# Screenshot the LaptopPiano window, with a throwaway data folder.
#
#   powershell -File tools/screenshot.ps1 <exe> <out.png> [-AppData <dir>] [-Keys "A,S,D"] [-Open <file>] [-Wait 3]
#
# APPDATA always points at a temp folder (a fresh one unless -AppData is given),
# so the real song library is never read or written. -Keys sends key presses to
# the window (posted messages, no focus stealing) before the shot; names are
# letters, digits, Backspace or F5, "+X" presses X without releasing it, and
# "@x:y" clicks at client-area pixel (x, y). -Open passes a file to open on start.
param(
    [Parameter(Mandatory = $true)][string]$Exe,
    [Parameter(Mandatory = $true)][string]$Out,
    [string]$AppData = "",
    [string]$Keys = "",
    [string]$Open = "",
    [double]$Wait = 3
)
$ErrorActionPreference = "Stop"

if ($AppData -eq "") {
    $AppData = Join-Path ([System.IO.Path]::GetTempPath()) ("laptoppiano-shot-" + [guid]::NewGuid().ToString("N"))
}
New-Item -ItemType Directory -Force $AppData | Out-Null
$env:APPDATA = $AppData
Write-Host "APPDATA = $AppData"

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint code, uint type);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    delegate bool EnumProc(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
    // The process's biggest visible top-level window (winit also makes tiny helper
    // windows; a debug build also owns a console window, which is skipped).
    public static IntPtr MainWindow(uint pid) {
        IntPtr best = IntPtr.Zero; long area = 0;
        EnumWindows((h, _) => {
            uint p; GetWindowThreadProcessId(h, out p);
            RECT r;
            var cls = new System.Text.StringBuilder(64);
            GetClassName(h, cls, 64);
            if (p == pid && IsWindowVisible(h) && cls.ToString() != "ConsoleWindowClass" && GetWindowRect(h, out r)) {
                long a = (long)(r.R - r.L) * (r.B - r.T);
                if (a > area) { area = a; best = h; }
            }
            return true;
        }, IntPtr.Zero);
        return area > 200 * 200 ? best : IntPtr.Zero;
    }
}
"@
[Win]::SetProcessDPIAware() | Out-Null

if ($Open -ne "") {
    $proc = Start-Process -FilePath $Exe -ArgumentList ('"' + $Open + '"') -PassThru
} else {
    $proc = Start-Process -FilePath $Exe -PassThru
}
try {
    $deadline = (Get-Date).AddSeconds(20)
    $hwnd = [IntPtr]::Zero
    while ($hwnd -eq [IntPtr]::Zero) {
        if ((Get-Date) -gt $deadline) { throw "window did not appear" }
        Start-Sleep -Milliseconds 200
        $hwnd = [Win]::MainWindow([uint32]$proc.Id)
    }
    Start-Sleep -Milliseconds ([int]($Wait * 1000))

    foreach ($name in ($Keys -split "," | Where-Object { $_ -ne "" })) {
        if ($name.StartsWith("@")) {
            $xy = $name.Substring(1) -split ":"
            $pos = [IntPtr]([int]$xy[0] -bor ([int]$xy[1] -shl 16))
            [Win]::PostMessage($hwnd, 0x0200, [IntPtr]0, $pos) | Out-Null # WM_MOUSEMOVE
            Start-Sleep -Milliseconds 150
            [Win]::PostMessage($hwnd, 0x0201, [IntPtr]1, $pos) | Out-Null # WM_LBUTTONDOWN
            Start-Sleep -Milliseconds 80
            [Win]::PostMessage($hwnd, 0x0202, [IntPtr]0, $pos) | Out-Null # WM_LBUTTONUP
            Start-Sleep -Milliseconds 400
            continue
        }
        $hold = $name.StartsWith("+")
        $name = $name.TrimStart("+")
        $vk = switch ($name) {
            "Backspace" { 0x08 }
            "F5" { 0x74 }
            default { [int][char]$name.ToUpper() }
        }
        $scan = [Win]::MapVirtualKey([uint32]$vk, 0)
        $down = [IntPtr](1 -bor ($scan -shl 16))
        $up = [IntPtr]([int64](1 -bor ($scan -shl 16) -bor (3 -shl 30)))
        [Win]::PostMessage($hwnd, 0x0100, [IntPtr]$vk, $down) | Out-Null
        Start-Sleep -Milliseconds 80
        if (-not $hold) { [Win]::PostMessage($hwnd, 0x0101, [IntPtr]$vk, $up) | Out-Null }
        Start-Sleep -Milliseconds 250
    }
    if ($Keys -ne "") { Start-Sleep -Milliseconds 600 }

    $r = New-Object Win+RECT
    [Win]::GetWindowRect($hwnd, [ref]$r) | Out-Null
    $w = $r.R - $r.L
    $h = $r.B - $r.T
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $dc = $g.GetHdc()
    # 2 = PW_RENDERFULLCONTENT: captures GPU-drawn content even if the window is covered.
    $ok = [Win]::PrintWindow($hwnd, $dc, 2)
    $g.ReleaseHdc($dc)
    if (-not $ok) {
        $g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size)
    }
    $g.Dispose()
    $dir = Split-Path -Parent $Out
    if ($dir -ne "") { New-Item -ItemType Directory -Force $dir | Out-Null }
    $bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Host "saved $Out (${w}x${h})"
}
finally {
    if (-not $proc.HasExited) {
        $proc.CloseMainWindow() | Out-Null
        if (-not $proc.WaitForExit(5000)) { $proc.Kill() }
    }
}
