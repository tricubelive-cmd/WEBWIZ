@echo off
net session >nul 2>&1
if errorlevel 1 (
  echo Please right-click Uninstall.bat and choose "Run as administrator".
  pause
  exit /b 1
)
taskkill /f /im WebWiz.exe >nul 2>&1
taskkill /f /im WebWizCam.exe >nul 2>&1
regsvr32 /u /s "C:\WebWiz\cam\WebWizCamSource.dll"
del "%PUBLIC%\Desktop\WebWiz.lnk" >nul 2>&1
rmdir /s /q "C:\WebWiz"
rmdir /s /q "C:\ProgramData\WebWiz"
echo WebWiz removed.
pause
