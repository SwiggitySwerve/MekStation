# Earlier versions saved multiplayer matches in
# <install folder>\resources\next-standalone\data. An update runs the old
# version's uninstaller, which deletes the whole install folder before the new
# app ever starts, so the new installer copies the matches out first. The app
# adopts them from %APPDATA%\mekstation-desktop\pre-update-matches on its next
# launch (electron/main.matchStorage.ts).

# electron-builder includes these only when customCheckAppRunning is not defined.
!include "getProcessInfo.nsh"
Var pid

!ifndef BUILD_UNINSTALLER
  Var matchesSource
  Var matchesCopied
  Var matchesTarget
  Var matchesSuffix
!endif

# Copies the database, -wal and -shm of the install registered under ROOT_KEY.
# The newest copy gets the name the app reads: a cancelled install leaves a copy
# that is out of date by the next attempt. Older copies are renamed and kept. If
# anything fails, the install stops with the old version still in place.
!macro preserveMatchesOf ROOT_KEY
  ReadRegStr $matchesSource ${ROOT_KEY} "${INSTALL_REGISTRY_KEY}" InstallLocation
  StrCpy $matchesSource "$matchesSource\resources\next-standalone\data"
  ${if} ${FileExists} "$matchesSource\multiplayer-matches.db"
  ${andIf} $matchesSource != $matchesCopied
    # Electron always uses per-user app data.
    SetShellVarContext current
    StrCpy $matchesTarget "$APPDATA\${APP_PACKAGE_NAME}\pre-update-matches"
    StrCpy $matchesSuffix 1
    ${while} ${FileExists} "$matchesTarget-$matchesSuffix\*.*"
      IntOp $matchesSuffix $matchesSuffix + 1
    ${endWhile}

    RMDir /r "$matchesTarget.partial"
    ClearErrors
    CreateDirectory "$matchesTarget.partial"
    ${ifNot} ${Errors}
      CopyFiles /SILENT "$matchesSource\multiplayer-matches.db*" "$matchesTarget.partial"
    ${endIf}
    ${ifNot} ${Errors}
    ${andIf} ${FileExists} "$matchesTarget\*.*"
      Rename "$matchesTarget" "$matchesTarget-$matchesSuffix"
    ${endIf}
    ${ifNot} ${Errors}
      Rename "$matchesTarget.partial" "$matchesTarget"
    ${endIf}
    ${if} ${Errors}
      MessageBox MB_OK|MB_ICONSTOP "MekStation could not copy your saved multiplayer matches out of the old version, so nothing was changed. Free some disk space, close MekStation and try again.$\r$\n$\r$\n$matchesSource" /SD IDOK
      SetErrorLevel 2
      Quit
    ${endIf}
    StrCpy $matchesCopied $matchesSource

    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend

# Covers the installs this run removes: the all-users one only when installing
# for all users. The user's own goes last, so it gets the name the app reads.
!macro preserveMatches
  ${if} $installMode == "all"
    !insertmacro preserveMatchesOf HKLM
  ${endIf}
  !insertmacro preserveMatchesOf HKCU
!macroend

# Runs after the old app has closed and before its uninstaller starts.
!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
  !ifndef BUILD_UNINSTALLER
    !insertmacro preserveMatches
  !endif
!macroend

# An elevated install skips the check above. It is always for all users, though
# the install mode may not be set yet.
!macro customInit
  ${if} ${UAC_IsInnerInstance}
    !insertmacro preserveMatchesOf HKLM
    !insertmacro preserveMatchesOf HKCU
  ${endIf}
!macroend
