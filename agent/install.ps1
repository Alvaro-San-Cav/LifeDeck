# LifeDeck - instala (o quita) el agente de uso del ordenador.
#
#   powershell -ExecutionPolicy Bypass -File agent\install.ps1 -Endpoint https://TU-APP/api/pc
#   powershell -ExecutionPolicy Bypass -File agent\install.ps1 -Uninstall
#
# Pide el token (el que genera LifeDeck en Ordenador > Conexion), lo guarda cifrado para tu usuario y
# crea una tarea programada que arranca el agente al iniciar sesion. No necesita permisos de administrador.
# Fichero en ASCII a proposito (PowerShell 5.1 lee los .ps1 sin BOM como ANSI).
param(
  [string]$Endpoint,
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$TaskName = 'LifeDeck PC'
$Dir = Join-Path $env:LOCALAPPDATA 'LifeDeck'
$ConfigPath = Join-Path $Dir 'pc.json'
$Script = Join-Path $PSScriptRoot 'lifedeck-pc.ps1'

function Stop-Agent {
  Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*lifedeck-pc.ps1*' -and $_.ProcessId -ne $PID } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Stop-Agent
  foreach ($f in 'pc.json', 'pc-queue.json', 'pc.log') {
    $p = Join-Path $Dir $f
    if (Test-Path $p) { Remove-Item $p -Force }
  }
  'Agente quitado. Los datos ya subidos siguen en LifeDeck; el token se revoca generando otro en la app.'
  return
}

if (-not (Test-Path $Script)) { throw "No encuentro $Script" }
if ($Endpoint -notmatch '^https://.+/api/pc$') { throw 'Pasa -Endpoint con la direccion que te da la app, p. ej. https://tu-app.vercel.app/api/pc' }

$secure = Read-Host 'Pega el token de LifeDeck' -AsSecureString
$plain = (New-Object System.Net.NetworkCredential('', $secure)).Password
if ($plain -notmatch '^[A-Za-z0-9_-]{32,128}$') { throw 'Eso no parece un token de LifeDeck.' }
$plain = $null

New-Item -ItemType Directory -Force $Dir | Out-Null
# ConvertFrom-SecureString sin clave usa DPAPI: solo este usuario en este equipo puede descifrarlo.
$config = @{ endpoint = $Endpoint; token = (ConvertFrom-SecureString $secure) }
# Al reinstalar se conserva la clave de Garmin que guardo garmin-key.ps1 en el mismo fichero.
if (Test-Path $ConfigPath) {
  try {
    $old = Get-Content $ConfigPath -Raw | ConvertFrom-Json
    if ($old.garminKey) { $config.garminKey = $old.garminKey }
  } catch { 'No se pudo leer la configuracion anterior: si usabas el relevo de Garmin, ejecuta agent\garmin-key.ps1 otra vez.' }
}
$config | ConvertTo-Json | Set-Content -Path $ConfigPath -Encoding utf8

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Script`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description 'LifeDeck: tiempo de uso del ordenador (solo horarios).' -Force | Out-Null

Stop-Agent
Start-ScheduledTask -TaskName $TaskName
"Instalado. La tarea '$TaskName' arranca al iniciar sesion y ya esta en marcha."
"Los primeros datos llegan a LifeDeck en unos 5 minutos. Registro: $(Join-Path $Dir 'pc.log')"
