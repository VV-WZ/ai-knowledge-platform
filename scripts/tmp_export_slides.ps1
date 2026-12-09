$ErrorActionPreference = 'Stop'
$root = 'd:\快速入门\.tmp-decks'
$outRoot = 'd:\快速入门\docs\reference-analysis\_slides'
New-Item -ItemType Directory -Force -Path $outRoot | Out-Null
$files = @(
  @{ Name = 'MCOP'; Path = Join-Path $root 'mcop.pptx' },
  @{ Name = 'MSRS-SLAM'; Path = Join-Path $root 'msrs.pptx' },
  @{ Name = 'Swarm-Tracker'; Path = Join-Path $root 'swarm.pptx' }
)
$ppt = New-Object -ComObject PowerPoint.Application
$result = @()
foreach ($f in $files) {
  $dir = Join-Path $outRoot $f.Name
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Write-Output ("Opening " + $f.Path)
  $pres = $ppt.Presentations.Open($f.Path, $true, $false, $false)
  $count = $pres.Slides.Count
  $pres.Export($dir, 'PNG', 1600, 900)
  $result += [pscustomobject]@{ Deck = $f.Name; Slides = $count; OutDir = $dir }
  $pres.Close()
}
$ppt.Quit()
$result | ConvertTo-Json -Depth 3 | Out-File -Encoding utf8 (Join-Path $outRoot 'export-summary.json')
$result | Format-Table -AutoSize
