# Shared bounded native message primitive. No automatic retries.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CertumWindowMessages {
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint flags, uint ms, out IntPtr result);
}
"@

# Shared bounded operation for synthetic tests; callers must supply a fresh
# structural ownership check. Never retry an uncertain message delivery.
function Invoke-CertumBoundedWindowMessage {
    param(
        [Parameter(Mandatory)][IntPtr]$Root,
        [Parameter(Mandatory)][IntPtr]$Target,
        [Parameter(Mandatory)][uint32]$OwnerId,
        [Parameter(Mandatory)][ValidateSet('Text','Submit')][string]$Operation,
        [string]$Text
    )
    if (-not [CertumNativeLayout]::IsOwnedChild($Root,$Target,$OwnerId)) {
        throw 'Window message target ownership check failed.'
    }
    $result = [IntPtr]::Zero
    if ($Operation -eq 'Text') {
        $sent = [CertumWindowMessages]::SendMessageTimeout($Target,0x000C,[IntPtr]::Zero,$Text,2,2000,[ref]$result)
        if ($sent -eq [IntPtr]::Zero -or $result -eq [IntPtr]::Zero) { throw 'Bounded text operation failed.' }
    } else {
        $sent = [CertumWindowMessages]::SendMessageTimeout($Target,0x00F5,[IntPtr]::Zero,$null,2,2000,[ref]$result)
        if ($sent -eq [IntPtr]::Zero) { throw 'Bounded submit operation failed.' }
    }
}

# Sequence shared with the isolated public fixture. The caller supplies
# a complete binding assertion, executed before each individual operation.
function Invoke-CertumBoundedSequence {
    param($Binding, [scriptblock]$AssertCurrent, [string]$First, [string]$Second)
    if ($null -eq $AssertCurrent -or [string]::IsNullOrEmpty($First) -or [string]::IsNullOrEmpty($Second)) {
        throw 'Incomplete operation sequence.'
    }
    & $AssertCurrent
    Invoke-CertumBoundedWindowMessage -Root $Binding.Root -Target $Binding.Plain -OwnerId $Binding.ProcessId -Operation Text -Text $First
    & $AssertCurrent
    Invoke-CertumBoundedWindowMessage -Root $Binding.Root -Target $Binding.Masked -OwnerId $Binding.ProcessId -Operation Text -Text $Second
    & $AssertCurrent
    Invoke-CertumBoundedWindowMessage -Root $Binding.Root -Target $Binding.Submit -OwnerId $Binding.ProcessId -Operation Submit
}
