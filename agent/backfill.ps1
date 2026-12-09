# LifeDeck - sube el historico de "encendido" que Windows ya tiene apuntado (arranques y apagados).
#
#   powershell -ExecutionPolicy Bypass -File agent\backfill.ps1            # solo cuenta, no sube
#   powershell -ExecutionPolicy Bypass -File agent\backfill.ps1 -Upload    # sube
#
# Solo recupera tramos "on": el uso real (teclado y raton) de dias pasados no queda en ningun registro.
# Usa el mismo endpoint y token que el agente (agent\install.ps1 tiene que haberse ejecutado antes).
# Se puede repetir sin miedo: el servidor no duplica un tramo con el mismo inicio.
# Fichero en ASCII a proposito (PowerShell 5.1 lee los .ps1 sin BOM como ANSI).
param([switch]$Upload)

$ErrorActionPreference = 'Stop'
$Dir = Join-Path $env:LOCALAPPDATA 'LifeDeck'
$ConfigPath = Join-Path $Dir 'pc.json'
$LogPath = Join-Path $Dir 'pc.log'
$MaxHours = 7 * 24   # el servidor rechaza tramos mas largos

# 12 = el sistema arranca, 13 = el sistema se apaga (proveedor Kernel-General).
$events = Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Kernel-General'; Id = 12, 13 } |
  Sort-Object TimeCreated

$sessions = New-Object System.Collections.Generic.List[object]
$boot = $null
$skipped = 0
foreach ($e in $events) {
  if ($e.Id -eq 12) {
    # Dos arranques seguidos: el anterior acabo sin apagado limpio (cuelgue, corte de luz). No se sabe cuando.
    if ($boot) { $skipped++ }
    $boot = $e.TimeCreated
  } elseif ($boot) {
    $sessions.Add(@{ start = $boot; end = $e.TimeCreated })
    $boot = $null
  }
}

# El arranque de ahora no tiene apagado: se cubre hasta que el agente empezo a medir por su cuenta.
if ($boot -and (Test-Path $LogPath)) {
  $agentStart = Get-Content $LogPath |
    ForEach-Object { if ($_ -match '(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d) arranca') { [DateTime]::Parse($Matches[1]) } } |
    Where-Object { $_ -gt $boot } | Select-Object -First 1
  if ($agentStart) { $sessions.Add(@{ start = $boot; end = $agentStart }) }
}

$valid = @($sessions | Where-Object { ($_.end - $_.start).TotalSeconds -ge 30 -and ($_.end - $_.start).TotalHours -le $MaxHours })
$hours = ($valid | ForEach-Object { ($_.end - $_.start).TotalHours } | Measure-Object -Sum).Sum
"tramos de encendido : {0}" -f $valid.Count
"sin apagado limpio  : {0} (descartados)" -f $skipped
if ($valid.Count) {
  "desde               : {0:yyyy-MM-dd HH:mm}" -f ($valid | Select-Object -First 1).start
  "hasta               : {0:yyyy-MM-dd HH:mm}" -f ($valid | Select-Object -Last 1).end
  "horas en total      : {0:N0}" -f $hours
}
if (-not $Upload) { 'Nada subido. Repite con -Upload para subirlo.'; return }
if (-not $valid.Count) { return }

if (-not (Test-Path $ConfigPath)) { throw "Falta $ConfigPath. Ejecuta antes agent\install.ps1." }
$config = Get-Content $ConfigPath -Raw | ConvertFrom-Json
$token = (New-Object System.Net.NetworkCredential('', (ConvertTo-SecureString $config.token))).Password
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$iso = { param([DateTime]$d) $d.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') }
$list = @($valid | ForEach-Object { @{ kind = 'on'; start = (& $iso $_.start); end = (& $iso $_.end) } })
$body = ConvertTo-Json -InputObject @{ device = $env:COMPUTERNAME; sessions = $list } -Compress -Depth 4
$res = Invoke-RestMethod -Method Post -Uri ([string]$config.endpoint) -Headers @{ Authorization = "Bearer $token" } -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 30
"subido: {0} tramos guardados" -f $res.saved
