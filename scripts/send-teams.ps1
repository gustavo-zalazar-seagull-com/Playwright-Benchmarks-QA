[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^\d{4}-\d{2}-\d{2}$')]
    [string]$Date,
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$ChatId,
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F-]{36}$')]
    [string]$TenantId
)

$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'teams-message.cjs') --date $Date
if ($LASTEXITCODE -ne 0) { throw 'Message preparation failed; nothing sent.' }
$messagePath = Join-Path $PSScriptRoot "../benchmark-results/teams/$Date/message.json"
if (-not $PSCmdlet.ShouldProcess($ChatId, "Send Inventory and Receiving benchmarks for $Date")) { return }
if (-not (Get-Module -ListAvailable -Name Microsoft.Graph.Authentication)) {
    throw 'Install the approved Microsoft.Graph.Authentication module in your own terminal first. See dashboard/README.md.'
}

Import-Module Microsoft.Graph.Authentication
try {
    Connect-MgGraph -TenantId $TenantId -Scopes 'ChatMessage.Send' -ContextScope Process -NoWelcome
    $uri = 'https://graph.microsoft.com/v1.0/chats/' + [Uri]::EscapeDataString($ChatId) + '/messages'
    $message = Get-Content -LiteralPath $messagePath -Raw
    $result = Invoke-MgGraphRequest -Method POST -Uri $uri -Body $message -ContentType 'application/json' -OutputType PSObject
    if (-not $result.id) { throw 'Graph did not return a message ID. Check the chat before trying again.' }
    Write-Host 'Teams accepted the message. Verify both images in your test chat.'
} catch {
    throw 'Teams delivery was not confirmed. Check the chat before retrying; an uncertain response can cause duplicate posts. Verify tenant consent, chat membership and permissions.'
} finally {
    Disconnect-MgGraph -ErrorAction SilentlyContinue | Out-Null
}