param(
    [Parameter(Mandatory = $true)]
    [string]$Endereco
)

$ErrorActionPreference = 'Stop'
$ip = $null
if (-not [Net.IPAddress]::TryParse($Endereco, [ref]$ip) -or $ip.AddressFamily -ne 'InterNetwork') {
    throw 'Informe o endereco IPv4 do computador na rede local.'
}
$bytes = $ip.GetAddressBytes()
if ($bytes[0] -ne 10 -and -not ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -and -not ($bytes[0] -eq 192 -and $bytes[1] -eq 168)) {
    throw 'Use um endereco IPv4 privado.'
}
$Endereco = $ip.ToString()
$directory = Join-Path $PSScriptRoot 'lan-local'
if (Test-Path -LiteralPath $directory) {
    throw 'A pasta lan-local ja existe. Reutilize os certificados existentes ou arquive a pasta antes de gerar outra.'
}
$openssl = Get-Command openssl.exe -ErrorAction SilentlyContinue
if ($openssl) {
    $opensslPath = $openssl.Source
} else {
    $opensslPath = Join-Path $env:ProgramFiles 'Git\usr\bin\openssl.exe'
    if (-not (Test-Path -LiteralPath $opensslPath)) { throw 'OpenSSL indisponivel. Instale o Git para Windows ou use um certificado existente.' }
}

function Invoke-OpenSsl {
    & $opensslPath @args
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao gerar a configuracao TLS.' }
}

$staging = New-Item -ItemType Directory -Path (Join-Path $PSScriptRoot ('lan-local-' + [Guid]::NewGuid().ToString('N')))
Push-Location -LiteralPath $staging.FullName
try {
    Invoke-OpenSsl req -x509 -newkey rsa:3072 -noenc -days 1825 -keyout autoridade-key.pem -out autoridade.pem -subj '/CN=Calendario Local' -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign'
    Invoke-OpenSsl req -newkey rsa:2048 -noenc -keyout key.pem -out servidor.csr -subj "/CN=$Endereco"
    @("subjectAltName=IP:$Endereco", 'basicConstraints=critical,CA:FALSE', 'extendedKeyUsage=serverAuth', 'keyUsage=critical,digitalSignature,keyEncipherment') | Set-Content -Encoding ASCII -LiteralPath certificado.ext
    Invoke-OpenSsl x509 -req -in servidor.csr -CA autoridade.pem -CAkey autoridade-key.pem -CAcreateserial -out cert.pem -days 365 -extfile certificado.ext
    Invoke-OpenSsl verify -CAfile autoridade.pem -verify_ip $Endereco cert.pem
    Invoke-OpenSsl x509 -in autoridade.pem -outform DER -out autoridade.cer
    $secret = Invoke-OpenSsl rand -hex 32
    Set-Content -Encoding ASCII -LiteralPath senha.txt -Value $secret
    @("CALENDAR_LAN_HOST=${Endereco}:8443", "CALENDAR_LAN_BIND=$Endereco") | Set-Content -Encoding ASCII -LiteralPath rede.env
} finally {
    Pop-Location
}
Move-Item -LiteralPath $staging.FullName -Destination $directory
Write-Host "Configuracao gerada em $directory. O acesso pela rede ainda esta desligado."
