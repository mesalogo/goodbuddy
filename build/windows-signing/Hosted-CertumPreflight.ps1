#Requires -Version 5.1
[CmdletBinding()]
param([switch]$KeepClient)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ARCH -ne 'X64' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'This installer preflight is restricted to a GitHub-hosted x64 Windows runner.'
}
if ([Diagnostics.Process]::GetCurrentProcess().SessionId -eq 0) { throw 'Interactive Windows session required.' }
$dir = Join-Path $env:RUNNER_TEMP 'goodbuddy-certum-smoke'
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$msi = Join-Path $dir 'SimplySignDesktop.msi'
Write-Host 'Phase: download pinned MSI'
$ProgressPreference = 'SilentlyContinue'
Invoke-WebRequest -TimeoutSec 300 -UseBasicParsing -Uri 'https://files.certum.eu/software/SimplySignDesktop/Windows/9.4.4.92/SimplySignDesktop-9.4.4.92-64-bit-en.msi' -OutFile $msi
if ((Get-FileHash -LiteralPath $msi -Algorithm SHA256).Hash -ne '8EC420FC27798B86078B7BD02FE7152097E1B3005BAB51820EACA8E57DF84DA3') { throw 'Certum installer hash mismatch.' }
Write-Host 'Phase: verify downloaded MSI'
$sig = Get-AuthenticodeSignature -LiteralPath $msi
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Asseco Data Systems') { throw 'Certum installer publisher verification failed.' }
Write-Host 'Phase: install verified MSI'
$p = Start-Process msiexec.exe -ArgumentList @('/i', ('"' + $msi + '"'), '/quiet', '/norestart', 'ALLUSERS=1', 'REBOOT=ReallySuppress') -PassThru
if (-not $p.WaitForExit(240000)) { throw 'MSI installation exceeded 240 seconds; ephemeral runner will be discarded.' }
if ($p.ExitCode -ne 0) { throw "Installer failed or requires reboot: $($p.ExitCode)" }
Write-Host 'Phase: verify installed client and SDK'
$client = Join-Path $env:ProgramFiles 'Certum\SimplySign Desktop\SimplySignDesktop.exe'
if (-not (Test-Path -LiteralPath $client)) { throw 'SimplySign Desktop missing.' }
$sig = Get-AuthenticodeSignature -LiteralPath $client
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Asseco Data Systems') { throw 'SimplySign executable publisher verification failed.' }
$kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
$tool = Get-ChildItem -LiteralPath $kits -Directory | Where-Object Name -Match '^10\.0\.\d+\.\d+$' | Sort-Object { [version]$_.Name } -Descending | ForEach-Object { Join-Path $_.FullName 'x64\signtool.exe' } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $tool) { throw 'Windows x64 SignTool not installed.' }
$sig = Get-AuthenticodeSignature -LiteralPath $tool
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.GetNameInfo([Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false) -ne 'Microsoft Corporation') { throw 'Untrusted SignTool.' }
$fixture = Join-Path $dir 'SigningSmoke.exe'
$cs = Join-Path $dir 'SigningSmoke.cs'
'public static class SigningSmoke { public static void Main() { System.Console.WriteLine(12345); } }' | Set-Content -LiteralPath $cs -Encoding ASCII
$csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc /nologo /target:exe "/out:$fixture" $cs
if ($LASTEXITCODE -ne 0 -or (Get-AuthenticodeSignature -LiteralPath $fixture).Status -ne 'NotSigned' -or (& $fixture) -ne '12345') { throw 'Unsigned smoke fixture creation failed.' }
$registry = 'HKCU:\Software\Certum\SimplySign'
New-Item -Path $registry -Force | Out-Null
@{ShowLoginDialogOnStart=1; ShowLoginDialogOnAppRequest=1; RememberLastUserName=0; Autostart=0; UnregisterCertificatesOnDisconnect=1; RememberPINinCSP=1; ForgetPINinCSPonDisconnect=1; LangID=9}.GetEnumerator() | ForEach-Object {
    New-ItemProperty -Path $registry -Name $_.Key -Value $_.Value -PropertyType DWord -Force | Out-Null
}
# Verify the actual login controls without supplying credentials.
. (Join-Path $PSScriptRoot 'Hosted-CertumLoginControls.ps1')
if (Get-Process SimplySignDesktop -ErrorAction SilentlyContinue) { throw 'Unexpected existing SimplySign process.' }
Write-Host 'Phase: probe login controls'
$probe = Start-Process -FilePath $client -PassThru
try {
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        Start-Sleep -Seconds 1
        $probe.Refresh()
        if ($probe.HasExited) { throw 'SimplySign exited.' }
    } until ($probe.MainWindowHandle -ne [IntPtr]::Zero -or [DateTime]::UtcNow -ge $deadline)
    $binding = Get-SimplySignNativeLayout $probe -ReturnBinding
    if ($binding.ProcessId -ne $probe.Id -or $binding.SessionId -ne $probe.SessionId -or $binding.SessionId -eq 0 -or $binding.Root -ne $probe.MainWindowHandle) { throw 'Unexpected native binding identity.' }
    $handles = @($binding.Plain,$binding.Masked,$binding.Submit,$binding.Cancel)
    if ($handles.Count -ne 4 -or @($handles | Select-Object -Unique).Count -ne 4) { throw 'Unexpected native binding handles.' }
    foreach ($handle in $handles) {
        if (-not [CertumNativeLayout]::IsOwnedChild($binding.Root,$handle,[uint32]$binding.ProcessId)) { throw 'Native binding target rejected.' }
    }
    Write-Host 'PASS: structured native binding identity and four distinct owned controls; no input performed.'
    Assert-SimplySignCurrentBinding $probe $binding
    foreach ($field in @('ProcessId','SessionId','Root','Plain','Masked','Submit','Cancel')) {
        foreach ($replacement in @($null, ([long]1 + [long]$binding.$field))) {
            $changed = $binding.PSObject.Copy()
            $changed.$field = $replacement
            $rejected = $false
            try { Assert-SimplySignCurrentBinding $probe $changed }
            catch {
                if ($_.Exception.Message -cne 'Native binding identity or layout changed.') { throw }
                $rejected = $true
            }
            if (-not $rejected) { throw 'Changed binding accepted.' }
        }
    }
    Write-Host 'PASS: fresh complete binding and fourteen changed binding rejections; no input performed.'

    Write-Host 'SimplySign native layout inspected, no credentials used.'
} finally {
    if (-not $probe.HasExited) { Stop-Process -Id $probe.Id -ErrorAction SilentlyContinue }
}
"GOODBUDDY_WINDOWS_SIGNTOOL=$tool" | Out-File -FilePath $env:GITHUB_ENV -Append -Encoding utf8
"GOODBUDDY_CERTUM_CLIENT=$client" | Out-File -FilePath $env:GITHUB_ENV -Append -Encoding utf8
"GOODBUDDY_CERTUM_FIXTURE=$fixture" | Out-File -FilePath $env:GITHUB_ENV -Append -Encoding utf8
Write-Host 'Verified Certum MSI, installed executable, Microsoft SignTool and unsigned fixture.'
if (-not $KeepClient) { Write-Host 'No account login or signature attempted.' }
