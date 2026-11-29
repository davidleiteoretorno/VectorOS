$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Test-Docker {
    param([int]$TimeoutMs)
    $probe = Start-Process -FilePath $docker.Source -ArgumentList 'info' -WindowStyle Hidden -PassThru
    try {
        if (-not $probe.WaitForExit($TimeoutMs)) {
            $probe.Kill()
            return $false
        }
        return $probe.ExitCode -eq 0
    } finally {
        $probe.Dispose()
    }
}

try {
    $docker = Get-Command docker.exe -ErrorAction SilentlyContinue
    $desktopPaths = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\Docker Desktop.exe'),
        (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe')
    )
    $desktop = $desktopPaths | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    if (-not $docker -and $desktop) {
        $env:Path += ';' + (Join-Path (Split-Path -Parent $desktop) 'resources\bin')
        $docker = Get-Command docker.exe -ErrorAction SilentlyContinue
    }
    if (-not $docker) { throw 'Docker CLI indisponivel. Verifique a instalacao do Docker Desktop.' }

    Write-Host 'Verificando Docker...'
    if (-not (Test-Docker -TimeoutMs 3000)) {
        if (-not $desktop) { throw 'Inicie o Docker Desktop e execute o inicializador novamente.' }
        Start-Process -FilePath $desktop -WindowStyle Hidden
        $timer = [Diagnostics.Stopwatch]::StartNew()
        do {
            $remaining = 120000 - [int]$timer.ElapsedMilliseconds
            if ($remaining -le 0) { throw 'Docker indisponivel apos 120 segundos. Confira o status no Docker Desktop.' }
            $ready = Test-Docker -TimeoutMs ([Math]::Min(3000, $remaining))
            if (-not $ready) { Start-Sleep -Milliseconds 1000 }
        } until ($ready)
    }

    Write-Host 'Iniciando o VectorOS. A primeira execucao pode baixar a imagem do Python.'
    $composeFiles = @()
    if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'lan-local\ativado') -PathType Leaf) {
        $composeFiles = @('--env-file', 'lan-local/rede.env', '-f', 'compose.yaml', '-f', 'compose.lan.yaml')
    }
    & $docker.Source compose @composeFiles up --detach --build --wait --wait-timeout 45
    if ($LASTEXITCODE -ne 0) { throw 'O Compose nao conseguiu iniciar o VectorOS. Confira a mensagem acima e se a porta 8765 esta livre.' }

    $url = 'http://127.0.0.1:8765'
    $health = Invoke-WebRequest -Uri "$url/healthz" -TimeoutSec 5 -UseBasicParsing
    if ($health.Content -ne 'calendario-ok') { throw 'O VectorOS nao respondeu corretamente na porta 8765.' }
    $launchStamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    Start-Process "$url/?abertura=$launchStamp"
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
