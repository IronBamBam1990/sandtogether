@echo off
title SandTogether by Kamil Padula
rem Umiesc ten plik w glownym folderze gry Sandustry (obok Sandustry.exe).
rem Usuwa app.asar jesli Steam go odtworzyl (inaczej gra zaladuje wersje bez moda),
rem po czym uruchamia gre.
if exist "%~dp0resources\app.asar" (
    call :notice
    del /f /q "%~dp0resources\app.asar"
)
start "" "%~dp0Sandustry.exe"
exit /b

:notice
powershell -NoProfile -Command "if ($env:ST_LANG) { $lang = $env:ST_LANG } else { $lang = $PSUICulture }; if ($lang -notlike 'zh*') { exit 1 }" 2>nul
if errorlevel 1 (
    echo Steam odtworzyl app.asar - usuwam, zeby mod dzialal...
    exit /b
)
rem Read the next message in UTF-8, then restore the console code page.
setlocal
set "previousCP="
for /f "tokens=2 delims=:" %%C in ('chcp') do set "previousCP=%%C"
chcp 65001 >nul
echo Steam 已还原 app.asar，正在删除此文件，以便加载模组……
if defined previousCP chcp %previousCP% >nul
endlocal
