!define LUDRA_SETUP "${__FILEDIR__}\..\target\release\ludra-setup.exe"
!define LUDRA_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Ludra"
!define MUI_CUSTOMFUNCTION_GUIINIT LudraInstaller

!if /FileExists "${LUDRA_SETUP}"
  ReserveFile "${LUDRA_SETUP}"

  Function LudraUpdate
    CreateDirectory "$TEMP\ludra-setup"
    SetOutPath "$TEMP\ludra-setup"
    SetOverwrite try
    File "${LUDRA_SETUP}"
    SetOverwrite on
    SetOutPath "$TEMP"
    ${If} ${FileExists} "$TEMP\ludra-setup\ludra-setup.exe"
      ClearErrors
      Exec '"$TEMP\ludra-setup\ludra-setup.exe" --update "$EXEPATH"'
      ${IfNot} ${Errors}
        Quit
      ${EndIf}
    ${EndIf}
    ClearErrors
    Exec '"$EXEPATH" /S $R0'
    ${IfNot} ${Errors}
      Quit
    ${EndIf}
  FunctionEnd
!else
  !warning "ludra-setup.exe was not built, so updates open the default NSIS window"
!endif

Function LudraInstaller
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    !if /FileExists "${LUDRA_SETUP}"
      Call LudraUpdate
    !endif
    Return
  ${EndIf}
  ReadRegStr $R1 HKCU "${LUDRA_UNINSTALL_KEY}" "UninstallString"
  ${If} $R1 != ""
    StrCpy $R2 $R1 "" -8
    ${If} $R2 != " /NATIVE"
      WriteRegStr HKCU "${LUDRA_UNINSTALL_KEY}" "UninstallString" "$R1 /NATIVE"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function .onGUIEnd
  ReadRegStr $R1 HKCU "${LUDRA_UNINSTALL_KEY}" "UninstallString"
  StrCpy $R2 $R1 "" -8
  ${If} $R2 == " /NATIVE"
    StrCpy $R1 $R1 -8
    WriteRegStr HKCU "${LUDRA_UNINSTALL_KEY}" "UninstallString" $R1
  ${EndIf}
FunctionEnd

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
