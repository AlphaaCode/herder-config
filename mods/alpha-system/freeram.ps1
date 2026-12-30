# Asks Windows to take back memory that programs hold but are not using right now.
# Skips anything busy, the program in front, games and build tools, so nothing you are using slows down.
# Closes nothing. Prints JSON: the free memory before and after, in MB, and how many programs were asked.
$ErrorActionPreference = "SilentlyContinue"
Add-Type -Namespace Alpha -Name Mem -MemberDefinition @"
[DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
"@
$skip = "^(Unity|UnityEditor|blender|cl|link|MSBuild|cargo|rustc|dart|java|ffmpeg|Resolve|herdr.*|hc|claude|node|python.*|vmmem.*|dwm|csrss|lsass|explorer|audiodg|MsMpEng|System|Idle|Registry)$"
function FreeMB { [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024) }
$front = [uint32]0
[void][Alpha.Mem]::GetWindowThreadProcessId([Alpha.Mem]::GetForegroundWindow(), [ref]$front)
$before = FreeMB
$busy = @{}
foreach ($p in Get-Process) { if ($p.CPU -ne $null) { $busy[$p.Id] = $p.CPU } }
Start-Sleep -Milliseconds 1200
$asked = 0
foreach ($p in Get-Process) {
    if ($p.Id -eq $front -or $p.Name -match $skip -or $p.WorkingSet64 -lt 60MB) { continue }
    if (-not $busy.ContainsKey($p.Id) -or ($p.CPU - $busy[$p.Id]) -gt 0.02) { continue }
    if ($p.Handle -and [Alpha.Mem]::EmptyWorkingSet($p.Handle)) { $asked++ }
}
Start-Sleep -Milliseconds 600
@{ before = $before; after = (FreeMB); asked = $asked } | ConvertTo-Json -Compress
