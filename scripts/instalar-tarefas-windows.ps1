<#
.SYNOPSIS
  Registra ou atualiza as 3 tarefas agendadas operacionais do Pega-Oferta no Windows:
    1. PegaOferta-Bot          (npm run producao, no logon, sem limite de tempo, reinicia em falha)
    2. PegaOferta-BackupDiario (npm run backup:diario, todo dia as 03:00, WakeToRun)
    3. PegaOferta-Vigia        (node scripts/vigia.mjs, a cada 5 minutos, fora do bot)

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\instalar-tarefas-windows.ps1
#>
param(
  [string]$PastaProjeto = "C:\Users\Arthur\Projects\pega-oferta"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $PastaProjeto)) {
  throw "Pasta do projeto nao encontrada: $PastaProjeto"
}

$logDir = Join-Path $PastaProjeto "dados\backups"
New-Item -ItemType Directory -Path $logDir -Force | Out-Null

$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

# 1. PegaOferta-Bot (modo producao)
$acaoBot = New-ScheduledTaskAction `
  -Execute "cmd.exe" `
  -Argument '/d /s /c "npm run producao >> dados\backups\bot-runtime.log 2>&1"' `
  -WorkingDirectory $PastaProjeto
$gatilhoBot = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$cfgBot = New-ScheduledTaskSettingsSet `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "PegaOferta-Bot" -Action $acaoBot -Trigger $gatilhoBot -Principal $principal -Settings $cfgBot -Force | Out-Null

# 2. PegaOferta-BackupDiario (todo dia as 03:00)
$acaoBkp = New-ScheduledTaskAction `
  -Execute "cmd.exe" `
  -Argument '/d /s /c "npm run backup:diario >> dados\backups\backup-diario.log 2>&1"' `
  -WorkingDirectory $PastaProjeto
$gatilhoBkp = New-ScheduledTaskTrigger -Daily -At "03:00"
$cfgBkp = New-ScheduledTaskSettingsSet `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
  -WakeToRun `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "PegaOferta-BackupDiario" -Action $acaoBkp -Trigger $gatilhoBkp -Principal $principal -Settings $cfgBkp -Force | Out-Null

# 3. PegaOferta-Vigia (a cada 5 minutos, independente do bot)
$acaoVigia = New-ScheduledTaskAction `
  -Execute "cmd.exe" `
  -Argument '/d /s /c "node scripts/vigia.mjs >> dados\backups\vigia.log 2>&1"' `
  -WorkingDirectory $PastaProjeto
$gatilhoVigia = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 5) `
  -RepetitionDuration ([TimeSpan]::MaxValue)
$cfgVigia = New-ScheduledTaskSettingsSet `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 4) `
  -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "PegaOferta-Vigia" -Action $acaoVigia -Trigger $gatilhoVigia -Principal $principal -Settings $cfgVigia -Force | Out-Null

Write-Host "Tarefas registradas com sucesso:"
Get-ScheduledTask -TaskName "PegaOferta-Bot","PegaOferta-BackupDiario","PegaOferta-Vigia" | Format-Table TaskName, State -AutoSize
