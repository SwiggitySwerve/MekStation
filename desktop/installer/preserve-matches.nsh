# Earlier versions saved multiplayer matches in
# <install folder>\resources\next-standalone\data and replays in
# simulation-reports beside it. An update runs the old version's uninstaller,
# which deletes the whole install folder before the new app ever starts, so the
# new installer copies both out first. The app adopts them from
# %APPDATA%\mekstation-desktop\pre-update-matches on its next launch
# (electron/main.matchStorage.ts and electron/main.replayStorage.ts).

# Lists the processes running from the folder in MEKSTATION_OLD_FOLDER. The
# folder travels in the environment, so an apostrophe in it needs no quoting.
!define OLD_APP_PROCESSES `$$ErrorActionPreference='Stop'; function old {Get-CimInstance Win32_Process | Where-Object {$$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$env:MEKSTATION_OLD_FOLDER,'OrdinalIgnoreCase')}};`
!define POWERSHELL `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command`

# Preserves the matches and replays of the install registered under ROOT_KEY,
# which is found the way electron-builder's uninstallOldVersion finds it.
!macro preserveMatchesOf ROOT_KEY
  ReadRegStr $matchesFolder ${ROOT_KEY} "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${if} $matchesFolder == ""
    ReadRegStr $R0 ${ROOT_KEY} "${UNINSTALL_REGISTRY_KEY}" UninstallString
    !ifdef UNINSTALL_REGISTRY_KEY_2
      ${if} $R0 == ""
        ReadRegStr $R0 ${ROOT_KEY} "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
      ${endIf}
    !endif
    Push $R0
    Call GetInQuotes
    Pop $R0
    ${if} $R0 != ""
      Push $R0
      Call GetFileParent
      Pop $matchesFolder
    ${endIf}
  ${endIf}
  ${if} $matchesFolder != ""
    Call preserveMatches
  ${endIf}
!macroend

# Stops the install if a step since the last check failed. Reading the NSIS
# error flag clears it, so it cannot be read twice for one failure.
!macro stopOnError
  ${if} ${Errors}
    Call stopInstall
  ${endIf}
!macroend

# electron-builder expands this before its own install section, so the section
# below runs right before the one that removes the old version: after the
# wizard's pages, and also in silent and elevated installs.
!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Var matchesFolder
    Var matchesSource
    Var replaysSource
    Var matchesTarget
    Var matchesSuffix
    Var matchesLock

    # Closes MekStation if it runs from the old folder. electron-builder's own
    # check looks only in the new folder and is skipped when elevated.
    Function closeOldApp
      System::Call 'kernel32::SetEnvironmentVariable(t "MEKSTATION_OLD_FOLDER", t "$matchesFolder\")'
      nsExec::Exec `${POWERSHELL} "${OLD_APP_PROCESSES} if (@(old).Count) {exit 10}"`
      Pop $R0
      StrCpy $R1 "powershell"
      ${if} $R0 != 0
      ${andIf} $R0 != 10
        # PowerShell is blocked: look for the program name, in any folder.
        StrCpy $R1 "taskkill"
        nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /NH | "$SYSDIR\find.exe" /I "${APP_EXECUTABLE_FILENAME}"`
        Pop $R0
        ${if} $R0 == 0
          StrCpy $R0 10
        ${endIf}
      ${endIf}
      ${if} $R0 != 10
        Return
      ${endIf}

      ${if} ${isUpdated}
        # The app started this update and is already closing.
        Sleep 3000
      ${else}
        MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK +2
        Quit
      ${endIf}
      ${if} $R1 == "powershell"
        nsExec::Exec `${POWERSHELL} "${OLD_APP_PROCESSES} for ($$i=0; $$i -lt 20 -and @(old).Count; $$i++) {old | ForEach-Object {Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue}; Start-Sleep -Milliseconds 500}"`
      ${else}
        nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
      ${endIf}
      Pop $R0
    FunctionEnd

    # Copies the database, -wal, -shm and the replays out of $matchesFolder. The
    # newest copy gets the name the app reads; older copies are renamed and kept.
    # If anything fails, the install stops with the old version still in place.
    Function preserveMatches
      Call closeOldApp
      StrCpy $matchesSource "$matchesFolder\resources\next-standalone\data"
      StrCpy $replaysSource "$matchesFolder\resources\next-standalone\simulation-reports"
      ${ifNot} ${FileExists} "$matchesSource\multiplayer-matches.db"
      ${andIfNot} ${FileExists} "$replaysSource\*.*"
        Return
      ${endIf}

      # Fails while any program has the database open for writing, however that
      # program was started, and keeps others from opening it during the copy.
      StrCpy $R1 0
      ${doWhile} ${FileExists} "$matchesSource\multiplayer-matches.db"
        ClearErrors
        FileOpen $matchesLock "$matchesSource\multiplayer-matches.db" r
        ${ifNot} ${Errors}
          ${exitDo}
        ${endIf}
        ${if} $R1 >= 10
          Call stopInstall
        ${endIf}
        IntOp $R1 $R1 + 1
        Sleep 500
      ${loop}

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
      !insertmacro stopOnError
      ${if} ${FileExists} "$matchesSource\multiplayer-matches.db"
        CopyFiles /SILENT "$matchesSource\multiplayer-matches.db*" "$matchesTarget.partial"
        !insertmacro stopOnError
      ${endIf}
      ${if} ${FileExists} "$replaysSource\*.*"
        CopyFiles /SILENT "$replaysSource" "$matchesTarget.partial"
        !insertmacro stopOnError
      ${endIf}
      ${if} ${FileExists} "$matchesTarget\*.*"
        Rename "$matchesTarget" "$matchesTarget-$matchesSuffix"
      ${endIf}
      Rename "$matchesTarget.partial" "$matchesTarget"
      !insertmacro stopOnError
      ${if} ${FileExists} "$matchesSource\multiplayer-matches.db"
        FileClose $matchesLock
      ${endIf}

      ${if} $installMode == "all"
        SetShellVarContext all
      ${endIf}
    FunctionEnd

    # Without /SD the message also shows in a silent install. An update that
    # MekStation started needs that; other silent installs have the exit code.
    Function stopInstall
      StrCpy $R0 "MekStation could not copy your saved multiplayer matches and replays out of the old version, so it was not updated.$\r$\n$\r$\nThey are still in:$\r$\n$matchesFolder\resources\next-standalone$\r$\n$\r$\nClose MekStation, make sure the disk has free space, and try again. Do not uninstall MekStation first: uninstalling deletes what was not copied."
      ${if} ${isUpdated}
        MessageBox MB_OK|MB_ICONSTOP|MB_TOPMOST|MB_SETFOREGROUND "$R0"
      ${else}
        MessageBox MB_OK|MB_ICONSTOP "$R0" /SD IDOK
      ${endIf}
      SetErrorLevel 2
      Quit
    FunctionEnd

    # Covers the installs this run removes: the user's own, and the all-users
    # one when installing for all users. electron-builder's section switches a
    # silent run to that mode when an all-users install exists, which is after
    # this section. The user's own goes last, so it gets the name the app reads.
    Section "-preserve matches"
      ${if} ${Silent}
      ${andIf} $hasPerMachineInstallation == "1"
      ${orIf} $installMode == "all"
        !insertmacro preserveMatchesOf HKLM
      ${endIf}
      !insertmacro preserveMatchesOf HKCU
    SectionEnd
  !endif
!macroend

# Updates keep verified models and partial downloads. Never remove the player's
# Roaming profile or the Local AppData parent, which can hold other files.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\${APP_PACKAGE_NAME}\miniature-pack"
    Delete "$LOCALAPPDATA\${APP_PACKAGE_NAME}\miniature-pack.paused"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend
