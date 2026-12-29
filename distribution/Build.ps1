# Run from PowerShell 7 on Windows. This script is for maintainers only.
[CmdletBinding()]
param([switch]$PackageOnly, [string]$ReleaseDirectory = (Join-Path $PSScriptRoot '../release'))
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName System.Drawing, System.IO.Compression, System.IO.Compression.FileSystem
$project = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content -LiteralPath "$project\extension\manifest.json" -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable
$version = $manifest.version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected x.y.z version' }
$public = (Get-Content -LiteralPath "$PSScriptRoot\public-key.txt" -Raw).Trim()
$publicBytes = [Convert]::FromBase64String($public)
$rsa = [Security.Cryptography.RSA]::Create()
try {
    $len = 0
    $rsa.ImportSubjectPublicKeyInfo($publicBytes, [ref]$len)
    if ($len -ne $publicBytes.Length) { throw 'Invalid extension key.' }
} finally { $rsa.Dispose() }
$hash = [Security.Cryptography.SHA256]::HashData($publicBytes)
$id = -join ($hash[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
$work = Join-Path $PSScriptRoot '.work'
$out = [IO.Path]::GetFullPath($ReleaseDirectory)
foreach ($dir in @($work,$out)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    if ((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link at $dir" }
}
$utf8 = [Text.UTF8Encoding]::new($false)
$baseName = "川大选课程序-$version"
$exeName = "$baseName-安装向导.exe"
$zipName = "$baseName-手动安装.zip"
$manifest.key = $public
$manifest.icons = [ordered]@{'16'='icon16.png';'32'='icon32.png';'48'='icon48.png';'128'='icon128.png'}
$manifest.action.default_icon = $manifest.icons

# Draw a native calendar icon at each required size. No external image sources.
function New-CalendarOutline([float]$x, [float]$y, [float]$width, [float]$radius) {
    $p = [Drawing.Drawing2D.GraphicsPath]::new()
    $d = 2 * $radius
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc(($x+$width-$d), $y, $d, $d, 270, 90)
    $p.AddArc(($x+$width-$d), ($y+$width-$d), $d, $d, 0, 90)
    $p.AddArc($x, ($y+$width-$d), $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}
function New-CalendarIcon([int]$size) {
    $img = [Drawing.Bitmap]::new($size,$size)
    $g = [Drawing.Graphics]::FromImage($img)
    $brush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#315BE8'))
    $pen = [Drawing.Pen]::new([Drawing.Color]::White, 2.4)
    $bg = New-CalendarOutline 0 0 40 11
    $fg = New-CalendarOutline 9 10 22 4
    $ms = [IO.MemoryStream]::new()
    try {
        $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::Half
        $g.ScaleTransform(($size/40), ($size/40))
        $g.FillPath($brush,$bg)
        $pen.StartCap = $pen.EndCap = [Drawing.Drawing2D.LineCap]::Round
        $pen.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
        $g.DrawPath($pen,$fg)
        $g.DrawLine($pen,14,7,14,13)
        $g.DrawLine($pen,26,7,26,13)
        $g.DrawLine($pen,9,17,31,17)
        $pen.Color = [Drawing.ColorTranslator]::FromHtml('#ABF3DC')
        $g.DrawLines($pen,[Drawing.Point[]]@([Drawing.Point]::new(15,24),[Drawing.Point]::new(18,27),[Drawing.Point]::new(25,21)))
        $img.Save($ms,[Drawing.Imaging.ImageFormat]::Png)
        return ,$ms.ToArray()
    } finally { foreach($o in @($g,$img,$pen,$brush,$bg,$fg,$ms)) { $o.Dispose() } }
}
function Write-ReleaseZip([string]$path, [Collections.IDictionary]$files) {
    $stream = [IO.File]::Create($path)
    $zip = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$false,$utf8)
    try {
        foreach ($name in $files.Keys) {
            $entry = $zip.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
            $entry.LastWriteTime = [DateTimeOffset]::new(2025,1,1,0,0,0,[TimeSpan]::Zero)
            $s = $entry.Open()
            try {
                [byte[]]$bytes = $files[$name]
                $s.Write($bytes,0,$bytes.Length)
            } finally { $s.Dispose() }
        }
    } finally { $zip.Dispose(); $stream.Dispose() }
    $read = [IO.Compression.ZipFile]::OpenRead($path)
    try {
        if ($read.Entries.Count -ne $files.Count) { throw 'Wrong file count' }
        foreach ($e in $read.Entries) {
            $s = $e.Open()
            try {
                if (!$files.Contains($e.FullName) -or
                    (Get-FileHash -InputStream $s).Hash -ne [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([byte[]]$files[$e.FullName]))) {
                    throw "Integrity check failed for $($e.FullName)"
                }
            } finally { $s.Dispose() }
        }
    } finally { $read.Dispose() }
}
$core = [ordered]@{'extension/manifest.json'=$utf8.GetBytes(($manifest | ConvertTo-Json -Depth 12))}
foreach ($name in 'confirm.js','launch.js','mark.svg','panel.js','plan.js','planner.css','planner.html','planner.js','prepare.js','reader.js','runner.js','schedule.js','worker.js') {
    $core["extension/$name"] = [IO.File]::ReadAllBytes("$project\extension\$name")
}
foreach ($n in 16,32,48,128) { $core["extension/icon$n.png"] = New-CalendarIcon $n }
$demo = [IO.File]::ReadAllText("$project\demo\index.html").Replace('../extension/','./extension/')
$manual = [ordered]@{'先读我.html'=[IO.File]::ReadAllBytes("$PSScriptRoot\guide.html");'离线演示.html'=$utf8.GetBytes($demo)}
$payload = [ordered]@{'planner.ico'=[IO.File]::ReadAllBytes("$project\planner.ico")}
foreach ($name in $core.Keys) {
    $manual[$name] = $core[$name]
    $payload[$name] = $core[$name]
}
foreach ($name in $manual.Keys) {
    if ($name -match '\.(html|js|css|svg|json)$') {
        $content = $utf8.GetString($manual[$name])
        if ($content -match '(?i)([A-Z]:\\(?:users|idea)\\|-----BEGIN .*PRIVATE KEY|chrome-extension://[a-p]{32}|[0-8]\d{8}_\d{2}\b|[a-zA-Z0-9_+.-]+@[\w-]+\.[\w.-]+)') {
            throw "Review local data in $name before distribution."
        }
    }
}
Write-ReleaseZip "$work\$zipName" $manual
Write-ReleaseZip "$work\Payload.zip" $payload
Write-Output "Extension $id  v$version, $($core.Count) files. ZIP round-trip verified."
$cs = @"
using System.Reflection;
[assembly: AssemblyTitle("川大选课程序 · 安装向导")]
[assembly: AssemblyProduct("川大选课程序")]
[assembly: AssemblyDescription("为当前用户准备本地 Edge 扩展和桌面入口")]
[assembly: AssemblyVersion("$version.0")]
[assembly: AssemblyFileVersion("$version.0")]
internal static class BuildInfo {
    internal const string Version = "$version";
    internal const string ExtensionId = "$id";
    internal const string PublicKey = "$public";
}
"@
[IO.File]::WriteAllText("$work\BuildInfo.cs",$cs,$utf8)
if ($PackageOnly) { return }
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (!(Test-Path -LiteralPath $compiler)) { $compiler = "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" }
$common = @('/nologo','/optimize+','/debug-','/codepage:65001','/platform:anycpu',
    '/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll','/r:Microsoft.CSharp.dll',
    '/r:System.Web.Extensions.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll',
    "/resource:$work\Payload.zip,Payload.zip","$work\BuildInfo.cs","$PSScriptRoot\Deployment.cs")
& $compiler '/target:exe' "/out:$work\DeploymentTests.exe" @common "$PSScriptRoot\DeploymentTests.cs"
if ($LASTEXITCODE -ne 0) { throw 'Test compilation failed' }
& "$work\DeploymentTests.exe"
if ($LASTEXITCODE -ne 0) { throw 'Installation test failed' }
& $compiler '/target:winexe' "/win32icon:$project\planner.ico" "/out:$work\$exeName" @common "$PSScriptRoot\Setup.cs"
if ($LASTEXITCODE -ne 0) { throw 'Setup compilation failed' }
foreach ($name in @($zipName, $exeName)) {
    Copy-Item -LiteralPath "$work\$name" -Destination "$out\$name" -Force
    if ((Get-FileHash -LiteralPath "$work\$name").Hash -ne (Get-FileHash -LiteralPath "$out\$name").Hash) { throw 'Release copy failed' }
}
$checks = foreach ($name in @($zipName, $exeName)) {
    (Get-FileHash -LiteralPath "$out\$name").Hash.ToLowerInvariant() + '  ' + $name
}
[IO.File]::WriteAllLines("$out\SHA256SUMS.txt",[string[]]$checks,$utf8)
Write-Output $checks
