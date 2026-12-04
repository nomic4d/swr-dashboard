# Listens only on this PC. SWR Messages calls it and Outlook sends as asif@adb.org.
$ErrorActionPreference = "Stop"
if ([Threading.Thread]::CurrentThread.ApartmentState -ne "STA") {
  & powershell.exe -STA -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath
  exit $LASTEXITCODE
}

$port = 47321
$fromWanted = "asif@adb.org"
$listener = $null
$outlook = $null

function Get-Outlook {
  if ($script:outlook) {
    try { $null = $script:outlook.Session.Accounts.Count; return $script:outlook } catch { $script:outlook = $null }
  }
  $script:outlook = New-Object -ComObject Outlook.Application
  return $script:outlook
}

function Get-AsifAccount($app) {
  foreach ($acct in @($app.Session.Accounts)) {
    if ([string]$acct.SmtpAddress -eq $fromWanted) { return $acct }
  }
  return $null
}

function Send-AsifMail([string]$subject, [string]$body, [string[]]$to) {
  if ($to.Count -lt 1 -or $to.Count -gt 30) { throw "Staff select karo" }
  $app = Get-Outlook
  $account = Get-AsifAccount $app
  if (-not $account) { throw "Outlook mein asif@adb.org login nahi hai. Outlook kholo aur usi account se sign in karo." }
  $mail = $app.CreateItem(0)
  $mail.SendUsingAccount = $account
  $mail.Subject = $subject
  $mail.Body = $body
  foreach ($addr in $to) {
    if ($addr -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { throw "Email theek nahi: $addr" }
    $recip = $mail.Recipients.Add($addr)
    $recip.Type = 1
  }
  [void]$mail.Recipients.ResolveAll()
  $mail.Send()
  return $account.SmtpAddress
}

function Write-Http($stream, [int]$code, [string]$json) {
  $reason = @{ 200 = "OK"; 204 = "No Content"; 400 = "Bad Request"; 500 = "Error" }[$code]
  if (-not $reason) { $reason = "OK" }
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $head = "HTTP/1.1 $code $reason`r`nAccess-Control-Allow-Origin: *`r`nAccess-Control-Allow-Private-Network: true`r`nAccess-Control-Allow-Methods: POST, OPTIONS, GET`r`nAccess-Control-Allow-Headers: Content-Type`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n"
  $hb = [Text.Encoding]::ASCII.GetBytes($head)
  $stream.Write($hb, 0, $hb.Length)
  if ($bytes.Length -gt 0) { $stream.Write($bytes, 0, $bytes.Length) }
}

function Read-Http($stream) {
  $data = New-Object System.Collections.Generic.List[byte]
  $buf = New-Object byte[] 8192
  $split = -1
  while ($split -lt 0) {
    $n = $stream.Read($buf, 0, $buf.Length)
    if ($n -le 0) { throw "closed" }
    for ($i = 0; $i -lt $n; $i++) { [void]$data.Add($buf[$i]) }
    if ($data.Count -gt 300000) { throw "too big" }
    for ($i = 0; $i -le $data.Count - 4; $i++) {
      if ($data[$i] -eq 13 -and $data[$i+1] -eq 10 -and $data[$i+2] -eq 13 -and $data[$i+3] -eq 10) { $split = $i; break }
    }
  }
  $headBytes = $data.GetRange(0, $split).ToArray()
  $head = [Text.Encoding]::ASCII.GetString($headBytes)
  $body = New-Object System.Collections.Generic.List[byte]
  if ($data.Count -gt ($split + 4)) { $body.AddRange($data.GetRange($split + 4, $data.Count - $split - 4)) }
  $len = 0
  foreach ($line in ($head -split "`r`n")) {
    if ($line -match '(?i)^Content-Length:\s*(\d+)') { $len = [int]$Matches[1] }
  }
  while ($body.Count -lt $len) {
    $n = $stream.Read($buf, 0, $buf.Length)
    if ($n -le 0) { break }
    for ($i = 0; $i -lt $n; $i++) { [void]$body.Add($buf[$i]) }
  }
  $first = ($head -split "`r`n")[0]
  $parts = $first -split " "
  return @{
    Method = $parts[0]
    Path = ($parts[1] -split "\?")[0]
    Body = [Text.Encoding]::UTF8.GetString($body.ToArray())
  }
}

try {
  $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Parse("127.0.0.1"), $port)
  $listener.Start()
} catch {
  Write-Host "Sender pehle se chal raha hai, ya port $port band hai."
  Write-Host $_.Exception.Message
  Read-Host "Enter dabao"
  exit 1
}

Write-Host "Chal raha hai. Is window ko band mat karo."
Write-Host "SWR se Send dabane par email $fromWanted se jayegi."
try {
  $app = Get-Outlook
  $account = Get-AsifAccount $app
  if ($account) { Write-Host "Outlook account mila: $($account.SmtpAddress)" }
  else { Write-Host "Outlook khula hai, lekin $fromWanted nahi mila. Outlook mein usi se login karo." }
} catch {
  Write-Host "Outlook nahi khula: $($_.Exception.Message)"
}

while ($true) {
  $client = $listener.AcceptTcpClient()
  $client.ReceiveTimeout = 20000
  $client.SendTimeout = 20000
  $stream = $client.GetStream()
  try {
    $req = Read-Http $stream
    if ($req.Method -eq "OPTIONS") {
      Write-Http $stream 204 ""
    } elseif ($req.Method -eq "GET" -and $req.Path -eq "/health") {
      $from = ""
      try { $from = [string](Get-AsifAccount (Get-Outlook)).SmtpAddress } catch { $from = "" }
      $ok = if ($from -eq $fromWanted) { "true" } else { "false" }
      Write-Http $stream 200 ("{`"ok`":$ok,`"from`":`"$from`"}")
    } elseif ($req.Method -eq "POST" -and $req.Path -eq "/send") {
      $payload = $req.Body | ConvertFrom-Json
      $subject = [string]$payload.subject
      $text = [string]$payload.body
      $to = @($payload.to | ForEach-Object { [string]$_ })
      if (-not $subject.Trim() -or -not $text.Trim()) { throw "Subject aur message likho" }
      $sentFrom = Send-AsifMail $subject.Trim() $text.Trim() $to
      Write-Host "Gayi: $sentFrom -> $($to -join ', ')"
      Write-Http $stream 200 ("{`"ok`":true,`"from`":`"$sentFrom`"}")
    } else {
      Write-Http $stream 400 '{"error":"not found"}'
    }
  } catch {
    $msg = ($_.Exception.Message -replace '"', "'" -replace '[\r\n]+', ' ')
    try { Write-Http $stream 500 ("{`"error`":`"$msg`"}") } catch {}
    Write-Host "Error: $msg"
  } finally {
    try { $stream.Close() } catch {}
    try { $client.Close() } catch {}
  }
}
