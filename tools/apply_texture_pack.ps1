param(
  [string]$From = "D:\es\es\public\assets\sprites\_template_pack",
  [string]$To = "D:\es\es\public\assets\sprites"
)

if (!(Test-Path $From)) { Write-Error "来源目录不存在: $From"; exit 1 }
if (!(Test-Path $To)) { New-Item -ItemType Directory -Path $To -Force | Out-Null }

Get-ChildItem -Path $From -Filter *.png -File | ForEach-Object {
  Copy-Item -Path $_.FullName -Destination (Join-Path $To $_.Name) -Force
}

Write-Host "已覆盖复制贴图到 $To"
