; Custom steps for the NSIS installer (nsis.include in electron-builder-config.js)

!include "${BUILD_RESOURCES_DIR}\win\msvc-redist.nsh"
!include WinMessages.nsh

; Puts resources\bin on PATH so `bks` runs from any terminal, like VS Code's
; "Add to PATH". The edit runs in PowerShell because NSIS strings have a fixed
; length cap, which would cut a long PATH short when written back.
!macro bksSetPathVars
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("BKS_BIN_DIR", "$INSTDIR\resources\bin").r0'
  ${if} $installMode == "all"
    System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("BKS_PATH_KEY", "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment").r0'
  ${else}
    System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("BKS_PATH_KEY", "HKCU:\Environment").r0'
  ${endIf}
!macroend

!macro customInstall
  !insertmacro bksSetPathVars
  nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$p = (Get-Item -LiteralPath $$env:BKS_PATH_KEY).GetValue('Path', '', 'DoNotExpandEnvironmentNames'); $$parts = @($$p -split ';' | Where-Object { $$_ -and $$_ -ne $$env:BKS_BIN_DIR }) + $$env:BKS_BIN_DIR; New-ItemProperty -LiteralPath $$env:BKS_PATH_KEY -Name Path -PropertyType ExpandString -Value ($$parts -join ';') -Force | Out-Null"`
  Pop $0
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
!macroend

!macro customUnInstall
  ; An update runs the old uninstaller first, and the new install adds it back
  ${ifNot} ${isUpdated}
    !insertmacro bksSetPathVars
    nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$p = (Get-Item -LiteralPath $$env:BKS_PATH_KEY).GetValue('Path', '', 'DoNotExpandEnvironmentNames'); $$parts = @($$p -split ';' | Where-Object { $$_ -and $$_ -ne $$env:BKS_BIN_DIR }); New-ItemProperty -LiteralPath $$env:BKS_PATH_KEY -Name Path -PropertyType ExpandString -Value ($$parts -join ';') -Force | Out-Null"`
    Pop $0
    SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
  ${endIf}
!macroend
