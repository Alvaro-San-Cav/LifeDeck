# LifeDeck - agente de uso del ordenador (Windows, PowerShell 5.1+).
#
# Cada minuto mira tres cosas y las convierte en tramos (inicio-fin) que sube a /api/pc:
#   active  habia teclado o raton hace menos de 5 min (huecos mas cortos se funden en el mismo tramo)
#   media   nadie toca nada, la sesion no esta bloqueada y suena algo (peli, video, musica)
#   on      el equipo esta encendido y despierto, se use o no
# Solo horarios: no mira que programas usas ni que escribes.
#
# Se instala con agent\install.ps1 (tarea programada al iniciar sesion). Fichero en ASCII a proposito:
# PowerShell 5.1 lee los .ps1 sin BOM como ANSI y los acentos se romperian.
param(
  # Un solo muestreo: imprime lo que ve y sale, sin subir nada (para comprobar que funciona).
  [switch]$Probe
)

$ErrorActionPreference = 'Stop'
$TickSeconds = 60        # cada cuanto se muestrea
$IdleSeconds = 300       # sin teclado ni raton mas de esto = inactivo
$GapSeconds = 180        # un hueco mayor entre muestreos = el equipo estuvo suspendido
$UploadEveryTicks = 5    # cada cuantos muestreos se sube
$GarminEveryTicks = 15   # cada cuantos muestreos se mira si LifeDeck necesita un token de Garmin
$MaxPending = 3000       # tope de la cola sin red (unos 2 dias de tramos)

$Dir = Join-Path $env:LOCALAPPDATA 'LifeDeck'
$ConfigPath = Join-Path $Dir 'pc.json'
$QueuePath = Join-Path $Dir 'pc-queue.json'
$LogPath = Join-Path $Dir 'pc.log'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class LifeDeckInput {
  [StructLayout(LayoutKind.Sequential)]
  struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")]
  static extern bool GetLastInputInfo(ref LASTINPUTINFO info);

  // Segundos desde la ultima tecla o movimiento de raton.
  public static double IdleSeconds() {
    var info = new LASTINPUTINFO();
    info.cbSize = (uint)Marshal.SizeOf(info);
    if (!GetLastInputInfo(ref info)) return 0;
    return unchecked((uint)Environment.TickCount - info.dwTime) / 1000.0;
  }
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class LifeDeckMMDeviceEnumerator { }

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ILifeDeckMMDeviceEnumerator {
  int EnumAudioEndpoints();
  [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out ILifeDeckMMDevice device);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ILifeDeckMMDevice {
  [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object obj);
}

[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ILifeDeckAudioMeter {
  [PreserveSig] int GetPeakValue(out float peak);
}

public static class LifeDeckAudio {
  // Nivel de pico (0-1) de la salida de audio por defecto; 0 si no suena nada o no hay dispositivo.
  public static float Peak() {
    try {
      var enumerator = (ILifeDeckMMDeviceEnumerator)(new LifeDeckMMDeviceEnumerator());
      ILifeDeckMMDevice device;
      if (enumerator.GetDefaultAudioEndpoint(0, 1, out device) != 0 || device == null) return 0;
      var iid = typeof(ILifeDeckAudioMeter).GUID;
      object obj;
      if (device.Activate(ref iid, 23, IntPtr.Zero, out obj) != 0 || obj == null) return 0;
      float peak;
      ((ILifeDeckAudioMeter)obj).GetPeakValue(out peak);
      return peak;
    } catch { return 0; }
  }
}
'@

function Write-Log([string]$Message) {
  try {
    if ((Test-Path $LogPath) -and ((Get-Item $LogPath).Length -gt 200KB)) { Remove-Item $LogPath -Force }
    Add-Content -Path $LogPath -Value ("{0} {1}" -f (Get-Date).ToString('s'), $Message) -Encoding utf8
  } catch { }
}

# Suena algo ahora: tres lecturas en medio segundo, porque un silencio de un instante no es "nada sonando".
function Test-AudioPlaying {
  for ($i = 0; $i -lt 3; $i++) {
    if ([LifeDeckAudio]::Peak() -gt 0.001) { return $true }
    Start-Sleep -Milliseconds 250
  }
  return $false
}

# Con la pantalla de bloqueo delante corre LogonUI.exe.
function Test-Locked { return [bool](Get-Process -Name LogonUI -ErrorAction SilentlyContinue) }

function Get-Sample {
  $now = [DateTime]::UtcNow
  $idle = [LifeDeckInput]::IdleSeconds()
  $locked = Test-Locked
  $audio = $false
  # El audio solo importa cuando no hay actividad: asi no se mide a cada minuto mientras trabajas.
  if (-not $locked -and $idle -ge $IdleSeconds) { $audio = Test-AudioPlaying }
  return [pscustomobject]@{ Now = $now; Idle = $idle; Locked = $locked; Audio = $audio }
}

if ($Probe) {
  $s = Get-Sample
  $audioNow = Test-AudioPlaying
  "hora (UTC)        : {0:s}" -f $s.Now
  "sin tocar (s)     : {0:N0}" -f $s.Idle
  "bloqueado         : {0}" -f $s.Locked
  "suena algo ahora  : {0}" -f $audioNow
  $state = if ($s.Locked) { 'bloqueado' } elseif ($s.Idle -lt $IdleSeconds) { 'active' } elseif ($s.Audio) { 'media' } else { 'inactivo' }
  "estado            : {0}" -f $state
  return
}

if (-not (Test-Path $ConfigPath)) { throw "Falta $ConfigPath. Ejecuta agent\install.ps1." }
$config = Get-Content $ConfigPath -Raw | ConvertFrom-Json
$Endpoint = [string]$config.endpoint
if ($Endpoint -notmatch '^https://') { throw 'El endpoint debe empezar por https://' }
# El token esta cifrado con DPAPI: solo lo descifra este usuario en este equipo.
$Token = (New-Object System.Net.NetworkCredential('', (ConvertTo-SecureString $config.token))).Password
$Device = $env:COMPUTERNAME
# Relevo de Garmin (opcional, agent\garmin-key.ps1): con la clave de Garmin guardada aqui, el agente pide el
# token desde casa cuando LifeDeck no tiene uno valido (Garmin a veces bloquea a Vercel). Nunca se registra.
$GarminKey = if ($config.garminKey) { (New-Object System.Net.NetworkCredential('', (ConvertTo-SecureString $config.garminKey))).Password } else { $null }
$RelayUrl = ($Endpoint -replace '/api/pc$', '') + '/api/garmin?op=relay'
$GarminTokenUrl = 'https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token'

# Una sola copia a la vez.
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'LifeDeckPcAgent', [ref]$created)
if (-not $created) { return }

# TLS 1.2 y 1.3 (12288 = Tls13; el nombre no existe en .NET antiguos). Garmin exige 1.3: solo con 1.2 falla el canal.
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]12288

# Cola de tramos por subir: clave "tipo|inicio" -> @{ kind; start; end } (fechas UTC).
$pending = @{}
if (Test-Path $QueuePath) {
  try {
    # Primero a una variable: en PowerShell 5.1, @(... | ConvertFrom-Json) da la lista entera como un solo elemento.
    $saved = Get-Content $QueuePath -Raw | ConvertFrom-Json
    foreach ($q in $saved) {
      if ($q.kind -and $q.start -and $q.end) {
        $pending["$($q.kind)|$($q.start)"] = @{ kind = $q.kind; start = [DateTime]::Parse($q.start).ToUniversalTime(); end = [DateTime]::Parse($q.end).ToUniversalTime() }
      }
    }
  } catch { Write-Log "cola ilegible, se descarta: $_" }
}

function ConvertTo-Iso([DateTime]$d) { return $d.ToString('yyyy-MM-ddTHH:mm:ssZ') }

function Save-Queue {
  $list = @($pending.Values | ForEach-Object { @{ kind = $_.kind; start = (ConvertTo-Iso $_.start); end = (ConvertTo-Iso $_.end) } })
  $jsonText = if ($list.Count) { ConvertTo-Json -InputObject $list -Compress } else { '[]' }
  Set-Content -Path $QueuePath -Value $jsonText -Encoding utf8
}

# Marca un tramo como pendiente de subir (el mismo inicio sobrescribe: el final solo crece).
function Push-Session($session, [string]$kind) {
  if (-not $session) { return }
  $pending["$kind|$(ConvertTo-Iso $session.start)"] = @{ kind = $kind; start = $session.start; end = $session.end }
}

function Send-Pending {
  if (-not $pending.Count) { return }
  # Si la cola crece sin red, se tiran los mas viejos.
  if ($pending.Count -gt $MaxPending) {
    foreach ($k in @($pending.GetEnumerator() | Sort-Object { $_.Value.start } | Select-Object -First ($pending.Count - $MaxPending) | ForEach-Object { $_.Key })) { $pending.Remove($k) }
  }
  $keys = @($pending.Keys)
  $sessions = @($keys | ForEach-Object { $p = $pending[$_]; @{ kind = $p.kind; start = (ConvertTo-Iso $p.start); end = (ConvertTo-Iso $p.end) } })
  $body = ConvertTo-Json -InputObject @{ device = $Device; sessions = $sessions } -Compress -Depth 4
  try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($body)
    $null = Invoke-RestMethod -Method Post -Uri $Endpoint -Headers @{ Authorization = "Bearer $Token" } -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 20
    foreach ($k in $keys) { $pending.Remove($k) }
    if (Test-Path $QueuePath) { Remove-Item $QueuePath -Force }
  } catch {
    Write-Log "subida fallida ($($sessions.Count) tramos): $($_.Exception.Message)"
    Save-Queue
  }
}

# Si LifeDeck lo pide, saca un token de Garmin con la clave de este PC y se lo sube. Nunca registra ni el
# token ni la clave: solo si ha ido bien o el codigo de error.
function Update-GarminToken {
  if (-not $GarminKey) { return }
  try {
    $state = Invoke-RestMethod -Method Get -Uri $RelayUrl -Headers @{ Authorization = "Bearer $Token" } -TimeoutSec 20
    if (-not $state.needed) { return }
  } catch {
    Write-Log "garmin: no se pudo consultar LifeDeck: $($_.Exception.Message)"
    return
  }
  try {
    $res = Invoke-WebRequest -UseBasicParsing -Method Post -Uri $GarminTokenUrl -Headers @{ authorization = "ApiKey $GarminKey"; accept = '*/*' } -TimeoutSec 20
    $garminToken = ([string]$res.Content).Trim()
  } catch {
    $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { "sin respuesta: $($_.Exception.Message)" }
    if ($code -in 400, 401, 403) { Write-Log "garmin: Garmin rechaza la clave de este PC ($code). Si la has renovado, ejecuta agent\garmin-key.ps1" }
    else { Write-Log "garmin: Garmin no dio el token ($code)" }
    return
  }
  try {
    $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject @{ token = $garminToken } -Compress))
    $null = Invoke-RestMethod -Method Post -Uri $RelayUrl -Headers @{ Authorization = "Bearer $Token" } -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 20
    Write-Log 'garmin: token renovado desde este PC'
  } catch {
    Write-Log "garmin: no se pudo subir el token: $($_.Exception.Message)"
  } finally {
    $garminToken = $null
  }
}

$open = @{ on = $null; active = $null; media = $null }
$lastTick = $null
$ticks = 0
Write-Log "arranca en $Device"

try {
  while ($true) {
    $s = Get-Sample
    $now = $s.Now

    # Hueco largo entre muestreos: el equipo estuvo suspendido o hibernado. Se cierran todos los tramos.
    if ($lastTick -and ($now - $lastTick).TotalSeconds -gt $GapSeconds) {
      $open.on = $null; $open.active = $null; $open.media = $null
    }
    $lastTick = $now

    if ($open.on) { $open.on.end = $now } else { $open.on = @{ start = $now; end = $now } }
    Push-Session $open.on 'on'

    if (-not $s.Locked -and $s.Idle -lt $IdleSeconds) {
      # El tramo llega hasta la ultima pulsacion, no hasta ahora: no se regalan minutos al final.
      $lastInput = $now.AddSeconds(-$s.Idle)
      if ($open.active -and ($lastInput - $open.active.end).TotalSeconds -le $IdleSeconds) {
        if ($lastInput -gt $open.active.end) { $open.active.end = $lastInput }
      } else {
        $open.active = @{ start = $lastInput; end = $lastInput }
      }
      Push-Session $open.active 'active'
    }

    if ($s.Audio) {
      if ($open.media -and ($now - $open.media.end).TotalSeconds -le $GapSeconds) { $open.media.end = $now }
      else { $open.media = @{ start = $now; end = $now } }
      Push-Session $open.media 'media'
    }

    $ticks++
    if ($ticks % $UploadEveryTicks -eq 0) { Send-Pending }
    # En disco a cada muestra: si el proceso se corta de golpe, el finally de abajo no llega a ejecutarse.
    elseif ($pending.Count) { try { Save-Queue } catch { Write-Log "no se pudo guardar la cola: $_" } }
    if ($ticks % $GarminEveryTicks -eq 1) { Update-GarminToken }
    Start-Sleep -Seconds $TickSeconds
  }
} finally {
  # Al cerrar sesion o apagar: lo que quede se guarda para subirlo en el proximo arranque.
  try { Save-Queue } catch { }
  $mutex.ReleaseMutex()
}
