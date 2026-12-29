# Run after Build.ps1 on Windows with PowerShell 7. No files are executed here.
[CmdletBinding()]
param(
    [string]$Tag,
    [string]$ReleaseDirectory = (Join-Path $PSScriptRoot '../release')
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$manifest = Get-Content -LiteralPath "$PSScriptRoot/../extension/manifest.json" -Raw -Encoding utf8 | ConvertFrom-Json
$version = $manifest.version
if ($version -cnotmatch '^[0-9]+\.[0-9]+\.[0-9]+$' -or ($PSBoundParameters.ContainsKey('Tag') -and $Tag -cne "v$version")) {
    throw 'Release tag and extension version do not match.'
}
$prefix = "川大选课程序-$version"
$zipName = "$prefix-手动安装.zip"
$exeName = "$prefix-安装向导.exe"
$names = @($zipName, $exeName, 'SHA256SUMS.txt')
$files = @(Get-ChildItem -LiteralPath $ReleaseDirectory -Force)
if ($files.Count -ne $names.Count) { throw 'Expected exactly three release assets.' }
foreach ($item in $files) {
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $item.Name -cnotin $names -or !$item.Length) {
        throw 'Unexpected release file, directory or link.'
    }
}
$checks = @(Get-Content -LiteralPath "$ReleaseDirectory/SHA256SUMS.txt" -Encoding utf8)
if ($checks.Count -ne 2) { throw 'Expected exactly two SHA-256 checksums.' }
foreach ($name in @($zipName, $exeName)) {
    $digest = (Get-FileHash -LiteralPath "$ReleaseDirectory/$name" -Algorithm SHA256).Hash.ToLowerInvariant()
    if ("$digest  $name" -cnotin $checks) { throw "Checksum mismatch for $name." }
}
function Assert-Portable([string]$Content) {
    if ($Content -match '(?i)\b[A-Z]:[\\/]+(?:Users|idea|a|work|workspace|actions-runner)[\\/]|/(?:Users|home)/[^/]+/|-----BEGIN [^-]*PRIVATE KEY-----') {
        throw 'Release contains a local path or private key marker.'
    }
}
$exe = (Get-Item -LiteralPath "$ReleaseDirectory/$exeName").FullName
if ([Diagnostics.FileVersionInfo]::GetVersionInfo($exe).FileVersion -cne "$version.0") {
    throw 'Installer version does not match the extension.'
}
$bytes = [IO.File]::ReadAllBytes($exe)
Assert-Portable ([Text.Encoding]::UTF8.GetString($bytes))
Assert-Portable ([Text.Encoding]::Unicode.GetString($bytes))

$archive = [IO.Compression.ZipFile]::OpenRead((Get-Item -LiteralPath "$ReleaseDirectory/$zipName").FullName)
try {
    $entries = $archive.Entries.FullName
    foreach ($name in '先读我.html', '离线演示.html', 'extension/manifest.json') {
        if ($name -cnotin $entries) { throw "Missing ZIP entry $name." }
    }
    if (@($entries | Sort-Object -Unique).Count -ne $entries.Count) { throw 'Duplicate ZIP entry.' }
    foreach ($item in $archive.Entries) {
        if ($item.FullName -cnotmatch '^(?:先读我\.html|离线演示\.html|extension/[A-Za-z0-9_-]+\.(?:json|js|html|css|png|svg))$') {
            throw 'Unexpected file in manual installation ZIP.'
        }
        if ($item.FullName.EndsWith('.png')) { continue }
        $reader = [IO.StreamReader]::new($item.Open(), [Text.Encoding]::UTF8)
        try { $text = $reader.ReadToEnd() } finally { $reader.Dispose() }
        Assert-Portable $text
        if ($item.FullName -ceq 'extension/manifest.json' -and ($text | ConvertFrom-Json).version -cne $version) {
            throw 'Packaged manifest version does not match the source.'
        }
    }
} finally { $archive.Dispose() }
Write-Output "Verified version $version, release filenames, checksums and package contents."
