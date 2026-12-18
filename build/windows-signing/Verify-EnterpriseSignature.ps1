#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$FilePath,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedFileSha256,
    [ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedSignerSha256='E043B081601091935B53B2E157A4E1B302F97A3CD048CA38FD86DF587B668CFF',
    [ValidatePattern('^[a-fA-F0-9]+$')][string]$ExpectedSerial='49B0ABEE5382524644B302D86B4225EB',
    [string]$SignToolPath='C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe'
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
function Get-CertHash($cert) {
    $h=[System.Security.Cryptography.SHA256]::Create()
    try { [BitConverter]::ToString($h.ComputeHash($cert.RawData)).Replace('-','') }
    finally { $h.Dispose() }
}
function Test-PeRfc3161([string]$p) {
    Add-Type -AssemblyName System.Security
    $f=[IO.File]::OpenRead($p)
    $r=New-Object IO.BinaryReader($f)
    try {
        if ($r.ReadUInt16() -ne 0x5a4d) { throw 'Invalid DOS signature.' }
        $f.Position=0x3c
        $pe=[long]$r.ReadUInt32()
        if ($pe -gt $f.Length-24) { throw 'Invalid PE offset.' }
        $f.Position=$pe
        if ($r.ReadUInt32() -ne 0x4550) { throw 'Invalid PE signature.' }
        $f.Position=$pe+20
        $optionalSize=$r.ReadUInt16()
        $opt=$pe+24
        $f.Position=$opt
        $magic=$r.ReadUInt16()
        $dirOffset=if ($magic -eq 0x10b) {96} elseif ($magic -eq 0x20b) {112} else {throw 'Unsupported PE optional header.'}
        if ($optionalSize -lt $dirOffset+40) {throw 'PE security directory missing.'}
        $f.Position=$opt+$dirOffset-4
        if ($r.ReadUInt32() -lt 5) {throw 'PE security directory missing.'}
        $f.Position=$opt+$dirOffset+32
        $start=[long]$r.ReadUInt32()
        $size=[long]$r.ReadUInt32()
        if ($start -le 0 -or $size -lt 8 -or $start+$size -gt $f.Length -or $size -gt 16777216) {throw 'Invalid PE certificate table.'}
        $pos=$start
        $found=$false
        $count=0
        while ($pos+8 -le $start+$size) {
            $f.Position=$pos
            $n=[long]$r.ReadUInt32()
            $revision=$r.ReadUInt16()
            $kind=$r.ReadUInt16()
            if ($n -lt 8 -or $pos+$n -gt $start+$size) {throw 'Invalid WIN_CERTIFICATE length.'}
            if ($kind -eq 2 -and $revision -eq 0x200) {
                $count++
                $cms=New-Object System.Security.Cryptography.Pkcs.SignedCms
                $cms.Decode($r.ReadBytes([int]($n-8)))
                if ($cms.SignerInfos.Count -ne 1) {throw 'Unexpected primary signer count.'}
                $si=$cms.SignerInfos[0]
                if ($si.DigestAlgorithm.Value -ne '2.16.840.1.101.3.4.2.1') {throw 'Primary signer digest is not SHA-256.'}
                if ((Get-CertHash $si.Certificate) -ne $ExpectedSignerSha256) {throw 'Embedded signer identity mismatch.'}
                foreach ($a in $si.UnsignedAttributes) {
                    if ($a.Oid.Value -in @('1.3.6.1.4.1.311.3.3.1','1.2.840.113549.1.9.16.2.14')) {
                        foreach ($v in $a.Values) {
                            $ts=New-Object System.Security.Cryptography.Pkcs.SignedCms
                            $ts.Decode($v.RawData)
                            if ($ts.ContentInfo.ContentType.Value -eq '1.2.840.113549.1.9.16.1.4') {$found=$true}
                        }
                    }
                    if ($a.Oid.Value -eq '1.3.6.1.4.1.311.2.4.1') {throw 'Nested signature requires separate acceptance.'}
                }
            }
            $pos += [long]([Math]::Ceiling($n/8.0)*8)
        }
        if ($count -ne 1 -or -not $found) {throw 'Expected exactly one embedded signature with RFC3161 TSTInfo.'}
        return $true
    } finally {$r.Dispose();$f.Dispose()}
}
try {
    $item=Get-Item -LiteralPath $FilePath
    if ($item.PSIsContainer) {throw 'Expected a regular file.'}
    $p=$item.FullName
    if ($item.Extension -notin @('.exe','.dll','.sys','.msi','.cat')) {throw 'Unsupported extension.'}
    if ((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne $ExpectedFileSha256) {throw 'File hash mismatch.'}
    $tool=Get-AuthenticodeSignature -LiteralPath $SignToolPath
    if ($tool.Status -ne 'Valid' -or $tool.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false) -ne 'Microsoft Corporation') {throw 'Untrusted SignTool.'}
    $s=Get-AuthenticodeSignature -LiteralPath $p
    if ($s.Status -ne 'Valid' -or $s.SignatureType -ne 'Authenticode') {throw 'Expected valid embedded Authenticode.'}
    if ($null -eq $s.SignerCertificate -or (Get-CertHash $s.SignerCertificate) -ne $ExpectedSignerSha256 -or $s.SignerCertificate.SerialNumber -ne $ExpectedSerial) {throw 'Unexpected signer.'}
    if ($null -eq $s.TimeStamperCertificate) {throw 'Timestamp missing.'}
    & $SignToolPath verify /pa /all /v /tw $p | Out-Host
    if ($LASTEXITCODE -ne 0) {throw 'SignTool verification failed or warned.'}
    $rfc3161=$false
    if ($item.Extension -in @('.exe','.dll','.sys')) { $rfc3161=Test-PeRfc3161 $p }
    elseif ($item.Extension -eq '.msi') {
        $embedded=(& (Join-Path $PSScriptRoot 'Get-EmbeddedAuthenticodeCms.ps1') -FilePath $p | ConvertFrom-Json)
        if ($embedded.SignerCount -ne 1 -or @($embedded.Signers).Count -ne 1) {throw 'Unexpected MSI primary signer count.'}
        $si=$embedded.Signers[0]
        if ($si.SignerSha256 -ne $ExpectedSignerSha256 -or $si.Serial -ne $ExpectedSerial -or $si.Digest -ne '2.16.840.1.101.3.4.2.1' -or $si.Nested) {throw 'MSI embedded signer or digest mismatch.'}
        $rfc3161=(@($si.Timestamps | Where-Object {$_.Rfc3161 -eq $true}).Count -gt 0)
        if (-not $rfc3161) {throw 'MSI RFC3161 timestamp missing.'}
    }
    else {throw 'Native signature passed; RFC3161 type for this format requires an additional verifier.'}
    if ((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne $ExpectedFileSha256) {throw 'Verified file changed.'}
    [pscustomobject]@{Verified=$true;SignerSha256=(Get-CertHash $s.SignerCertificate);Serial=$s.SignerCertificate.SerialNumber;FileSha256=$ExpectedFileSha256;Rfc3161=$rfc3161} | ConvertTo-Json -Compress
    exit 0
} catch {
    Write-Error $_.Exception.Message -ErrorAction Continue
    exit 1
}
