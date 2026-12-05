const OUTLOOK_SENDER = "http://127.0.0.1:47321/send";

export async function sendAsAsifOutlook(subject: string, body: string, to: string[]) {
  let response: Response;
  try {
    response = await fetch(OUTLOOK_SENDER, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, body, to }),
      signal: AbortSignal.timeout(60000),
    });
  } catch (error) {
    if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new Error("Outlook ne jawab nahi diya. Sender window khuli rakho aur Outlook ka Allow dabao.");
    }
    throw new Error("SENDER_OFF");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Outlook ne email nahi bheji");
  return String(result.from || "asif@adb.org");
}

export function downloadAsifOutlookFile(subject: string, body: string, to: string[]) {
  const payload = btoa(unescape(encodeURIComponent(JSON.stringify({ subject, body, to }))));
  const script = `
$ErrorActionPreference = 'Stop'
$json = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${payload}'))
$m = $json | ConvertFrom-Json
$outlook = New-Object -ComObject Outlook.Application
$acct = $null
foreach ($a in @($outlook.Session.Accounts)) {
  if ([string]$a.SmtpAddress -eq 'asif@adb.org') { $acct = $a }
}
if (-not $acct) { Write-Host 'Outlook mein asif@adb.org login nahi hai.'; Read-Host 'Enter dabao'; exit 1 }
$mail = $outlook.CreateItem(0)
$mail.SendUsingAccount = $acct
$mail.Subject = [string]$m.subject
$mail.Body = [string]$m.body
foreach ($addr in @($m.to)) {
  $recip = $mail.Recipients.Add([string]$addr)
  $recip.Type = 1
}
[void]$mail.Recipients.ResolveAll()
$mail.Send()
Write-Host ('Email ' + $acct.SmtpAddress + ' se chali gayi')
Start-Sleep -Seconds 2
`.trim();
  const bat = [
    "@echo off",
    "title Asif email",
    "powershell -STA -NoProfile -ExecutionPolicy Bypass -Command \"$c = Get-Content -LiteralPath '%~f0' -Raw; $s = $c.Substring($c.IndexOf('::' + 'PS::') + 6); Invoke-Expression $s\"",
    "goto :eof",
    "::PS::",
    script,
    "",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([bat], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "Send-Asif-Email.bat";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
