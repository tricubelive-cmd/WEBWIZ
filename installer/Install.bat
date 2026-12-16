@echo off
net session >nul 2>&1
if errorlevel 1 (
  echo Please right-click Install.bat and choose "Run as administrator".
  pause
  exit /b 1
)
set DEST=C:\WebWiz
echo Installing WebWiz to %DEST% ...
mkdir "%DEST%\cam" 2>nul
mkdir "C:\ProgramData\WebWiz" 2>nul
copy /y "%~dp0cam\*" "%DEST%\cam\" >nul
xcopy /e /i /y "%~dp0app" "%DEST%\app" >nul
icacls "%DEST%" /grant *S-1-1-0:(OI)(CI)RX /T >nul
icacls "%DEST%\cam" /grant *S-1-15-2-1:(OI)(CI)RX >nul
icacls "C:\ProgramData\WebWiz" /grant *S-1-1-0:(OI)(CI)F >nul
regsvr32 /s "%DEST%\cam\WebWizCamSource.dll"
if errorlevel 1 (
  echo Could not register the camera driver.
  pause
  exit /b 1
)
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('CommonDesktopDirectory')+'\WebWiz.lnk'); $s.TargetPath='C:\WebWiz\app\WebWiz.exe'; $s.WorkingDirectory='C:\WebWiz\app'; $s.IconLocation='C:\WebWiz\app\resources\app\icon.ico'; $s.Save()"
echo.
echo Done. Open WebWiz from the desktop shortcut.
pause
