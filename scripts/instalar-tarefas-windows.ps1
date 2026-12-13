<#
.SYNOPSIS
  Registra ou atualiza as 3 tarefas agendadas operacionais do Pega-Oferta no Windows
  com execucao mesmo sem usuario logado (LogonType S4U) e inicio automatico no boot (AtStartup):
    1. PegaOferta-Bot          (npm run producao, AtStartup + S4U, sem limite de tempo, reinicia em falha)
    2. PegaOferta-BackupDiario (npm run backup:diario, todo dia as 03:00, S4U, WakeToRun)
    3. PegaOferta-Vigia        (node scripts/vigia.mjs, AtStartup + repeticao a cada 5 minutos, S4U)

.NOTES
  Execute em um PowerShell como Administrador (necessario no Windows para AtStartup e LogonType S4U).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\instalar-tarefas-windows.ps1
#>
param(
  [string]$PastaProjeto = "C:\Users\Arthur\Projects\pega-oferta"
)

$ErrorActionPreference = "Stop"

$identidade = [Security.Principal.WindowsIdentity]::GetCurrent()
$principalWin = New-Object Security.Principal.WindowsPrincipal($identidade)
if (-not $principalWin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Este script precisa ser executado em um PowerShell como Administrador para registrar tarefas com AtStartup e LogonType S4U."
}

if (-not (Test-Path $PastaProjeto)) {
  throw "Pasta do projeto nao encontrada: $PastaProjeto"
}

$logDir = Join-Path $PastaProjeto "dados\backups"
New-Item -ItemType Directory -Path $logDir -Force | Out-Null

# Principal S4U: roda sob a conta do usuario mesmo sem logon interativo (sem armazenar senha do Windows)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType S4U -RunLevel Limited

# 1. PegaOferta-Bot (modo producao, na inicializacao do Windows)
$acaoBot = New-ScheduledTaskAction `
  -Execute "cmd.exe" `
  -Argument '/d /s /c "npm run producao >> dados\backups\bot-runtime.log 2>&1"' `
  -WorkingDirectory $PastaProjeto
$gatilhoBot = New-ScheduledTaskTrigger -AtStartup
$gatilhoBot.Delay = "PT20S"
$cfgBot = New-ScheduledTaskSettingsSet `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "PegaOferta-Bot" -Action $acaoBot -Trigger $gatilhoBot -Principal $principal -Settings $cfgBot -Force | Out-Null

# 2. PegaOferta-BackupDiario (todo dia as 03:00, S4U)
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

# 3. PegaOferta-Vigia (AtStartup + repeticao a cada 5 minutos, S4U, independente do bot)
$acaoVigia = New-ScheduledTaskAction `
  -Execute "cmd.exe" `
  -Argument '/d /s /c "node scripts/vigia.mjs >> dados\backups\vigia.log 2>&1"' `
  -WorkingDirectory $PastaProjeto
$gatilhoVigiaRep = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 5)
$gatilhoVigiaBoot = New-ScheduledTaskTrigger -AtStartup
$gatilhoVigiaBoot.Delay = "PT1M"
$gatilhoVigiaBoot.Repetition = $gatilhoVigiaRep.Repetition
$cfgVigia = New-ScheduledTaskSettingsSet `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 4) `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "PegaOferta-Vigia" -Action $acaoVigia -Trigger @($gatilhoVigiaBoot, $gatilhoVigiaRep) -Principal $principal -Settings $cfgVigia -Force | Out-Null

# Confirma se PEGA_BACKUP_SENHA esta gravada no Registro de Usuario (sem exibir o valor)
$senhaUser = [System.Environment]::GetEnvironmentVariable("PEGA_BACKUP_SENHA", "User")
$temSenha = -not [string]::IsNullOrEmpty($senhaUser) -and $senhaUser.Length -ge 12
Write-Host ("PEGA_BACKUP_SENHA (User Registry): " + $(if ($temSenha) { "OK (definida)" } else { "AUSENTE" }))

Write-Host "Tarefas registradas com sucesso (AtStartup + S4U):"
Get-ScheduledTask -TaskName "PegaOferta-Bot","PegaOferta-BackupDiario","PegaOferta-Vigia" | ForEach-Object {
  [PSCustomObject]@{
    TaskName  = $_.TaskName
    State     = $_.State
    LogonType = $_.Principal.LogonType
  }
} | Format-Table -AutoSize
