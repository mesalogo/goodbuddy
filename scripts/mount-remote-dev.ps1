# Mounts the remote ShareServer workspace at ..\remote-dev-dir (needs WinFsp and rclone, both in winget).
# Usage: mount-remote-dev.ps1 [-Unmount]. Reads .env.dev.remote-host; tries the LAN address, then the VPN address.
# Edit files through the mount; run git, npm, tests and Docker on the Host over SSH.
param([switch]$Unmount)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$mount = Join-Path (Split-Path $repo) 'remote-dev-dir'
$temp = Join-Path $repo 'temp'
$log = Join-Path $temp 'remote-dev-mount.log'

$mounted = { Test-Path -LiteralPath (Join-Path $mount 'package.json') }
$running = @(Get-CimInstance Win32_Process -Filter "Name='rclone.exe'" | Where-Object { $_.CommandLine -like "*mount*$mount*" })
if (-not $Unmount -and $running -and (& $mounted)) { "Already mounted: $mount"; exit 0 }
foreach ($item in $running) { Stop-Process -Id $item.ProcessId -Force }
if ($running) { Start-Sleep -Seconds 1 }
if ($Unmount) { "Unmounted: $mount"; exit 0 }
if (Test-Path -LiteralPath $mount) { throw "$mount already exists and is not a running mount." }

$rclone = (Get-Command rclone.exe -ErrorAction SilentlyContinue).Source
if (-not $rclone) { $rclone = Get-ChildItem (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Microsoft\WinGet\Packages\Rclone.Rclone_*') -Recurse -Filter rclone.exe | Select-Object -Last 1 -ExpandProperty FullName }
if (-not $rclone) { throw 'rclone is missing: winget install Rclone.Rclone' }

$config = @{}
foreach ($line in [IO.File]::ReadAllLines((Join-Path $repo '.env.dev.remote-host'))) { if ($line -match '^(\w+)=(.*)$') { $config[$Matches[1]] = $Matches[2] } }
# rclone wants the password in its own encoding. It is passed by standard input and environment, never on a command line.
$start = New-Object Diagnostics.ProcessStartInfo $rclone, 'obscure -'
$start.UseShellExecute = $false; $start.CreateNoWindow = $true; $start.RedirectStandardInput = $true; $start.RedirectStandardOutput = $true
$process = [Diagnostics.Process]::Start($start)
$process.StandardInput.Write($config.DEV_REMOTE_PASSWORD + "`n"); $process.StandardInput.Close()
$env:RCLONE_SFTP_PASS = $process.StandardOutput.ReadToEnd().Trim(); $process.WaitForExit()
$env:RCLONE_SFTP_USER = $config.DEV_REMOTE_USER
$env:RCLONE_SFTP_KNOWN_HOSTS_FILE = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.ssh\known_hosts'

$arguments = @(
  'mount', "`":sftp:$($config.DEV_REMOTE_SHARESERVER_DIR)`"", "`"$mount`"", '--config', 'NUL',
  # Closing a file uploads it before the call returns, so a remote build never sees old content.
  '--vfs-cache-mode', 'writes', '--vfs-write-back', '0s',
  # Write into the existing file: replacing it would drop its executable bit.
  '--inplace',
  '--dir-cache-time', '2s', '--cache-dir', "`"$(Join-Path $temp 'rclone-cache')`"", '--log-file', "`"$log`"", '--log-level', 'NOTICE'
)
foreach ($address in $config.DEV_REMOTE_HOST_LAN, $config.DEV_REMOTE_HOST_VPN) {
  $client = New-Object Net.Sockets.TcpClient
  try { $reachable = $client.ConnectAsync($address, 22).Wait(3000) } catch { $reachable = $false } finally { $client.Close() }
  if (-not $reachable) { "${address}: not reachable"; continue }
  if (Test-Path $log) { Remove-Item $log }
  $env:RCLONE_SFTP_HOST = $address
  $process = Start-Process $rclone -ArgumentList $arguments -WindowStyle Hidden -PassThru
  for ($i = 0; $i -lt 40 -and -not $process.HasExited; $i++) { if (& $mounted) { "Mounted ${address}: $mount"; exit 0 }; Start-Sleep -Milliseconds 500 }
  if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force }
  "${address}: mount failed. $(if (Test-Path $log) { [IO.File]::ReadAllText($log) })"
}
exit 1
