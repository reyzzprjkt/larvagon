# Diagnostik Larvagon - kumpulkan versi, status, dan log jadi satu zip di Desktop.
# Aman: hanya membaca info sistem + folder data Larvagon, tidak mengubah apa pun.
$ErrorActionPreference = 'SilentlyContinue'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$out = Join-Path $env:TEMP "larvagon-diagnostik-$stamp"
New-Item -ItemType Directory -Force $out | Out-Null

# 1. Sistem
$os = Get-CimInstance Win32_OperatingSystem
@(
  "Tanggal      : $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
  "Windows      : $($os.Caption) $($os.Version) build $($os.BuildNumber) $($os.OSArchitecture)"
  "PowerShell   : $($PSVersionTable.PSVersion)"
  "Admin        : $([Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole('Administrator'))"
) | Set-Content (Join-Path $out 'sistem.txt')

# VC++ Redistributable (dibutuhkan Apache/PHP)
Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
                 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' |
  Where-Object DisplayName -like 'Microsoft Visual C++*' |
  Select-Object DisplayName, DisplayVersion |
  Format-Table -AutoSize | Out-String |
  Set-Content (Join-Path $out 'vc-redist.txt')

# 2. Folder data Larvagon (kandidat lokasi)
$roots = @("$env:APPDATA\larvagon", "$env:LOCALAPPDATA\Larvagon", "$env:APPDATA\Larvagon") |
  Where-Object { Test-Path $_ }
"Folder ditemukan: $($roots -join '; ')" | Add-Content (Join-Path $out 'sistem.txt')
foreach ($root in $roots) {
  $name = Split-Path $root -Leaf
  if (Test-Path "$root\logs") {
    Copy-Item "$root\logs\*.log" (Join-Path $out "logs-$name") -Recurse -Force
    Get-ChildItem "$root\logs\*.log" | ForEach-Object {
      Get-Content $_.FullName -Tail 200 |
        Set-Content (Join-Path $out "logs-$name\$($_.Name).tail.txt")
    }
  }
  foreach ($f in 'data\setup-profile.json', 'flavor.json', 'larvagon.json') {
    if (Test-Path "$root\$f") { Copy-Item "$root\$f" (Join-Path $out "$name-$([IO.Path]::GetFileName($f))") }
  }
  Get-ChildItem $root -Recurse -Depth 2 -Directory |
    Select-Object -ExpandProperty FullName |
    Set-Content (Join-Path $out "struktur-$name.txt")
}

# 3. Status API core + port + proses
try {
  Invoke-RestMethod 'http://127.0.0.1:3790/api/status' -TimeoutSec 5 |
    ConvertTo-Json -Depth 6 | Set-Content (Join-Path $out 'status-api.json')
} catch { "Core tidak menjawab di 127.0.0.1:3790 : $($_.Exception.Message)" |
  Set-Content (Join-Path $out 'status-api.json') }

Get-NetTCPConnection -State Listen |
  Where-Object LocalPort -in 3790, 8080, 8081, 8443, 8444, 3306, 9083, 9084 |
  Select-Object LocalAddress, LocalPort, OwningProcess |
  Format-Table -AutoSize | Out-String | Set-Content (Join-Path $out 'port.txt')

Get-Process | Where-Object ProcessName -match 'larvagon|httpd|nginx|php-cgi|mariadbd|mysqld' |
  Select-Object ProcessName, Id, Path |
  Format-Table -AutoSize | Out-String | Set-Content (Join-Path $out 'proses.txt')

# 4. Baris Larvagon di file hosts
Select-String -Path "$env:SystemRoot\System32\drivers\etc\hosts" -Pattern 'larvagon|\.test' |
  ForEach-Object Line | Set-Content (Join-Path $out 'hosts.txt')

# 5. Zip ke Desktop
$zip = Join-Path ([Environment]::GetFolderPath('Desktop')) "larvagon-diagnostik-$stamp.zip"
Compress-Archive -Path "$out\*" -DestinationPath $zip -Force
Remove-Item $out -Recurse -Force
Write-Host "Selesai: $zip"
Write-Host 'Kirim file zip ini + screenshot error ke pengembang. Terima kasih!'
