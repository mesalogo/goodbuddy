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
    throw 'Could not identify an unambiguous SimplySign login dialog. No credentials submitted.'
}
