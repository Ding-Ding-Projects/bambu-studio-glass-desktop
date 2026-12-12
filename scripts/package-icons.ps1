# Export the approved transparent artwork for browsers and Windows shell views.
# SPDX-License-Identifier: AGPL-3.0-only
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$art = [Drawing.Image]::FromFile((Join-Path $root 'design/brand/glass.png'))
$brand = Join-Path $root 'app/ui/brand'
[void][IO.Directory]::CreateDirectory($brand)
$frames = [ordered]@{}
try {
  foreach ($size in @(16, 20, 24, 32, 40, 48, 64, 96, 128, 180, 192, 256, 512)) {
    $image = [Drawing.Bitmap]::new($size, $size, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [Drawing.Graphics]::FromImage($image)
    $buffer = [IO.MemoryStream]::new()
    try {
      $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $scale = $size / [math]::Max($art.Width, $art.Height)
      $w = [math]::Round($art.Width * $scale)
      $h = [math]::Round($art.Height * $scale)
      $graphics.DrawImage($art, [Drawing.Rectangle]::new(($size - $w) / 2, ($size - $h) / 2, $w, $h))
      $image.Save($buffer, [Drawing.Imaging.ImageFormat]::Png)
      $png = $buffer.ToArray()
      if ($size -in 32, 64, 180, 192, 256, 512) {
        [IO.File]::WriteAllBytes((Join-Path $brand "glass-$size.png"), $png)
      }
      if ($size -notin 180, 192, 512) { $frames.Add($size, $png) }
    } finally {
      $buffer.Dispose()
      $graphics.Dispose()
      $image.Dispose()
    }
  }
} finally { $art.Dispose() }

# ICO directory entries point to PNG frames. A dimension of zero encodes 256.
$ico = [IO.BinaryWriter]::new([IO.File]::Create((Join-Path $brand 'glass.ico')))
try {
  $ico.Write([uint16]0)
  $ico.Write([uint16]1)
  $ico.Write([uint16]$frames.Count)
  $offset = 6 + $frames.Count * 16
  foreach ($frame in $frames.GetEnumerator()) {
    $ico.Write([byte]($frame.Key % 256))
    $ico.Write([byte]($frame.Key % 256))
    $ico.Write([uint16]0)
    $ico.Write([uint16]1)
    $ico.Write([uint16]32)
    $ico.Write([uint32]$frame.Value.Length)
    $ico.Write([uint32]$offset)
    $offset += $frame.Value.Length
  }
  foreach ($frame in $frames.Values) { $ico.Write([byte[]]$frame) }
} finally { $ico.Dispose() }
