[CmdletBinding()]
param(
    [switch]$Import,
    [string]$ExpectedSha256
)

$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Run this setup on Windows as the browser user.' }
$directory = Join-Path $PSScriptRoot 'frontend\.tls'
foreach ($file in 'careplus-local-ca.pem', 'localhost.pem', 'localhost-key.pem') {
    if (!(Test-Path -LiteralPath (Join-Path $directory $file) -PathType Leaf)) {
        throw "Missing frontend/.tls/$file. See the Windows HTTPS setup in README.md."
    }
}

# Keep the verified public object in memory through the prompt and store write.
$root = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new(
    (Join-Path $directory 'careplus-local-ca.pem'))
$hash = [System.Security.Cryptography.SHA256]::Create()
try {
    $fingerprint = [BitConverter]::ToString($hash.ComputeHash($root.RawData)).Replace('-', '')
} finally {
    $hash.Dispose()
}
$constraints = $root.Extensions['2.5.29.19']
$usage = $root.Extensions['2.5.29.15']
if ($root.HasPrivateKey -or $root.Subject -cne 'CN=CarePlus Local TLS CA' -or
    !$constraints.CertificateAuthority -or !$constraints.HasPathLengthConstraint -or
    $constraints.PathLengthConstraint -ne 0 -or
    !($usage.KeyUsages -band [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyCertSign)) {
    throw 'Unexpected CarePlus CA identity or signing constraints. Nothing imported.'
}
$verified = & node (Join-Path $PSScriptRoot 'check-local-tls.mjs') --files-only
if ($LASTEXITCODE -ne 0 -or $verified -cne $fingerprint) {
    throw 'Certificate, hostname, dates, signature or key validation failed. Nothing imported.'
}
Write-Host "Validated local chain and matching server key. CA SHA-256 $fingerprint"
if ($Import -or $ExpectedSha256) {
    $expected = $ExpectedSha256 -replace '[: ]', ''
    if ($expected -notmatch '^[0-9A-Fa-f]{64}$' -or $expected -ne $fingerprint) {
        throw 'Supply the independently approved CarePlus CA SHA-256 fingerprint. Missing or mismatched fingerprint.'
    }
}

function Test-CarePlusRoot([string]$Scope) {
    $path = "Cert:\$Scope\Root\$($root.Thumbprint)"
    if (!(Test-Path -LiteralPath $path)) { return $false }
    $stored = Get-Item -LiteralPath $path
    return [Convert]::ToBase64String($stored.RawData) -ceq [Convert]::ToBase64String($root.RawData)
}
foreach ($scope in 'CurrentUser', 'LocalMachine') {
    if (Test-CarePlusRoot $scope) {
        Write-Host "Exact CA already present in $scope\Root. No change needed. Run the live HTTPS check."
        return
    }
}
if (!$Import) {
    Write-Warning 'CarePlus root absent. Check only, no changes made. See README.md before importing.'
    return
}
Write-Warning 'Root trust applies to all sites for this Windows account. Proceed only with an independently approved signing authority.'
if ((Read-Host 'Type TRUST CAREPLUS to add this CA to CurrentUser\Root') -cne 'TRUST CAREPLUS') {
    Write-Host 'Cancelled. Nothing imported.'
    return
}
$store = [System.Security.Cryptography.X509Certificates.X509Store]::new('Root', 'CurrentUser')
try {
    $store.Open('ReadWrite')
    $store.Add($root)
} finally {
    $store.Close()
}
if (!(Test-CarePlusRoot 'CurrentUser')) { throw 'Could not verify the imported root. Check Windows trust policy.' }
Write-Host 'Verified the CarePlus CA in CurrentUser\Root. Restart browsers and development servers, then run the live check.'
