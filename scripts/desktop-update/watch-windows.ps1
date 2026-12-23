# Logs every window MekStation or its installer shows, one JSON object per
# line, and answers the installer's own windows with their default button.
# PowerShell because Node cannot call the Win32 window functions.
param([Parameter(Mandatory)][string]$Log)

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Win {
  public delegate bool Each(IntPtr window, IntPtr arg);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Each each, IntPtr arg);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, Each each, IntPtr arg);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr dialog, int id);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int max);
  public static string Text(IntPtr window) {
    var text = new StringBuilder(2048);
    GetWindowText(window, text, text.Capacity);
    return text.ToString();
  }
  public static List<IntPtr> Top() {
    var found = new List<IntPtr>();
    EnumWindows((window, arg) => { if (IsWindowVisible(window)) found.Add(window); return true; }, IntPtr.Zero);
    return found;
  }
  public static string Body(IntPtr window) {
    var texts = new List<string>();
    EnumChildWindows(window, (child, arg) => { if (IsWindowVisible(child)) texts.Add(Text(child)); return true; }, IntPtr.Zero);
    return string.Join(" | ", texts);
  }
  // IDOK, or IDCANCEL: the only button of an MB_OK message box has that id.
  public static void Answer(IntPtr window) {
    foreach (var id in new[] { 1, 2 }) {
      var button = GetDlgItem(window, id);
      if (button == IntPtr.Zero) continue;
      if (IsWindowEnabled(button)) PostMessage(window, 0x0111, (IntPtr)id, button);
      return;
    }
  }
}
'@

$seen = @{}
while ($true) {
  foreach ($window in [Win]::Top()) {
    $owner = [uint32]0
    [void][Win]::GetWindowThreadProcessId($window, [ref]$owner)
    $process = (Get-Process -Id $owner -ErrorAction SilentlyContinue).ProcessName
    if ($process -notlike 'MekStation*') { continue }
    $entry = [ordered]@{ window = "$window"; process = $process; title = [Win]::Text($window); body = [Win]::Body($window) } | ConvertTo-Json -Compress
    if (-not $seen[$entry]) {
      $seen[$entry] = $true
      [IO.File]::AppendAllText($Log, "$entry`n")
    }
    if ($process -like '*win-x64' -and [Win]::IsWindowEnabled($window)) { [Win]::Answer($window) }
  }
  Start-Sleep -Milliseconds 400
}
