#Requires -Version 5.1
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$FilePath)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName System.Security
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.ComponentModel;
public static class AuthenticodeEmbeddedCms {
    [DllImport("crypt32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool CryptQueryObject(uint objectType, string file, uint contentFlags, uint formatFlags, uint flags, out uint encoding, out uint contentType, out uint formatType, out IntPtr store, out IntPtr message, IntPtr context);
    [DllImport("crypt32.dll", SetLastError=true)]
    static extern bool CryptMsgGetParam(IntPtr msg, uint type, uint index, [Out] byte[] data, ref uint size);
    [DllImport("crypt32.dll")] static extern bool CryptMsgClose(IntPtr msg);
    [DllImport("crypt32.dll")] static extern bool CertCloseStore(IntPtr store, uint flags);
    public static byte[] Read(string path) {
        uint encoding, contentType, formatType;
        IntPtr store=IntPtr.Zero, msg=IntPtr.Zero;
        try {
            if (!CryptQueryObject(1, path, 1u<<10, 1u<<1, 0, out encoding, out contentType, out formatType, out store, out msg, IntPtr.Zero))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            if (contentType!=10 || msg==IntPtr.Zero) throw new InvalidOperationException("Expected embedded PKCS7.");
            uint size=0;
            if (!CryptMsgGetParam(msg,29,0,null,ref size)) throw new Win32Exception(Marshal.GetLastWin32Error());
            if (size==0 || size>16777216) throw new InvalidOperationException("Unexpected CMS size.");
            byte[] bytes=new byte[size];
            if (!CryptMsgGetParam(msg,29,0,bytes,ref size)) throw new Win32Exception(Marshal.GetLastWin32Error());
            Array.Resize(ref bytes,(int)size);
            return bytes;
        } finally {
            if (msg!=IntPtr.Zero) CryptMsgClose(msg);
            if (store!=IntPtr.Zero) CertCloseStore(store,0);
        }
    }
}
'@
$p=(Get-Item -LiteralPath $FilePath).FullName
$cms=New-Object Security.Cryptography.Pkcs.SignedCms
$cms.Decode([AuthenticodeEmbeddedCms]::Read($p))
$sha=[Security.Cryptography.SHA256]::Create()
try {
    $signers=@(foreach ($si in $cms.SignerInfos) {
        $timestamps=@(foreach ($a in $si.UnsignedAttributes) {
            if ($a.Oid.Value -in @('1.3.6.1.4.1.311.3.3.1','1.2.840.113549.1.9.16.2.14')) {
                foreach ($v in $a.Values) {
                    $ts=New-Object Security.Cryptography.Pkcs.SignedCms
                    $ts.Decode($v.RawData)
                    [pscustomobject]@{Attribute=$a.Oid.Value;ContentType=$ts.ContentInfo.ContentType.Value;Rfc3161=($ts.ContentInfo.ContentType.Value -eq '1.2.840.113549.1.9.16.1.4')}
                }
            }
        })
        [pscustomobject]@{Serial=$si.Certificate.SerialNumber;SignerSha256=[BitConverter]::ToString($sha.ComputeHash($si.Certificate.RawData)).Replace('-','');Digest=$si.DigestAlgorithm.Value;Nested=(@($si.UnsignedAttributes | Where-Object {$_.Oid.Value -eq '1.3.6.1.4.1.311.2.4.1'}).Count -gt 0);Timestamps=$timestamps}
    })
    [pscustomobject]@{SignerCount=$cms.SignerInfos.Count;Signers=$signers} | ConvertTo-Json -Depth 6 -Compress
} finally { $sha.Dispose() }
