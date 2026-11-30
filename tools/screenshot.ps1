# Screenshot the LaptopPiano window, with a throwaway data folder.
#
#   powershell -File tools/screenshot.ps1 <exe> <out.png> [-AppData <dir>] [-Keys "A,S,D"] [-Open <file>] [-Wait 3]
#   powershell -File tools/screenshot.ps1 -SelfTest
#
# The app's APPDATA is always a temp folder: a fresh one, or with -AppData a folder this
# script made earlier (a direct child of the temp folder named laptoppiano-shot-*), so
# "close and reopen" shots can reuse it. Anything else, including the real APPDATA, is
# refused. APPDATA is only set for the child process; this session's is left alone.
# -Keys sends key presses to the window (posted messages, no focus stealing) before
# the shot; names are letters, digits, Backspace or F5, "+X" presses X without
# releasing it, and "@x:y" clicks at client-area pixel (x, y). -Open passes a file to
# open on start. -SelfTest checks the -AppData rules and exits.
[CmdletBinding(DefaultParameterSetName = "Shot")]
param(
    [Parameter(ParameterSetName = "Shot", Mandatory = $true, Position = 0)][string]$Exe,
    [Parameter(ParameterSetName = "Shot", Mandatory = $true, Position = 1)][string]$Out,
    [Parameter(ParameterSetName = "Shot")][string]$AppData = "",
    [Parameter(ParameterSetName = "Shot")][string]$Keys = "",
    [Parameter(ParameterSetName = "Shot")][string]$Open = "",
    [Parameter(ParameterSetName = "Shot")][double]$Wait = 3,
    [Parameter(ParameterSetName = "SelfTest", Mandatory = $true)][switch]$SelfTest
)
$ErrorActionPreference = "Stop"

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
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern uint GetLongPathName(string s, System.Text.StringBuilder l, uint n);
    delegate bool EnumProc(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
    // An existing path with 8.3 short names (ADMINI~1) expanded; unchanged on failure.
    public static string LongPath(string path) {
        var buf = new System.Text.StringBuilder(1024);
        uint n = GetLongPathName(path, buf, 1024);
        return (n > 0 && n < 1024) ? buf.ToString() : path;
    }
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

# Absolute, normalised, long-name form of a path that may not exist yet (its parent is
# long-named when it exists), without a trailing separator.
function Get-NormalPath([string]$Path) {
    $full = [System.IO.Path]::GetFullPath($Path).TrimEnd('\', '/')
    if (Test-Path -LiteralPath $full) { return [Win]::LongPath($full).TrimEnd('\') }
    $parent = Split-Path -Parent $full
    $leaf = Split-Path -Leaf $full
    if ($parent -ne "" -and (Test-Path -LiteralPath $parent)) { $parent = [Win]::LongPath($parent) }
    return (Join-Path $parent $leaf).TrimEnd('\')
}

function Test-IsUnder([string]$Path, [string]$Root) {
    $Path.Equals($Root, [System.StringComparison]::OrdinalIgnoreCase) -or
    $Path.StartsWith($Root + '\', [System.StringComparison]::OrdinalIgnoreCase)
}

# The absolute APPDATA folder to give the app; throws if the request is not allowed.
# "" makes a fresh one. $RealAppData is the user's real roaming folder.
function Resolve-ShotAppData([string]$Requested, [string]$RealAppData) {
    $tempRoot = Get-NormalPath ([System.IO.Path]::GetTempPath())
    if ($Requested -eq "") {
        return Join-Path $tempRoot ("laptoppiano-shot-" + [guid]::NewGuid().ToString("N"))
    }
    if (-not [System.IO.Path]::IsPathRooted($Requested)) {
        throw "-AppData '$Requested' must be an absolute path; refused."
    }
    $path = Get-NormalPath $Requested
    if ($RealAppData -ne "") {
        $real = Get-NormalPath $RealAppData
        if ((Test-IsUnder $path $real) -or (Test-IsUnder $real $path)) {
            throw "-AppData '$Requested' is, contains or is inside the real APPDATA '$real'; refused."
        }
    }
    $parent = Split-Path -Parent $path
    $leaf = Split-Path -Leaf $path
    if (-not $parent.Equals($tempRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
        $leaf -notmatch '^laptoppiano-shot-[0-9A-Za-z-]+$') {
        throw "-AppData '$Requested' must be a folder this script made ($tempRoot\laptoppiano-shot-*); refused."
    }
    # The text of the path is not enough: a junction or symlink (the folder itself or
    # anything inside it) could point the app's writes at the real library.
    $link = Find-Link $path
    if ($link) { throw "-AppData '$Requested' is or contains a link ('$link'); refused." }
    return $path
}

# The first junction / symlink at $Path or below it (links are not followed), or $null.
function Find-Link([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    $queue = New-Object System.Collections.Generic.Queue[string]
    $queue.Enqueue($Path)
    while ($queue.Count -gt 0) {
        $p = $queue.Dequeue()
        $attr = [System.IO.File]::GetAttributes($p)
        if ($attr -band [System.IO.FileAttributes]::ReparsePoint) { return $p }
        if ($attr -band [System.IO.FileAttributes]::Directory) {
            foreach ($c in [System.IO.Directory]::GetFileSystemEntries($p)) { $queue.Enqueue($c) }
        }
    }
    return $null
}

if ($SelfTest) {
    $real = [Environment]::GetFolderPath("ApplicationData")
    $sessionBefore = $env:APPDATA
    $temp = [System.IO.Path]::GetTempPath()
    $good = Join-Path $temp "laptoppiano-shot-selftest"
    $cases = @(
        @{ In = $real; Ok = $false; Why = "real APPDATA" },
        @{ In = (Join-Path $real "LaptopPiano"); Ok = $false; Why = "inside real APPDATA" },
        @{ In = ($real + "\"); Ok = $false; Why = "real APPDATA, trailing slash" },
        @{ In = $env:APPDATA; Ok = $false; Why = "session APPDATA" },
        @{ In = (Split-Path -Parent $real); Ok = $false; Why = "parent of real APPDATA" },
        @{ In = $temp; Ok = $false; Why = "temp root itself" },
        @{ In = (Join-Path $temp "other"); Ok = $false; Why = "temp child, wrong name" },
        @{ In = (Join-Path $good "nested"); Ok = $false; Why = "nested below a shot folder" },
        @{ In = (Join-Path $temp "laptoppiano-shot-x\..\.."); Ok = $false; Why = ".. escaping temp" },
        @{ In = "C:\laptoppiano-shot-abc"; Ok = $false; Why = "right name, wrong place" },
        @{ In = "laptoppiano-shot-abc"; Ok = $false; Why = "relative path" },
        @{ In = $good; Ok = $true; Why = "shot folder under temp" },
        @{ In = (Join-Path $temp "x\..\laptoppiano-shot-abc"); Ok = $true; Why = "shot folder via .." },
        @{ In = ""; Ok = $true; Why = "fresh folder" }
    )
    $failed = 0
    foreach ($c in $cases) {
        $got = $true
        try { $msg = Resolve-ShotAppData $c.In $real } catch { $got = $false; $msg = $_.Exception.Message }
        $pass = ($got -eq $c.Ok)
        if (-not $pass) { $failed++ }
        $mark = if ($pass) { "PASS" } else { "FAIL" }
        $verdict = if ($got) { "accepted" } else { "refused" }
        Write-Host ("{0}  {1,-30} {2}: {3}" -f $mark, $c.Why, $verdict, $msg)
    }
    # Links: a shot folder that is a junction, and one holding a junction. Both point at
    # a throwaway target, never at the real APPDATA. Junctions are removed with
    # Directory.Delete (non-recursive), which drops the link and leaves its target alone.
    $linkTarget = Join-Path $temp ("laptoppiano-linktarget-" + [guid]::NewGuid().ToString("N"))
    $asLink = Join-Path $temp ("laptoppiano-shot-link" + [guid]::NewGuid().ToString("N"))
    $holder = Join-Path $temp ("laptoppiano-shot-holder" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory $linkTarget | Out-Null
    New-Item -ItemType Directory $holder | Out-Null
    try {
        New-Item -ItemType Junction -Path $asLink -Target $linkTarget | Out-Null
        New-Item -ItemType Junction -Path (Join-Path $holder "LaptopPiano") -Target $linkTarget | Out-Null
        foreach ($c in @(@{ In = $asLink; Why = "shot folder is a junction" }, @{ In = $holder; Why = "shot folder holds a junction" })) {
            $got = $true
            try { $msg = Resolve-ShotAppData $c.In $real } catch { $got = $false; $msg = $_.Exception.Message }
            $mark = if (-not $got) { "PASS" } else { $failed++; "FAIL" }
            $verdict = if ($got) { "accepted" } else { "refused" }
            Write-Host ("{0}  {1,-30} {2}: {3}" -f $mark, $c.Why, $verdict, $msg)
        }
    }
    finally {
        [System.IO.Directory]::Delete($asLink)
        [System.IO.Directory]::Delete((Join-Path $holder "LaptopPiano"))
        [System.IO.Directory]::Delete($holder)
        [System.IO.Directory]::Delete($linkTarget)
    }
    if ($env:APPDATA -ne $sessionBefore) { Write-Host "FAIL  session APPDATA changed"; $failed++ }
    Write-Host ("self-test: {0} of {1} cases failed" -f $failed, ($cases.Count + 2))
    exit ([int]($failed -ne 0))
}

$AppData = Resolve-ShotAppData $AppData ([Environment]::GetFolderPath("ApplicationData"))
New-Item -ItemType Directory -Force $AppData | Out-Null
Write-Host "APPDATA (app only) = $AppData"

[Win]::SetProcessDPIAware() | Out-Null

$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = (Resolve-Path -LiteralPath $Exe).Path
$psi.UseShellExecute = $false
$psi.EnvironmentVariables["APPDATA"] = $AppData
if ($Open -ne "") { $psi.Arguments = '"' + $Open + '"' }
$proc = [System.Diagnostics.Process]::Start($psi)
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
    try {
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $dc = $g.GetHdc()
        # 2 = PW_RENDERFULLCONTENT: captures GPU-drawn content even if the window is covered.
        $ok = [Win]::PrintWindow($hwnd, $dc, 2)
        $g.ReleaseHdc($dc)
        $g.Dispose()
        # No screen-grab fallback: that would capture whatever happens to cover the window.
        if (-not $ok) { throw "PrintWindow failed; no screenshot taken" }
        $dir = Split-Path -Parent $Out
        if ($dir -ne "") { New-Item -ItemType Directory -Force $dir | Out-Null }
        $bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
        Write-Host "saved $Out (${w}x${h})"
    }
    finally {
        $bmp.Dispose()
    }
}
finally {
    if (-not $proc.HasExited) {
        $proc.CloseMainWindow() | Out-Null
        if (-not $proc.WaitForExit(5000)) { $proc.Kill() }
    }
}
