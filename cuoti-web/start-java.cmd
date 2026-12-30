@echo off
rem 一键启动 Java 后端 + Vue 3 前端（见 start-java.ps1）
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-java.ps1" %*
