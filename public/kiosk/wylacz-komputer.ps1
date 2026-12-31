# GTM Bukowski - program pomocniczy stanowiska (Windows): wylaczanie komputera
# i drukowanie etykiet bez okna drukowania.
#
# Nasluchuje tylko na 127.0.0.1:47800 (z sieci nikt sie nie polaczy).
# POST /wylacz od strony aplikacji (naglowek Origin z listy ponizej)
# wylacza komputer po 5 sekundach. GET /ping odpowiada "ok", GET /wersja - wersje.
# GET /drukarki - lista drukarek Windows (JSON).
# POST /etykiety - JSON {printer, w, h, labels:[{no, line, date, client, items, qr?}]} (qr = wiersze "0101..")
#   drukuje etykiety (w x h mm, domyslnie 57 x 32) na wskazanej drukarce.
# GET /ustawienia, POST /ustawienia - ustawienia stanowiska pralni (JSON) zapisane w pliku obok programu.
# Instaluje go zainstaluj-wylaczanie.cmd (uruchamianie przy logowaniu do Windows).

param(
  [int]$Port = 47800,
  [string[]]$Origins = @("https://gtm-bukowski.vercel.app")
)

$Version = "9"
# ustawienia stanowiska pralni (pedal, drukarka etykiet) - przezywaja czyszczenie danych Chrome
$PrefsFile = Join-Path $PSScriptRoot "ustawienia-pralni.json"
Add-Type -AssemblyName System.Drawing

function Print-Labels($req) {
  $w = if ($req.w) { [double]$req.w } else { 57.0 }
  $h = if ($req.h) { [double]$req.h } else { 32.0 }
  $script:lbl = @($req.labels)
  $script:idx = 0
  $script:lw = $w; $script:lh = $h
  $pd = New-Object System.Drawing.Printing.PrintDocument
  $pd.PrinterSettings.PrinterName = [string]$req.printer
  if (-not $pd.PrinterSettings.IsValid) { throw "Nie ma drukarki: $($req.printer)" }
  $pd.DocumentName = "Etykiety pralni"
  $pd.PrintController = New-Object System.Drawing.Printing.StandardPrintController
  # rozmiar w setnych cala
  $ps = New-Object System.Drawing.Printing.PaperSize("Etykieta", [int][Math]::Round($w / 25.4 * 100), [int][Math]::Round($h / 25.4 * 100))
  $pd.DefaultPageSettings.PaperSize = $ps
  $pd.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
  $pd.OriginAtMargins = $false
  $pd.add_PrintPage({
    param($sender, $e)
    $g = $e.Graphics
    $g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit
    # punkt (0,0) = lewy gorny rog etykiety, nie obszaru druku drukarki
    $g.TranslateTransform(-[float]($e.PageSettings.HardMarginX * 0.254), -[float]($e.PageSettings.HardMarginY * 0.254))
    $L = $script:lbl[$script:idx]
    $x = 3.0; $cw = $script:lw - 6.0
    # kod QR (opcja administratora) w prawym dolnym rogu: tekst klienta i asortymentu wezszy
    $qr = @($L.qr | Where-Object { $_ })
    $qs = 17.0
    $tw = if ($qr.Count -gt 0) { $cw - $qs - 1.5 } else { $cw }
    $black = [System.Drawing.Brushes]::Black
    $fTop = New-Object System.Drawing.Font("Arial", 7.0, [System.Drawing.FontStyle]::Bold)
    $topH = $g.MeasureString("Ag", $fTop).Height
    # klient: najwiekszy rozmiar, ktory miesci sie w 2 wierszach (max 11 mm)
    $client = [string]$L.client
    # rozmiary (posciel, przescieradla, reczniki) w kolumnie: kazdy w osobnym wierszu, klient mniejszy
    $lines = ([string]$L.items).Split("`n").Count
    $col = $lines -gt 1; $many = $lines -gt 4
    $cMax = if ($many) { 5.0 } elseif ($col) { 7.0 } else { 10.0 }
    $size = if ($many) { 10.0 } elseif ($col) { 12.0 } else { 15.0 }
    while ($size -gt 7) {
      $f = New-Object System.Drawing.Font("Arial", $size, [System.Drawing.FontStyle]::Bold)
      $m = $g.MeasureString($client, $f, [int][Math]::Floor($tw))
      $one = $g.MeasureString($client, $f)
      $f.Dispose()
      if ($m.Height -le $cMax -and ($one.Width -le $tw -or $size -le 10)) { break }
      $size -= 1
    }
    $fC = New-Object System.Drawing.Font("Arial", $size, [System.Drawing.FontStyle]::Bold)
    $ch = [Math]::Min($cMax, $g.MeasureString($client, $fC, [int][Math]::Floor($tw)).Height)
    $items = [string]$L.items
    $itemPt = if ($many) { 5.8 } elseif ($col) { 7.0 } elseif ($items.Length -gt 60) { 6.5 } else { 7.5 }
    $fItems = New-Object System.Drawing.Font("Arial", $itemPt)
    $ih = [Math]::Min($(if ($many) { 15.0 } elseif ($col) { 13.0 } else { 8.0 }), $g.MeasureString($items, $fItems, [int][Math]::Floor($tw)).Height)
    # cala tresc na srodku etykiety w pionie, co najmniej 3 mm od gory i dolu
    $noH = if ($null -ne $L.no -and "$($L.no)" -ne "") { 4.8 } else { $topH }
    $total = $noH + 1.2 + $ch + 0.5 + $ih
    $y = [Math]::Max(3.0, ($script:lh - $total) / 2.0)
    if ($qr.Count -gt 0) { $y = 3.0 }  # z kodem QR tresc od gory, kod w prawym dolnym rogu
    # numer paczki w lewym gornym rogu, duza czcionka, zaraz za nim "-31/12 - 18:30"; trasa do prawej
    $no = if ($null -ne $L.no -and "$($L.no)" -ne "") { [string]$L.no } else { "" }
    $nx = $x; $rowH = $topH
    if ($no) {
      $fNo = New-Object System.Drawing.Font("Arial", 15.0, [System.Drawing.FontStyle]::Bold)
      $nm = $g.MeasureString($no, $fNo)
      $g.DrawString($no, $fNo, $black, ($x - 0.6), ($y - 0.6))
      $nx = $x + $nm.Width + 0.4
      $rowH = [Math]::Max($topH, $nm.Height - 1.2)
      $fNo.Dispose()
    }
    $ty = $y + $rowH - $topH
    $ds = [string]$L.date
    $dw = $g.MeasureString($ds, $fTop).Width
    $dx = if ($no) { $nx - 0.9 } else { $x - 0.6 }
    $g.DrawString($ds, $fTop, $black, $dx, $ty)
    $lx = $dx + $dw + 1.0
    $lw = [Math]::Max(1.0, ($x + $cw) - $lx)
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Far
    $sf.Trimming = [System.Drawing.StringTrimming]::EllipsisCharacter
    $sf.FormatFlags = [System.Drawing.StringFormatFlags]::NoWrap
    $g.DrawString(([string]$L.line).ToUpper(), $fTop, $black, (New-Object System.Drawing.RectangleF($lx, $ty, $lw, $topH)), $sf)
    $sf.Dispose()
    $y += $rowH + 0.2
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 0.4)
    $g.DrawLine($pen, $x, $y, ($x + $cw), $y)
    $y += 1.0
    $g.DrawString($client, $fC, $black, (New-Object System.Drawing.RectangleF($x, $y, $tw, $ch)))
    $y += $ch + 0.5
    $g.DrawString($items, $fItems, $black, (New-Object System.Drawing.RectangleF($x, $y, $tw, $ih)))
    if ($qr.Count -gt 0) {
      $n = $qr.Count; $mod = $qs / ($n + 4)
      $qx = $script:lw - 3.0 - $qs + 2 * $mod; $qy = $script:lh - 3.0 - $qs + 2 * $mod
      for ($r = 0; $r -lt $n; $r++) {
        $row = [string]$qr[$r]
        for ($c = 0; $c -lt $row.Length; $c++) {
          if ($row[$c] -eq [char]'1') { $g.FillRectangle($black, [float]($qx + $c * $mod), [float]($qy + $r * $mod), [float]($mod + 0.02), [float]($mod + 0.02)) }
        }
      }
    }
    $script:idx++
    $e.HasMorePages = $script:idx -lt $script:lbl.Count
  })
  $pd.Print()
  $pd.Dispose()
}

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
try { $listener.Start() } catch { exit 0 }  # juz dziala (port zajety)

while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $client.ReceiveTimeout = 3000
    $stream = $client.GetStream()
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
    $requestLine = $reader.ReadLine()
    if (-not $requestLine) { continue }

    $headers = @{}
    while ($true) {
      $line = $reader.ReadLine()
      if ($null -eq $line -or $line -eq "") { break }
      $i = $line.IndexOf(":")
      if ($i -gt 0) { $headers[$line.Substring(0, $i).Trim().ToLower()] = $line.Substring($i + 1).Trim() }
    }

    $parts = $requestLine.Split(" ")
    $method = $parts[0]
    $path = if ($parts.Length -gt 1) { $parts[1] } else { "/" }
    $origin = $headers["origin"]
    $allowed = [bool]$origin -and (($Origins -contains $origin) -or ($origin -match '^http://localhost(:\d+)?$'))

    $extra = ""
    if ($allowed) {
      $extra = "Access-Control-Allow-Origin: $origin`r`nAccess-Control-Allow-Methods: GET, POST, OPTIONS`r`nAccess-Control-Allow-Headers: Content-Type`r`nAccess-Control-Allow-Private-Network: true`r`nVary: Origin`r`n"
    }

    # tresc zapytania (aplikacja wysyla JSON zapisany samymi znakami ASCII, polskie litery jako \uXXXX)
    $reqBody = ""
    $len = 0
    if ($headers["content-length"]) { [int]::TryParse($headers["content-length"], [ref]$len) | Out-Null }
    if ($len -gt 0 -and $len -lt 1000000) {
      $buf = New-Object char[] $len; $got = 0
      while ($got -lt $len) { $n = $reader.Read($buf, $got, $len - $got); if ($n -le 0) { break }; $got += $n }
      $reqBody = New-Object string($buf, 0, $got)
    }

    $status = "404 Not Found"; $body = "nie ma"; $off = $false; $ctype = "text/plain"
    if ($method -eq "OPTIONS") { $status = "204 No Content"; $body = "" }
    elseif ($path -eq "/ping") { $status = "200 OK"; $body = "ok" }
    elseif ($path -eq "/wersja") { $status = "200 OK"; $body = $Version }
    elseif ($path -eq "/drukarki") {
      if ($allowed) {
        $names = @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters)
        $def = (New-Object System.Drawing.Printing.PrinterSettings).PrinterName
        $status = "200 OK"; $ctype = "application/json"
        $body = (@{ printers = $names; default = $def } | ConvertTo-Json -Compress)
      } else { $status = "403 Forbidden"; $body = "brak dostepu" }
    }
    elseif ($path -eq "/ustawienia") {
      if (-not $allowed) { $status = "403 Forbidden"; $body = "brak dostepu" }
      elseif ($method -eq "POST") {
        try { $null = $reqBody | ConvertFrom-Json; [System.IO.File]::WriteAllText($PrefsFile, $reqBody, [System.Text.Encoding]::ASCII); $status = "200 OK"; $body = "ok" }
        catch { $status = "400 Bad Request"; $body = "zle dane" }
      } else {
        $status = "200 OK"; $ctype = "application/json"
        $body = if (Test-Path $PrefsFile) { [System.IO.File]::ReadAllText($PrefsFile) } else { "{}" }
      }
    }
    elseif ($path -eq "/etykiety" -and $method -eq "POST") {
      if ($allowed) {
        try { Print-Labels ($reqBody | ConvertFrom-Json); $status = "200 OK"; $body = "ok" }
        catch { $status = "500 Internal Server Error"; $body = "Blad druku: " + $_.Exception.Message }
      } else { $status = "403 Forbidden"; $body = "brak dostepu" }
    }
    elseif ($path -eq "/wylacz" -and $method -eq "POST") {
      if ($allowed) { $status = "200 OK"; $body = "ok"; $off = $true }
      else { $status = "403 Forbidden"; $body = "brak dostepu" }
    }

    $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
    $head = "HTTP/1.1 $status`r`nContent-Type: $ctype; charset=utf-8`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n$extra`r`n"
    $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
    $stream.Write($hb, 0, $hb.Length)
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush()

    if ($off) { Start-Process -FilePath "shutdown.exe" -ArgumentList "/s", "/t", "5" -WindowStyle Hidden }
  } catch {
  } finally {
    $client.Close()
  }
}
