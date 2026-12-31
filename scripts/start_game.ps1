param(
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'SECTOR 8x12 // 废土网格避难所'

$ProjectDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $ProjectDir
$Url = 'http://127.0.0.1:5173'

function Test-PortOpen {
    param([string]$HostName = '127.0.0.1', [int]$Port = 5173)
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect($HostName, $Port, $null, $null)
        $ok = $iar.AsyncWaitHandle.WaitOne(300, $false)
        if ($ok -and $client.Connected) {
            $client.EndConnect($iar)
            $client.Close()
            return $true
        }
        $client.Close()
        return $false
    } catch {
        return $false
    }
}

try {
    Write-Host '========================================================' -ForegroundColor Green
    Write-Host '  SECTOR 8x12 // 废土网格避难所' -ForegroundColor Green
    Write-Host '========================================================' -ForegroundColor Green
    Write-Host ''

    if (Test-PortOpen) {
        Write-Host "[信息] 检测到游戏服务已在运行，正在打开浏览器: $Url" -ForegroundColor Cyan
        if (-not $CheckOnly) {
            Start-Process $Url
            Start-Sleep -Milliseconds 1200
        }
        exit 0
    }

    if ($CheckOnly) {
        Write-Host '[自检] 端口 5173 未运行，脚本语法与环境正常。' -ForegroundColor Yellow
        exit 0
    }

    if (-not (Test-Path (Join-Path $ProjectDir 'node_modules'))) {
        Write-Host '[信息] 首次启动，正在安装项目依赖 (npm install)...' -ForegroundColor Yellow
        & npm.cmd install
        if ($LASTEXITCODE -ne 0) {
            throw "npm install 失败，退出码: $LASTEXITCODE"
        }
    }

    Write-Host "[信息] 正在启动本地游戏服务 ($Url)..." -ForegroundColor Cyan
    Write-Host '[提示] 服务就绪后会自动打开浏览器；关闭此窗口即可停止服务。' -ForegroundColor DarkGray
    Write-Host ''

    # 后台轮询端口就绪后自动拉起默认浏览器
    $openerCmd = "for (`$i=0; `$i -lt 50; `$i++) { try { `$c = New-Object System.Net.Sockets.TcpClient('127.0.0.1', 5173); `$c.Close(); Start-Process '$Url'; break } catch { Start-Sleep -Milliseconds 300 } }"
    Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-WindowStyle', 'Hidden', '-Command', $openerCmd) -WindowStyle Hidden

    & npm.cmd run dev
    if ($LASTEXITCODE -ne 0) {
        throw "游戏服务异常退出，退出码: $LASTEXITCODE"
    }
} catch {
    Write-Host ''
    Write-Host "[错误] $($_.Exception.Message)" -ForegroundColor Red
    Read-Host '按回车键关闭窗口'
    exit 1
}
