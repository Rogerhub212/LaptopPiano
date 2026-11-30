; Windows installer for LaptopPiano. Build with:
;   makensis /NOCD -DVERSION=0.2.0 <absolute path to this file>
; Paths are relative to this file, so it works from any working directory.
; The file is UTF-8 with a BOM so Windows makensis does not read it as ANSI.
; Installs for the current user only (no admin prompt) into %LOCALAPPDATA%\Programs.

Unicode true
!include "MUI2.nsh"

!define APPNAME "LaptopPiano"
!define DISPLAYNAME "LaptopPiano 键盘钢琴"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}"
!ifndef VERSION
  !define VERSION "0.2.0"
!endif
!ifndef EXE
  !define EXE "${__FILEDIR__}\..\target\release\laptoppiano.exe"
!endif
!ifndef OUTFILE
  !define OUTFILE "${__FILEDIR__}\..\target\LaptopPiano-${VERSION}-setup.exe"
!endif

Name "${DISPLAYNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
InstallDirRegKey HKCU "Software\${APPNAME}" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ICON "${__FILEDIR__}\..\assets\icon.ico"
!define MUI_UNICON "${__FILEDIR__}\..\assets\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\LaptopPiano.exe"
!define MUI_FINISHPAGE_RUN_TEXT "现在打开 LaptopPiano"

!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Section "LaptopPiano"
  SetOutPath "$INSTDIR"
  File "/oname=LaptopPiano.exe" "${EXE}"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateShortcut "$SMPROGRAMS\${DISPLAYNAME}.lnk" "$INSTDIR\LaptopPiano.exe"
  CreateShortcut "$DESKTOP\${DISPLAYNAME}.lnk" "$INSTDIR\LaptopPiano.exe"

  ; Offer LaptopPiano in "Open with" for .mid files (does not take over the default player).
  WriteRegStr HKCU "Software\Classes\Applications\LaptopPiano.exe\shell\open\command" "" '"$INSTDIR\LaptopPiano.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\LaptopPiano.exe" "FriendlyAppName" "${DISPLAYNAME}"
  WriteRegStr HKCU "Software\Classes\.mid\OpenWithList\LaptopPiano.exe" "" ""
  WriteRegStr HKCU "Software\Classes\.midi\OpenWithList\LaptopPiano.exe" "" ""

  WriteRegStr HKCU "Software\${APPNAME}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${DISPLAYNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "LaptopPiano"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\LaptopPiano.exe"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$INSTDIR\LaptopPiano.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${DISPLAYNAME}.lnk"
  Delete "$DESKTOP\${DISPLAYNAME}.lnk"
  DeleteRegKey HKCU "Software\Classes\Applications\LaptopPiano.exe"
  DeleteRegKey HKCU "Software\Classes\.mid\OpenWithList\LaptopPiano.exe"
  DeleteRegKey HKCU "Software\Classes\.midi\OpenWithList\LaptopPiano.exe"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\${APPNAME}"
  ; The song library in %APPDATA%\LaptopPiano is kept on purpose.
SectionEnd
