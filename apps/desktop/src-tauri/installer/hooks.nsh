!define MUI_CUSTOMFUNCTION_UNGUIINIT un.LudraUninstaller

Function un.LudraUninstaller
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    Return
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/P" $R1
  ${IfNot} ${Errors}
    Return
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/NATIVE" $R1
  ${IfNot} ${Errors}
    Return
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\ludra-setup.exe"
    Exec '"$INSTDIR\ludra-setup.exe" --uninstall'
    Quit
  ${EndIf}
FunctionEnd

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    RmDir /r "$INSTDIR\obs"
    RmDir "$INSTDIR"
  ${EndIf}
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    SetShellVarContext current
    RmDir /r "$LOCALAPPDATA\${PRODUCTNAME}\data"
    RmDir "$LOCALAPPDATA\${PRODUCTNAME}"
    nsExec::Exec 'cmdkey /delete:app.ludra.desktop/session'
    Pop $0
  ${EndIf}
!macroend
