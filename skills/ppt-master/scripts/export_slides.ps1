param(
  [Parameter(Mandatory = $true)][string]$Pptx,
  [Parameter(Mandatory = $true)][string]$OutDir,
  [ValidateSet("png", "pdf", "both")][string]$Format = "png",
  [int]$Width = 1600,
  [int]$Height = 900
)

# Export slides with the locally installed PowerPoint (COM).
# Requires Windows + Microsoft PowerPoint. Does not modify the source file.

$ErrorActionPreference = "Stop"
$src = (Resolve-Path -LiteralPath $Pptx).Path
$out = [System.IO.Path]::GetFullPath($OutDir)
New-Item -ItemType Directory -Force -Path $out | Out-Null

$app = $null
$pres = $null
try {
  $app = New-Object -ComObject PowerPoint.Application
  # MsoTriState: msoTrue = -1 (a PowerShell [bool] cannot be cast to MsoTriState)
  $app.Visible = -1
  $pres = $app.Presentations.Open($src, $true, $false, $false)

  if ($Format -eq "png" -or $Format -eq "both") {
    $pngDir = Join-Path $out "slides"
    New-Item -ItemType Directory -Force -Path $pngDir | Out-Null
    $count = $pres.Slides.Count
    for ($i = 1; $i -le $count; $i++) {
      $file = Join-Path $pngDir ("slide{0:D2}.png" -f $i)
      $pres.Slides.Item($i).Export($file, "PNG", $Width, $Height)
    }
    Write-Output "PNG: $count slides -> $pngDir"
  }

  if ($Format -eq "pdf" -or $Format -eq "both") {
    $pdf = Join-Path $out ([System.IO.Path]::GetFileNameWithoutExtension($src) + ".pdf")
    $pres.SaveAs($pdf, 32)
    Write-Output "PDF: $pdf"
  }
}
finally {
  if ($pres -ne $null) {
    $pres.Close()
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($pres) | Out-Null
  }
  if ($app -ne $null) {
    $app.Quit()
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
  }
  [GC]::Collect()
}
