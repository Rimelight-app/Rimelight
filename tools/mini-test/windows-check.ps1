# Uses the test program on Windows with a real pointer and looks at it from
# outside (user32), so the program can't be wrong about itself.
param([string]$Exe)
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class U {
  public struct R { public int l, t, r, b; }
  public delegate bool E(IntPtr h, IntPtr p);
  [DllImport("user32")] public static extern bool SetProcessDPIAware();
  [DllImport("user32")] public static extern bool EnumWindows(E e, IntPtr p);
  [DllImport("user32", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("dwmapi")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out R r, int n);
  [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32")] public static extern void mouse_event(uint f, int x, int y, int d, IntPtr e);
  [DllImport("user32")] public static extern IntPtr GetTopWindow(IntPtr h);
  [DllImport("user32")] public static extern IntPtr GetWindow(IntPtr h, uint c);
  public static IntPtr Find(string title) { IntPtr f = IntPtr.Zero; EnumWindows((h, p) => { var s = new StringBuilder(200); GetWindowText(h, s, 200); if (s.ToString() == title && IsWindowVisible(h)) { f = h; return false; } return true; }, IntPtr.Zero); return f; }
  public static string Title(IntPtr h) { var s = new StringBuilder(200); GetWindowText(h, s, 200); return s.ToString(); }
  public static int Z(IntPtr w) { int i = 0; for (var h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = GetWindow(h, 2)) { if (h == w) return i; i++; } return -1; }
}
'@
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[void][U]::SetProcessDPIAware()
$script:bad = 0
function Say($ok, $what) { if ($ok) { "ok    $what" } else { $script:bad++; "FAIL  $what" } }
# The visible edge: GetWindowRect also counts the invisible border for resizing.
function Place { $r = New-Object U+R; [void][U]::DwmGetWindowAttribute($script:mini, 9, [ref]$r, 16); $r }
function Text($r) { "$($r.l),$($r.t) $($r.r - $r.l)x$($r.b - $r.t)" }
function Picture($name) {
  $s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $b = New-Object System.Drawing.Bitmap $s.Width, $s.Height
  $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(0, 0, 0, 0, $b.Size)
  $m = New-Object IO.MemoryStream; $b.Save($m, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  "IMG $name $([Convert]::ToBase64String($m.ToArray()))"
}
$log = Join-Path $env:TEMP 'mini.log'
$env:MINI_TEST_AUTO = '9000'
$app = Start-Process $Exe -PassThru -RedirectStandardOutput $log
for ($i = 0; $i -lt 60 -and [U]::Find('Rimelight Mini Test') -eq 0; $i++) { Start-Sleep -Milliseconds 250 }
$main = [U]::Find('Rimelight Mini Test')
Say ($main -ne 0) 'the program opens'
# Another window gets the keyboard, fullscreen and without a frame.
$other = Start-Process powershell -PassThru -ArgumentList '-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; `$f = New-Object Windows.Forms.Form; `$f.Text = 'Fullscreen app'; `$f.FormBorderStyle = 'None'; `$f.WindowState = 'Maximized'; `$f.BackColor = 'SteelBlue'; `$f.Add_Shown({ `$f.Activate() }); [Windows.Forms.Application]::Run(`$f)"
for ($i = 0; $i -lt 24 -and [U]::Find('Fullscreen app') -eq 0; $i++) { Start-Sleep -Milliseconds 250 }
Start-Sleep 1
$full = [U]::Find('Fullscreen app')
$c = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
[void][U]::SetCursorPos($c.Width / 2, $c.Height / 2); [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0)
Start-Sleep -Milliseconds 300
"keyboard before: $([U]::Title([U]::GetForegroundWindow()))"
for ($i = 0; $i -lt 80 -and [U]::Find('Rimelight Mini Player') -eq 0; $i++) { Start-Sleep -Milliseconds 250 }
Start-Sleep 2
$script:mini = [U]::Find('Rimelight Mini Player')
Say ($mini -ne 0) 'the mini player opens'
Say ([U]::GetForegroundWindow() -eq $full) "the other app keeps the keyboard ($([U]::Title([U]::GetForegroundWindow())))"
Say ([U]::IsIconic($main)) 'the main window is minimized'
Say (([U]::GetWindowLong($mini, -20) -band 8) -ne 0) 'it is marked as always on top'
Say ([U]::Z($mini) -lt [U]::Z($full)) "above the fullscreen app (place $([U]::Z($mini)) and $([U]::Z($full)))"
$r = Place; "opened at $(Text $r), screen $($c.Width)x$($c.Height), free $([System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea)"
Picture 'opened'
# drag by the whole surface
$x = $r.l + 60; $y = $r.t + 50
[void][U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 200; [U]::mouse_event(2, 0, 0, 0, 0)
for ($i = 1; $i -le 60; $i++) { [void][U]::SetCursorPos($x - 5 * $i, $y - 4 * $i); Start-Sleep -Milliseconds 5 }
[U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep -Milliseconds 500
$n = Place
Say ([Math]::Abs($n.l - $r.l + 300) -le 1 -and [Math]::Abs($n.t - $r.t + 240) -le 1) "dragging follows the pointer (-300 -240): $(Text $n)"
Say (($n.r - $n.l) -eq ($r.r - $r.l) -and ($n.b - $n.t) -eq ($r.b - $r.t)) 'dragging keeps the size'
# snapping at the top left
$x = $n.l + 60; $y = $n.t + 50
[void][U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 200; [U]::mouse_event(2, 0, 0, 0, 0)
for ($i = 1; $i -le 40; $i++) { [void][U]::SetCursorPos($x + (80 - $x) * $i / 40, $y + (68 - $y) * $i / 40); Start-Sleep -Milliseconds 5 }
Start-Sleep -Milliseconds 100; [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep -Milliseconds 500
$n = Place; Say ([Math]::Abs($n.l - 12) -le 1 -and [Math]::Abs($n.t - 12) -le 1) "snaps to 12 px: $(Text $n)"
# wheel
[void][U]::SetCursorPos($n.l + 60, $n.t + 50); Start-Sleep -Milliseconds 200
[U]::mouse_event(0x800, 0, 0, -120, 0); Start-Sleep -Milliseconds 100; [U]::mouse_event(0x800, 0, 0, -120, 0); Start-Sleep -Milliseconds 700
# resize at the lower right corner: Windows' grab area begins at the visible edge
[void][U]::SetCursorPos($n.r + 3, $n.b + 3); Start-Sleep -Milliseconds 300; [U]::mouse_event(2, 0, 0, 0, 0)
for ($i = 1; $i -le 30; $i++) { [void][U]::SetCursorPos($n.r + 3 + 4 * $i, $n.b + 3 + 3 * $i); Start-Sleep -Milliseconds 8 }
[U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep -Milliseconds 600
$m = Place; Say ([Math]::Abs(($m.r - $n.r) - 120) -le 3 -and [Math]::Abs(($m.b - $n.b) - 90) -le 3 -and $m.l -eq $n.l) "resizes at the corner by 120x90: $(Text $m)"
Picture 'resized'
# double-click: back
[void][U]::SetCursorPos($m.l + 60, $m.t + 60); Start-Sleep -Milliseconds 200
1..2 | ForEach-Object { [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep -Milliseconds 60 }
Start-Sleep 2
Say ([U]::Find('Rimelight Mini Player') -eq 0) 'double-click closes it'
Say (-not [U]::IsIconic($main) -and [U]::GetForegroundWindow() -eq $main) "the main window is back with the keyboard ($([U]::Title([U]::GetForegroundWindow())))"
Picture 'back'
Stop-Process -Id $other.Id -Force; Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue
Start-Sleep 1
'--- what the program saw'; $seen = Get-Content $log; $seen
Say (($seen -join "`n") -match 'wheel 50') 'the wheel arrives'
"$script:bad failed"; exit $script:bad
