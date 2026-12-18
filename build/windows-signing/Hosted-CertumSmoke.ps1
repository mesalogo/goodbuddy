#Requires -Version 5.1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ARCH -ne 'X64' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_REF -ne 'refs/heads/main') { throw 'Expected approved main on a hosted x64 runner.' }
if (-not $env:CERTUM_USERNAME -or -not $env:CERTUM_OTP_URI) { throw 'Protected environment credentials missing.' }
if ([Diagnostics.Process]::GetCurrentProcess().SessionId -eq 0) { throw 'Interactive Windows session required.' }
$thumbprint = 'B3CC2A75D3AF9D3B89FFFEDCDF75FBF54D0EFF94'
$serial = '49B0ABEE5382524644B302D86B4225EB'
$derHash = 'E043B081601091935B53B2E157A4E1B302F97A3CD048CA38FD86DF587B668CFF'
$fixture = $env:GOODBUDDY_CERTUM_FIXTURE
$tool = $env:GOODBUDDY_WINDOWS_SIGNTOOL
if ((Get-AuthenticodeSignature -LiteralPath $fixture).Status -ne 'NotSigned') { throw 'Smoke input must be unsigned.' }
$before = (Get-FileHash -LiteralPath $fixture -Algorithm SHA256).Hash
$signed = Join-Path (Split-Path -Parent $fixture) 'SigningSmoke-signed.exe'
Copy-Item -LiteralPath $fixture -Destination $signed
. (Join-Path $PSScriptRoot 'Hosted-CertumLoginControls.ps1')
. (Join-Path $PSScriptRoot 'Hosted-CertumWindowMessages.ps1')
$username = $env:CERTUM_USERNAME
$activationUri = $env:CERTUM_OTP_URI
Remove-Item Env:CERTUM_OTP_URI,Env:CERTUM_USERNAME -ErrorAction SilentlyContinue
$proc = $null
try {
    if (Get-Process SimplySignDesktop -ErrorAction SilentlyContinue) { throw 'Unexpected existing SimplySign process.' }
    $proc = Start-Process -FilePath $env:GOODBUDDY_CERTUM_CLIENT -PassThru
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        Start-Sleep -Seconds 1
        $proc.Refresh()
        if ($proc.HasExited) { throw 'SimplySign exited.' }
    } until ($proc.MainWindowHandle -ne [IntPtr]::Zero -or [DateTime]::UtcNow -ge $deadline)
    $loginBinding = Get-SimplySignNativeLayout $proc -ReturnBinding
    Assert-SimplySignCurrentBinding $proc $loginBinding
    $loginBindingCheck = { Assert-SimplySignCurrentBinding $proc $loginBinding }
    # Only the local OTP generator inherits the activation URI, not the client.
    try {
        $env:CERTUM_OTP_URI = $activationUri
        $otp = & node (Join-Path $PSScriptRoot 'hosted-totp.cjs')
        if ($LASTEXITCODE -ne 0 -or $otp -notmatch '^\d{6}$|^\d{8}$') { throw 'OTP generation failed.' }
    } finally {
        Remove-Item Env:CERTUM_OTP_URI -ErrorAction SilentlyContinue
        $activationUri = $null
    }
    try {
        Invoke-CertumBoundedSequence -Binding $loginBinding -AssertCurrent $loginBindingCheck -First $username -Second $otp
    } catch {
        throw 'Native login sequence failed; no automatic retry.'
    }
    $otp = $null
    $username = $null
    $cert = $null
    for ($i=0; $i -lt 60; $i++) {
        $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object Thumbprint -eq $thumbprint | Select-Object -First 1
        if ($cert -and $cert.HasPrivateKey) { break }
        Start-Sleep -Seconds 2
    }
    if (-not $cert -or -not $cert.HasPrivateKey -or $cert.SerialNumber -ne $serial -or [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($cert.RawData)).Replace('-','') -ne $derHash) { throw 'Expected enterprise cloud certificate/private key unavailable.' }
    if ($cert.NotBefore -gt (Get-Date) -or $cert.NotAfter -lt (Get-Date) -or '1.3.6.1.5.5.7.3.3' -notin @($cert.EnhancedKeyUsageList | ForEach-Object {$_.ObjectId.Value})) { throw 'Certificate validity or code signing EKU mismatch.' }
    & $tool sign /fd SHA256 /s My /sha1 $thumbprint /tr http://time.certum.pl /td SHA256 /v $signed | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Enterprise SignTool operation failed.' }
    $hash = (Get-FileHash -LiteralPath $signed -Algorithm SHA256).Hash
    & (Join-Path $PSScriptRoot 'Verify-EnterpriseSignature.ps1') -FilePath $signed -ExpectedFileSha256 $hash -SignToolPath $tool
    if ($LASTEXITCODE -ne 0) { throw 'Independent verification failed.' }
    if ((Get-FileHash -LiteralPath $fixture -Algorithm SHA256).Hash -ne $before -or (& $signed) -ne '12345') { throw 'Smoke input changed or signed fixture failed.' }
    Write-Host 'Enterprise smoke sign and native verification passed.'
} finally {
    $otp = $null
    Remove-Item Env:CERTUM_OTP_URI,Env:CERTUM_USERNAME -ErrorAction SilentlyContinue
    $username = $null
    $activationUri = $null
    if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -ErrorAction SilentlyContinue }
}
