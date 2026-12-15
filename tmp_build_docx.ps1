$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$mdFile = Get-ChildItem -LiteralPath 'D:\OmniSearch' -Filter '*.md' | Select-Object -First 1
if (-not $mdFile) { throw 'Markdown file not found' }
$mdPath  = $mdFile.FullName
$base    = [System.IO.Path]::GetFileNameWithoutExtension($mdFile.Name)
$outPath = Join-Path 'D:\OmniSearch' ($base + '_final.docx')

$md = [System.IO.File]::ReadAllText($mdPath, [System.Text.Encoding]::UTF8)
$lines = $md -split "\r?\n"

function Esc([string]$s) {
    return $s.Replace('&', '&amp;').Replace('<', '&lt;').Replace('>', '&gt;')
}

# Inline markup: **bold** and `code`.
function Runs([string]$text, [bool]$forceBold) {
    $out = ''
    $pattern = '(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)'
    $parts = [regex]::Split($text, $pattern)

    foreach ($part in $parts) {
        if ($part -eq '') { continue }
        $bold = $forceBold
        $italic = $false
        $code = $false
        $content = $part

        if ($part.Length -ge 4 -and $part.StartsWith('**') -and $part.EndsWith('**')) {
            $content = $part.Substring(2, $part.Length - 4)
            $bold = $true
        } elseif ($part.Length -ge 2 -and $part.StartsWith('*') -and $part.EndsWith('*')) {
            $content = $part.Substring(1, $part.Length - 2)
            $italic = $true
        } elseif ($part.Length -ge 2 -and $part.StartsWith('`') -and $part.EndsWith('`')) {
            $content = $part.Substring(1, $part.Length - 2)
            $code = $true
        }

        if ($bold -or $italic -or $code) {
            $rpr = '<w:rPr>'
            if ($bold) { $rpr += '<w:b/>' }
            if ($italic) { $rpr += '<w:i/>' }
            if ($code) { $rpr += '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="24"/><w:szCs w:val="24"/>' }
            $rpr += '</w:rPr>'
            $out += '<w:r>' + $rpr + '<w:t xml:space="preserve">' + (Esc $content) + '</w:t></w:r>'
        } else {
            $out += '<w:r><w:t xml:space="preserve">' + (Esc $content) + '</w:t></w:r>'
        }
    }

    return $out
}

function Para([string]$text, [string]$style, [string]$extra, [bool]$bold) {
    $ppr = ''
    if ($style -ne '' -or $extra -ne '') {
        $ppr = '<w:pPr>'
        if ($style -ne '') { $ppr += '<w:pStyle w:val="' + $style + '"/>' }
        $ppr += $extra
        $ppr += '</w:pPr>'
    }
    return '<w:p>' + $ppr + (Runs $text $bold) + '</w:p>'
}

$pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'

function TableXml($rows) {
    if (-not $rows -or $rows.Count -eq 0) { return '' }

    $cols = 0
    foreach ($r in $rows) { if ($r.Count -gt $cols) { $cols = $r.Count } }
    if ($cols -eq 0) { return '' }

    $total = 9600
    $cellW = [int]($total / $cols)

    $borders = '<w:tblBorders>' +
        '<w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
        '<w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
        '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
        '<w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
        '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
        '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
        '</w:tblBorders>'

    $grid = ''
    for ($c = 0; $c -lt $cols; $c++) { $grid += '<w:gridCol w:w="' + $cellW + '"/>' }

    $tbl = '<w:tbl><w:tblPr><w:tblW w:w="' + $total + '" w:type="dxa"/>' +
        '<w:tblLayout w:type="fixed"/>' + $borders +
        '<w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/>' +
        '<w:bottom w:w="40" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar>' +
        '</w:tblPr><w:tblGrid>' + $grid + '</w:tblGrid>'

    for ($ri = 0; $ri -lt $rows.Count; $ri++) {
        $row = $rows[$ri]
        $isHeader = ($ri -eq 0)
        $trPr = ''
        if ($isHeader) { $trPr = '<w:trPr><w:tblHeader/></w:trPr>' }

        $cellsXml = ''
        for ($ci = 0; $ci -lt $cols; $ci++) {
            $value = ''
            if ($ci -lt $row.Count) { $value = [string]$row[$ci] }

            $shd = ''
            if ($isHeader) { $shd = '<w:shd w:val="clear" w:color="auto" w:fill="E7E7E7"/>' }

            $cellsXml += '<w:tc><w:tcPr><w:tcW w:w="' + $cellW + '" w:type="dxa"/>' + $shd + '</w:tcPr>' +
                '<w:p><w:pPr><w:pStyle w:val="TableText"/></w:pPr>' +
                (Runs $value $isHeader) + '</w:p></w:tc>'
        }

        $tbl += '<w:tr>' + $trPr + $cellsXml + '</w:tr>'
    }

    $tbl += '</w:tbl>'
    return $tbl
}

$body = ''
$titleMode = $true
$pendingBreak = $false
$anyContent = $false

# Small top margin for the title page.
$body += '<w:p><w:pPr><w:spacing w:before="1800" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:p>'

$i = 0
while ($i -lt $lines.Count) {
    $trimmed = $lines[$i].Trim()

    if ($trimmed -eq '') { $i++; continue }

    if ($trimmed -eq '---') {
        $pendingBreak = $true
        $i++
        continue
    }

    if ($trimmed.StartsWith('# ')) {
        if ($anyContent) { $body += $pageBreak }
        $pendingBreak = $false
        $titleMode = $false
        $anyContent = $true
        $body += Para ($trimmed.Substring(2).Trim()) 'Heading1' '' $false
        $i++
        continue
    }

    if ($trimmed.StartsWith('## ')) {
        if ($pendingBreak) { $body += $pageBreak; $pendingBreak = $false }
        $anyContent = $true
        $body += Para ($trimmed.Substring(3).Trim()) 'Heading2' '' $false
        $i++
        continue
    }

    if ($trimmed.StartsWith('### ')) {
        if ($pendingBreak) { $body += $pageBreak; $pendingBreak = $false }
        $anyContent = $true
        $body += Para ($trimmed.Substring(4).Trim()) 'Heading3' '' $false
        $i++
        continue
    }

    if ($trimmed.StartsWith('|')) {
        $tableLines = @()
        while ($i -lt $lines.Count -and $lines[$i].Trim().StartsWith('|')) {
            $tableLines += $lines[$i].Trim()
            $i++
        }

        $rows = @()
        foreach ($tl in $tableLines) {
            if ($tl -match '^\|[\s\-:|]+\|$') { continue }
            $inner = $tl.Trim('|')
            $cells = @()
            foreach ($c in $inner.Split('|')) { $cells += $c.Trim() }
            $rows += ,$cells
        }

        if ($pendingBreak) { $body += $pageBreak; $pendingBreak = $false }
        $body += TableXml $rows
        $body += '<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:p>'
        $anyContent = $true
        continue
    }

    if ($trimmed.StartsWith('- ') -or $trimmed.StartsWith('* ')) {
        if ($pendingBreak) { $body += $pageBreak; $pendingBreak = $false }
        $text = [char]0x2022 + ' ' + $trimmed.Substring(2).Trim()
        $body += Para $text '' '<w:ind w:left="720" w:hanging="360"/><w:spacing w:after="60"/>' $false
        $anyContent = $true
        $i++
        continue
    }

    if ($trimmed -match '^\d+\.\s') {
        if ($pendingBreak) { $body += $pageBreak; $pendingBreak = $false }
        $body += Para $trimmed '' '<w:ind w:left="709" w:hanging="360"/><w:spacing w:after="60"/>' $false
        $anyContent = $true
        $i++
        continue
    }

    if ($titleMode) {
        $extra = '<w:ind w:firstLine="0"/><w:jc w:val="center"/><w:spacing w:after="120"/>'
        $bold = $trimmed -like '*OMNISEARCH*'
        $body += Para $trimmed '' $extra $bold
    } else {
        if ($pendingBreak) { $body += $pageBreak; $pendingBreak = $false }
        $body += Para $trimmed '' '' $false
    }

    $anyContent = $true
    $i++
}

$sectPr = '<w:sectPr>' +
    '<w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/>' +
    '</w:sectPr>'

$documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<w:body>' + $body + $sectPr + '</w:body></w:document>'

$stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults>' +
    '<w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>' +
    '<w:sz w:val="28"/><w:szCs w:val="28"/><w:lang w:val="ru-RU"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
    '<w:pPr><w:jc w:val="both"/><w:ind w:firstLine="709"/></w:pPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/>' +
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' +
    '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="240" w:line="360" w:lineRule="auto"/>' +
    '<w:jc w:val="center"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="0"/></w:pPr>' +
    '<w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/>' +
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' +
    '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120" w:line="360" w:lineRule="auto"/>' +
    '<w:ind w:firstLine="0"/><w:outlineLvl w:val="1"/></w:pPr>' +
    '<w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/>' +
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' +
    '<w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100" w:line="360" w:lineRule="auto"/>' +
    '<w:ind w:firstLine="0"/><w:outlineLvl w:val="2"/></w:pPr>' +
    '<w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/>' +
    '<w:basedOn w:val="Normal"/>' +
    '<w:pPr><w:jc w:val="left"/><w:ind w:firstLine="0"/>' +
    '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
    '<w:rPr><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>' +
    '</w:styles>'

$contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    '</Types>'

$rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
    '</Relationships>'

$docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>'

$coreXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    '<dc:title>OmniSearch</dc:title>' +
    '<dc:creator>OmniSearch</dc:creator>' +
    '<cp:lastModifiedBy>OmniSearch</cp:lastModifiedBy>' +
    '<dcterms:created xsi:type="dcterms:W3CDTF">2026-12-13T00:00:00Z</dcterms:created>' +
    '<dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-13T00:00:00Z</dcterms:modified>' +
    '</cp:coreProperties>'

$appXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
    '<Application>Microsoft Office Word</Application>' +
    '</Properties>'

if (Test-Path -LiteralPath $outPath) { Remove-Item -LiteralPath $outPath -Force }

$utf8 = New-Object System.Text.UTF8Encoding($false)
$fs = [System.IO.File]::Open($outPath, [System.IO.FileMode]::CreateNew)
$zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create)

function AddEntry($archive, $name, $content) {
    $entry = $archive.CreateEntry($name, [System.IO.Compression.CompressionLevel]::Optimal)
    $stream = $entry.Open()
    $writer = New-Object System.IO.StreamWriter($stream, $utf8)
    $writer.Write($content)
    $writer.Flush()
    $writer.Dispose()
    $stream.Dispose()
}

AddEntry $zip '[Content_Types].xml' $contentTypes
AddEntry $zip '_rels/.rels' $rootRels
AddEntry $zip 'word/document.xml' $documentXml
AddEntry $zip 'word/styles.xml' $stylesXml
AddEntry $zip 'word/_rels/document.xml.rels' $docRels
AddEntry $zip 'docProps/core.xml' $coreXml
AddEntry $zip 'docProps/app.xml' $appXml

$zip.Dispose()
$fs.Dispose()

# Verify: package opens and XML is well-formed.
$checkZip = [System.IO.Compression.ZipFile]::OpenRead($outPath)
foreach ($entry in $checkZip.Entries) {
    if ($entry.FullName.EndsWith('.xml') -or $entry.FullName.EndsWith('.rels')) {
        $reader = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
        $content = $reader.ReadToEnd()
        $reader.Dispose()
        [void][xml]$content
    }
}
$entryCount = $checkZip.Entries.Count
$checkZip.Dispose()

Write-Output ('OK: parts=' + $entryCount + ' bytes=' + (Get-Item -LiteralPath $outPath).Length)
