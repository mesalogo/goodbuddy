$ErrorActionPreference = 'Stop'
# Exercise native messages against an isolated synthetic form, never SimplySign.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class SyntheticWindowMessages {
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint flags, uint ms, out IntPtr result);
}
"@
$form = New-Object Windows.Forms.Form
$form.Text = 'Synthetic signing test only'
$plain = New-Object Windows.Forms.TextBox
$masked = New-Object Windows.Forms.TextBox
$masked.UseSystemPasswordChar = $true
$masked.Top = 35
$button = New-Object Windows.Forms.Button
$button.Text = '&Ok'
$button.Top = 70
$form.Controls.AddRange(@($plain,$masked,$button))
$script:clicked = 0
$button.Add_Click({ $script:clicked++ })
try {
    $form.Show()
    [Windows.Forms.Application]::DoEvents()
    foreach ($pair in @(@($plain,'public-test-user'),@($masked,'123456'))) {
        $result = [IntPtr]::Zero
        $sent = [SyntheticWindowMessages]::SendMessageTimeout($pair[0].Handle,0x000C,[IntPtr]::Zero,$pair[1],2,2000,[ref]$result)
        if ($sent -eq [IntPtr]::Zero -or $result -eq [IntPtr]::Zero -or $pair[0].Text -cne $pair[1]) { throw 'Synthetic text write failed' }
    }
    $result = [IntPtr]::Zero
    $sent = [SyntheticWindowMessages]::SendMessageTimeout($button.Handle,0x00F5,[IntPtr]::Zero,$null,2,2000,[ref]$result)
    if ($sent -eq [IntPtr]::Zero -or $script:clicked -ne 1) { throw 'Synthetic button click failed' }
    Write-Host 'PASS: synthetic plain and masked input, single button click'
} finally {
    $form.Dispose()
}

# A separate process owns a deliberately unresponsive window.
$childScript = Join-Path ([IO.Path]::GetTempPath()) ("certum-synthetic-" + [guid]::NewGuid() + ".ps1")
$child = $null
try {
    @'
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form
$f.Text = 'Synthetic timeout fixture'
 $f.Add_Shown({ [Threading.Thread]::Sleep(20000); $f.Close() })
[Windows.Forms.Application]::Run($f)
'@ | Set-Content -LiteralPath $childScript -Encoding UTF8
    $child = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList @('-NoProfile','-STA','-File',('"' + $childScript + '"')) -PassThru
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
        Start-Sleep -Milliseconds 100
        $child.Refresh()
        if ($child.HasExited) { throw 'Synthetic timeout fixture exited early' }
    } until ($child.MainWindowHandle -ne [IntPtr]::Zero -or [DateTime]::UtcNow -ge $deadline)
    if ($child.MainWindowHandle -eq [IntPtr]::Zero -or $child.MainWindowTitle -ne 'Synthetic timeout fixture') { throw 'Synthetic timeout fixture unavailable' }
    Start-Sleep -Milliseconds 500
    $result = [IntPtr]::Zero
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $sent = [SyntheticWindowMessages]::SendMessageTimeout($child.MainWindowHandle,0,[IntPtr]::Zero,$null,2,1000,[ref]$result)
    $lastError = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
    $watch.Stop()
    Write-Host ("Timeout probe: returned={0}; elapsedMs={1}; win32Error={2}" -f ($sent -ne [IntPtr]::Zero),$watch.ElapsedMilliseconds,$lastError)
    if ($sent -ne [IntPtr]::Zero -or $watch.ElapsedMilliseconds -gt 5000) { throw 'Synthetic timeout assertion failed' }
    Write-Host 'PASS: blocked external window message returned within bound'
} finally {
    if ($child -and -not $child.HasExited) { Stop-Process -Id $child.Id -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $childScript -Force -ErrorAction SilentlyContinue
}
