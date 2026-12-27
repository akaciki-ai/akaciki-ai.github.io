@echo off
chcp 65001 >nul
node "%~dp0tools\blog.mjs" %*
if "%~1"=="" pause
