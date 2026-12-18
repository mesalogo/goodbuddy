# UI Automation probe for a dedicated ephemeral Windows runner.
# A missing or ambiguous control is a preflight failure, not permission to type blindly.
function Get-SimplySignLogin([Diagnostics.Process]$Process) {
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes
    for ($i=0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        $Process.Refresh()
        if ($Process.HasExited) { throw 'SimplySign exited.' }
        if ($Process.MainWindowHandle -eq [IntPtr]::Zero -or $Process.MainWindowTitle -notmatch '^SimplySign Desktop') { continue }
        $root = [Windows.Automation.AutomationElement]::FromHandle($Process.MainWindowHandle)
        if ($root.Current.ProcessId -ne $Process.Id) { throw 'Unexpected login window owner.' }
        $editCondition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
        $buttonCondition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)
        $edits = @($root.FindAll([Windows.Automation.TreeScope]::Descendants,$editCondition) | Where-Object { $_.Current.IsEnabled -and -not $_.Current.IsOffscreen })
        $buttons = @($root.FindAll([Windows.Automation.TreeScope]::Descendants,$buttonCondition) | Where-Object { $_.Current.IsEnabled -and -not $_.Current.IsOffscreen -and $_.Current.Name -match '^(OK|Connect|Log in|Login|Sign in|Enter OTP)$' })
        if ($edits.Count -ne 2 -or $buttons.Count -ne 1) { continue }
        $user = @($edits | Where-Object { -not $_.Current.IsPassword })
        $password = @($edits | Where-Object { $_.Current.IsPassword })
        if ($user.Count -ne 1 -or $password.Count -ne 1) { continue }
        foreach ($control in @($user[0],$password[0],$buttons[0])) {
            if ($control.Current.ProcessId -ne $Process.Id) { throw 'Unexpected login control owner.' }
        }
        try {
            $userValue = $user[0].GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
            $passwordValue = $password[0].GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
            $submit = $buttons[0].GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
            if ($userValue.Current.IsReadOnly -or $passwordValue.Current.IsReadOnly) { throw 'Login input is read-only.' }
            return [pscustomobject]@{User=$userValue;Password=$passwordValue;Submit=$submit}
        } catch { throw 'SimplySign login controls lack the required UI Automation patterns.' }
    }
    # No credentials have been supplied in this preflight. Report only structural UI metadata.
    $Process.Refresh()
    Write-Host ("Login probe: process={0}; session={1}; mainWindow={2}" -f $Process.ProcessName,$Process.SessionId,$Process.MainWindowHandle)
    $desktop = [Windows.Automation.AutomationElement]::RootElement
    $owner = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty,$Process.Id)
    $windows = $desktop.FindAll([Windows.Automation.TreeScope]::Children,$owner)
    foreach ($window in $windows) {
        Write-Host ("Owned window: title={0}; class={1}" -f $window.Current.Name,$window.Current.ClassName)
        $children = $window.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
        foreach ($child in ($children | Select-Object -First 80)) {
            $c = $child.Current
            # Do not read ValuePattern values, text contents, or edit control names.
            $name = if ($c.ControlType -eq [Windows.Automation.ControlType]::Button) { $c.Name } else { '' }
            Write-Host ("Control: type={0}; class={1}; id={2}; button={3}; enabled={4}; offscreen={5}; password={6}" -f $c.ControlType.ProgrammaticName,$c.ClassName,$c.AutomationId,$name,$c.IsEnabled,$c.IsOffscreen,$c.IsPassword)
        }
    }
    throw 'Could not identify an unambiguous SimplySign login dialog. No credentials submitted.'
}

# Native structural probe only. Never reads edit text or sends window messages.
function Get-SimplySignNativeLayout([Diagnostics.Process]$Process, [switch]$ReturnBinding) {
    Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class CertumNativeLayout {
    private delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr h, EnumProc f, IntPtr l);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr h, StringBuilder b, int n);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr h, StringBuilder b, int n);
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr h, int n);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] private static extern bool IsChild(IntPtr parent, IntPtr child);
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr h);
    public static bool IsOwnedChild(IntPtr root, IntPtr child, uint pid) {
        uint rootOwner, childOwner;
        if(root==IntPtr.Zero || child==IntPtr.Zero || root==child || !IsWindow(root) || !IsWindow(child)) return false;
        GetWindowThreadProcessId(root,out rootOwner);
        GetWindowThreadProcessId(child,out childOwner);
        return rootOwner==pid && childOwner==pid && IsChild(root,child) && IsWindowVisible(child) && IsWindowEnabled(child);
    }
    public class Control {
        public string Kind, Caption;
        public bool Masked;
        public int Style;
        public IntPtr Handle;
    }
    public static Control[] Inspect(IntPtr root, uint pid) {
        uint owner; GetWindowThreadProcessId(root,out owner);
        if(root==IntPtr.Zero || owner!=pid) throw new InvalidOperationException("Unexpected window owner");
        var result=new List<Control>();
        EnumChildWindows(root,delegate(IntPtr h,IntPtr l) {
            uint p; GetWindowThreadProcessId(h,out p);
            if(p!=pid || !IsOwnedChild(root,h,pid)) return true;
            var b=new StringBuilder(256); GetClassName(h,b,b.Capacity);
            string c=b.ToString();
            bool edit=c.StartsWith("WindowsForms10.EDIT.",StringComparison.OrdinalIgnoreCase);
            bool button=c.StartsWith("WindowsForms10.BUTTON.",StringComparison.OrdinalIgnoreCase);
            if(!edit && !button) return true;
            int style=GetWindowLong(h,-16);
            b.Clear(); if(button) GetWindowText(h,b,b.Capacity);
            result.Add(new Control {Kind=edit?"Edit":"Button",Caption=button?b.ToString():"",Masked=edit && (style&0x20)!=0,Style=style,Handle=h});
            return true;
        },IntPtr.Zero);
        return result.ToArray();
    }
}
"@
    $Process.Refresh()
    if ($Process.HasExited -or $Process.MainWindowTitle -ne 'SimplySign Desktop') { throw 'Unexpected native login window.' }
    $root = $Process.MainWindowHandle
    $layout = @([CertumNativeLayout]::Inspect($root,[uint32]$Process.Id))
    foreach ($item in $layout) {
        Write-Host ("Native control: kind={0}; caption={1}; masked={2}; style=0x{3:X8}" -f $item.Kind,$item.Caption,$item.Masked,$item.Style)
    }
    Assert-SimplySignNativeLayout $layout
    $Process.Refresh()
    if ($Process.HasExited -or $Process.MainWindowHandle -ne $root -or $Process.MainWindowTitle -cne 'SimplySign Desktop') { throw 'Native login window changed.' }
    if (@($layout | ForEach-Object { $_.Handle } | Select-Object -Unique).Count -ne 4) { throw 'Native control handles are not distinct.' }
    foreach ($item in $layout) {
        if (-not [CertumNativeLayout]::IsOwnedChild($root,$item.Handle,[uint32]$Process.Id)) { throw 'Native control ownership changed.' }
    }
    $confirmed = @([CertumNativeLayout]::Inspect($root,[uint32]$Process.Id))
    Assert-SimplySignNativeLayout $confirmed
    foreach ($item in $layout) {
        $same = @($confirmed | Where-Object { $_.Handle -eq $item.Handle -and $_.Kind -ceq $item.Kind -and $_.Caption -ceq $item.Caption -and $_.Style -eq $item.Style -and $_.Masked -eq $item.Masked })
        if ($same.Count -ne 1) { throw 'Native login control layout changed.' }
    }
    $Process.Refresh()
    if ($Process.HasExited -or $Process.MainWindowHandle -ne $root -or $Process.MainWindowTitle -cne 'SimplySign Desktop') { throw 'Native login window changed.' }
    Write-Host 'Native login layout identified; no input or submission performed.'
    if ($ReturnBinding) {
        return [pscustomobject]@{
            ProcessId = $Process.Id
            SessionId = $Process.SessionId
            Root = $root
            Plain = @($confirmed | Where-Object { $_.Kind -eq 'Edit' -and -not $_.Masked })[0].Handle
            Masked = @($confirmed | Where-Object { $_.Kind -eq 'Edit' -and $_.Masked })[0].Handle
            Submit = @($confirmed | Where-Object { $_.Kind -eq 'Button' -and $_.Caption -ceq '&Ok' })[0].Handle
            Cancel = @($confirmed | Where-Object { $_.Kind -eq 'Button' -and $_.Caption -ceq '&Cancel' })[0].Handle
        }
    }
}

# Pure structural validation, shared by the native probe and synthetic tests.
function Assert-SimplySignNativeLayout($Layout) {
    $edits = @($Layout | Where-Object Kind -eq 'Edit')
    $buttons = @($Layout | Where-Object Kind -eq 'Button')
    $masked = @($edits | Where-Object { $_.Masked -and $_.Style -eq 0x560100E0 })
    $plain = @($edits | Where-Object { -not $_.Masked -and $_.Style -eq 0x560100C0 })
    $ok = @($buttons | Where-Object { $_.Caption -ceq '&Ok' -and $_.Style -eq 0x5601000B })
    $cancel = @($buttons | Where-Object { $_.Caption -ceq '&Cancel' -and $_.Style -eq 0x5601000B })
    if ($Layout.Count -ne 4 -or $edits.Count -ne 2 -or $buttons.Count -ne 2 -or $masked.Count -ne 1 -or $plain.Count -ne 1 -or $ok.Count -ne 1 -or $cancel.Count -ne 1) {
        throw 'Native login layout is ambiguous or differs from verified client.'
    }
}

# Revalidate the complete binding without reading or changing edit contents.
function Assert-SimplySignCurrentBinding([Diagnostics.Process]$Process, $Binding) {
    $current = Get-SimplySignNativeLayout $Process -ReturnBinding
    if ($current.SessionId -eq 0 -or $current.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId) {
        throw 'Native binding session mismatch.'
    }
    foreach ($field in @('ProcessId','SessionId','Root','Plain','Masked','Submit','Cancel')) {
        if ($null -eq $Binding.$field -or $Binding.$field -ne $current.$field) {
            throw 'Native binding identity or layout changed.'
        }
    }
}
