# LifeDeck - guarda (o quita) la clave de Garmin en este PC para el relevo del token.
#
#   powershell -ExecutionPolicy Bypass -File agent\garmin-key.ps1
#   powershell -ExecutionPolicy Bypass -File agent\garmin-key.ps1 -Remove
#
# Garmin a veces bloquea a los servidores de LifeDeck (Vercel) al pedir el token de acceso. Con la clave aqui,
# el agente lo pide desde casa cuando LifeDeck no tiene uno valido y se lo sube. La clave se guarda cifrada
# con DPAPI (solo tu usuario en este equipo) y nunca sale de este PC: solo se sube el token (dura ~24 h).
# Usa la misma clave que pegaste en LifeDeck. Requiere el agente ya instalado (agent\install.ps1).
# Fichero en ASCII a proposito (PowerShell 5.1 lee los .ps1 sin BOM como ANSI).
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$TaskName = 'LifeDeck PC'
$ConfigPath = Join-Path (Join-Path $env:LOCALAPPDATA 'LifeDeck') 'pc.json'
if (-not (Test-Path $ConfigPath)) { throw "Falta $ConfigPath. Instala antes el agente con agent\install.ps1." }

$config = Get-Content $ConfigPath -Raw | ConvertFrom-Json
$out = @{ endpoint = $config.endpoint; token = $config.token }

if ($Remove) {
  'Clave de Garmin quitada de este PC.'
} else {
  $secure = Read-Host 'Pega tu clave personal de Garmin' -AsSecureString
  $plain = (New-Object System.Net.NetworkCredential('', $secure)).Password
  if ($plain.Length -lt 16 -or $plain -match '\s') { throw 'Eso no parece una clave de Garmin.' }
  $plain = $null
  $out.garminKey = ConvertFrom-SecureString $secure
  'Clave de Garmin guardada (cifrada) en este PC.'
}
$out | ConvertTo-Json | Set-Content -Path $ConfigPath -Encoding utf8

# Reinicia el agente para que lea la configuracion nueva.
Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*lifedeck-pc.ps1*' -and $_.ProcessId -ne $PID } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-ScheduledTask -TaskName $TaskName
"Agente reiniciado. Si LifeDeck necesita token, lo pedira en el primer minuto. Registro: $(Join-Path (Split-Path $ConfigPath) 'pc.log')"
