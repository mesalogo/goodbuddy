$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Hosted-CertumLoginControls.ps1')
$plain = [pscustomobject]@{Kind='Edit';Masked=$false;Style=0x560100C0;Caption=''}
$masked = [pscustomobject]@{Kind='Edit';Masked=$true;Style=0x560100E0;Caption=''}
$ok = [pscustomobject]@{Kind='Button';Masked=$false;Style=0x5601000B;Caption='&Ok'}
$cancel = [pscustomobject]@{Kind='Button';Masked=$false;Style=0x5601000B;Caption='&Cancel'}
Assert-SimplySignNativeLayout @($plain,$masked,$ok,$cancel)
Assert-SimplySignNativeLayout @($cancel,$masked,$ok,$plain)
function Assert-Rejected($Layout) {
    $rejected = $false
    try { Assert-SimplySignNativeLayout $Layout } catch { $rejected = $true }
    if (-not $rejected) { throw 'Unexpected acceptance of invalid layout' }
}
Assert-Rejected @($plain,$masked,$ok)
Assert-Rejected @($plain,$masked,$ok,$ok)
Assert-Rejected @($plain,$plain,$ok,$cancel)
Assert-Rejected @($plain,$masked,$ok,$cancel,$plain)
$wrong = [pscustomobject]@{Kind='Button';Masked=$false;Style=0x5601000B;Caption='Submit'}
Assert-Rejected @($plain,$masked,$wrong,$cancel)
Write-Host 'PASS: 2 valid layouts and 5 rejected layouts'
