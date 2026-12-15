$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$mdFile = Get-ChildItem -LiteralPath 'D:\OmniSearch' -Filter '*.md' | Select-Object -First 1
$base = [System.IO.Path]::GetFileNameWithoutExtension($mdFile.Name)
$docx = Join-Path 'D:\OmniSearch' ($base + '_final.docx')
$zip = [System.IO.Compression.ZipFile]::OpenRead($docx)
$entry = $zip.Entries | Where-Object { $_.FullName -eq 'word/document.xml' }
$reader = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
$xml = $reader.ReadToEnd()
$reader.Dispose()
$zip.Dispose()

$text = $xml
$text = $text.Replace('</w:p>', "`r`n")
$text = $text.Replace('</w:tr>', "`r`n")
$text = $text.Replace('</w:tc>', ' | ')
$text = [regex]::Replace($text, '<[^>]+>', '')
$text = [System.Net.WebUtility]::HtmlDecode($text)

$lines = $text -split '\r?\n'
$clean = New-Object System.Collections.ArrayList
foreach ($line in $lines) {
    $t = $line.TrimEnd()
    if ($t.Trim().Length -gt 0) { [void]$clean.Add($t) }
}

Set-Content -LiteralPath 'D:\OmniSearch\tmp_docx_check.txt' -Value $clean -Encoding UTF8
Write-Output ('lines: ' + $clean.Count)
