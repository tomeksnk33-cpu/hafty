@echo off
rem GTM Bukowski - instalacja programu pomocniczego (wylaczanie komputera, druk etykiet bez okna).
rem Mozna uruchomic ponownie, zeby zainstalowac nowa wersje.
rem Kopiuje wylacz-komputer.ps1 do %LOCALAPPDATA%\GTM-wylaczanie i uruchamia go przy kazdym logowaniu do Windows.
setlocal
set "DIR=%LOCALAPPDATA%\GTM-wylaczanie"
set "PS1=%DIR%\wylacz-komputer.ps1"
if not exist "%DIR%" mkdir "%DIR%"
if exist "%~dp0wylacz-komputer.ps1" (
  copy /Y "%~dp0wylacz-komputer.ps1" "%PS1%" >nul
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -UseBasicParsing -Uri 'https://gtm-bukowski.vercel.app/kiosk/wylacz-komputer.ps1' -OutFile '%PS1%'"
)
if not exist "%PS1%" (
  echo Nie udalo sie pobrac programu. Sprawdz internet i sprobuj ponownie.
  pause
  exit /b 1
)
rem zatrzymaj stara wersje programu, jesli dziala (zeby wystartowala nowa)
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*wylacz-komputer.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>&1
set "VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\GTM-wylaczanie.vbs"
> "%VBS%" echo CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""%PS1%""", 0, False
start "" wscript.exe "%VBS%"
echo.
echo Gotowe. Program pomocniczy (wylaczanie, etykiety) dziala i bedzie sie uruchamial przy kazdym logowaniu do Windows.
echo Wroc do przegladarki i nacisnij "Sprawdz program" na stronie /kiosk.
echo.
pause
