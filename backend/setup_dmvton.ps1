# Setup script for the Optional DM-VTON Local AI Bridge (RTX 2050 4GB Friendly)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path ".venv")) {
    Write-Host "Creating virtual environment (.venv) with system PyTorch/CUDA..." -ForegroundColor Cyan
    python -m venv --system-site-packages .venv
}

Write-Host "Installing Python backend dependencies into .venv..." -ForegroundColor Cyan
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

if (-not (Test-Path "DM-VTON")) {
    Write-Host "Cloning KiseKloset/DM-VTON from minar09/awesome-virtual-try-on..." -ForegroundColor Cyan
    git clone https://github.com/KiseKloset/DM-VTON.git
}

New-Item -ItemType Directory -Force -Path "DM-VTON\checkpoints" | Out-Null

Write-Host ""
Write-Host "Setup complete!" -ForegroundColor Green
Write-Host "1. To enable full neural DM-VTON (~38MB VRAM), download the pretrained checkpoints from DM-VTON's README and save them as:" -ForegroundColor Yellow
Write-Host "   backend\DM-VTON\checkpoints\dmvton_pf_warp.pt" -ForegroundColor Yellow
Write-Host "   backend\DM-VTON\checkpoints\dmvton_pf_gen.pt" -ForegroundColor Yellow
Write-Host "2. Start the backend server with:" -ForegroundColor Yellow
Write-Host "   .\.venv\Scripts\python.exe server.py" -ForegroundColor Yellow
