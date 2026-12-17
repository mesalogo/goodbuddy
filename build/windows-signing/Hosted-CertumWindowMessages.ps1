# Shared bounded native message primitive. No automatic retries.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CertumWindowMessages {
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint flags, uint ms, out IntPtr result);
}
"@
