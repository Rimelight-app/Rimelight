# A real pointer on Windows, and the windows as Windows itself sees them, for
# mini.mjs (0.8.1): one command a line in, one line of JSON out.
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class U {
  public struct R { public int l, t, r, b; }
  public delegate bool E(IntPtr h, IntPtr p);
  [DllImport("user32")] public static extern bool SetProcessDPIAware();
  [DllImport("user32")] public static extern bool EnumWindows(E e, IntPtr p);
  [DllImport("user32", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out R r, int n);
  [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32")] public static extern void mouse_event(uint f, int x, int y, int d, IntPtr e);
  [DllImport("user32")] public static extern IntPtr GetTopWindow(IntPtr h);
  [DllImport("user32")] public static extern IntPtr GetWindow(IntPtr h, uint c);
  public static IntPtr Find(string title) { IntPtr f = IntPtr.Zero; EnumWindows((h, p) => { if (Title(h) == title && IsWindowVisible(h)) { f = h; return false; } return true; }, IntPtr.Zero); return f; }
  public static string Title(IntPtr h) { var s = new StringBuilder(300); GetWindowText(h, s, 300); return s.ToString(); }
  public static int Z(IntPtr w) { int i = 0; for (var h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = GetWindow(h, 2)) { if (h == w) return i; i++; } return -1; }
}
'@
Add-Type -AssemblyName System.Windows.Forms
[void][U]::SetProcessDPIAware()
[Console]::InputEncoding = [Console]::OutputEncoding = [Text.Encoding]::UTF8
function Say($o) { [Console]::Out.WriteLine($(if ($null -eq $o) { 'null' } else { ConvertTo-Json $o -Compress })); [Console]::Out.Flush() }
Say 'ready'
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $w = $line.Split(' ', 2); $n = if ($w.Length -gt 1) { $w[1] } else { '' }
  try {
    switch ($w[0]) {
      'window' {
        $h = [U]::Find($n)
        if ($h -eq 0) { Say $null; break }
        # The visible edge: GetWindowRect also counts the invisible border.
        $r = New-Object U+R; [void][U]::DwmGetWindowAttribute($h, 9, [ref]$r, 16)
        Say @{ x = $r.l; y = $r.t; width = $r.r - $r.l; height = $r.b - $r.t; z = [U]::Z($h); top = ([U]::GetWindowLong($h, -20) -band 8) -ne 0; minimized = [U]::IsIconic($h); focus = [U]::GetForegroundWindow() -eq $h }
      }
      'foreground' { Say ([U]::Title([U]::GetForegroundWindow())) }
      'screen' { $a = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea; Say @{ x = $a.X; y = $a.Y; width = $a.Width; height = $a.Height } }
      'move' { $p = $n.Split(' '); [void][U]::SetCursorPos([int]$p[0], [int]$p[1]); Say $true }
      'path' {
        $p = $n.Split(' ') | ForEach-Object { [double]$_ }
        for ($i = 1; $i -le $p[4]; $i++) { [void][U]::SetCursorPos($p[0] + ($p[2] - $p[0]) * $i / $p[4], $p[1] + ($p[3] - $p[1]) * $i / $p[4]); Start-Sleep -Milliseconds 5 }
        Say $true
      }
      'down' { [U]::mouse_event(2, 0, 0, 0, 0); Say $true }
      'up' { [U]::mouse_event(4, 0, 0, 0, 0); Say $true }
      'wheel' { [U]::mouse_event(0x800, 0, 0, [int]$n, 0); Say $true }
    }
  } catch { Say @{ error = "$_" } }
}
