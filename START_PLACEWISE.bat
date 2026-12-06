@echo off
title PlaceWise v7 Blueprint Server
echo Starting PlaceWise v7 Blueprint Edition...
if exist venv\Scripts\activate.bat (
    call venv\Scripts\activate.bat
)
python run.py
pause
