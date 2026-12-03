param([string]$ProcName = "electron.exe")
$procs = Get-CimInstance Win32_Process -Filter "Name='$ProcName'"
if (-not $procs) { "no $ProcName processes found"; exit }
foreach ($p in $procs) {
  $role = 'main'
  if ($p.CommandLine -match '--type=(\S+)') { $role = $Matches[1] }
  "{0,-6} {1,-12} WS={2,8:N1}MB Priv={3,8:N1}MB" -f $p.ProcessId, $role, ($p.WorkingSetSize/1MB), ($p.PrivatePageCount/1MB)
}
$sum = ($procs | Measure-Object WorkingSetSize -Sum).Sum
$sumP = ($procs | Measure-Object PrivatePageCount -Sum).Sum
"TOTAL {0} processes  WS={1:N1}MB  Priv={2:N1}MB" -f $procs.Count, ($sum/1MB), ($sumP/1MB)
