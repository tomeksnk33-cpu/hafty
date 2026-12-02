# GTM Bukowski - program pomocniczy stanowiska (Windows): wylaczanie komputera
# i drukowanie etykiet bez okna drukowania.
#
# Nasluchuje tylko na 127.0.0.1:47800 (z sieci nikt sie nie polaczy).
# POST /wylacz od strony aplikacji (naglowek Origin z listy ponizej)
# wylacza komputer po 5 sekundach. GET /ping odpowiada "ok", GET /wersja - wersje.
# GET /drukarki - lista drukarek Windows (JSON).
# POST /etykiety - JSON {printer, w, h, labels:[{line, date, client, items}]}
#   drukuje etykiety (w x h mm, domyslnie 57 x 32) na wskazanej drukarce.
# Instaluje go zainstaluj-wylaczanie.cmd (uruchamianie przy logowaniu do Windows).

param(
  [int]$Port = 47800,
  [string[]]$Origins = @("https://gtm-bukowski.vercel.app")
)

$Version = "2"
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
    $L = $script:lbl[$script:idx]
    $x = 2.0; $y = 1.5; $cw = $script:lw - 4.0
    $black = [System.Drawing.Brushes]::Black
    $fTop = New-Object System.Drawing.Font("Arial", 7.5, [System.Drawing.FontStyle]::Bold)
    $g.DrawString(([string]$L.line).ToUpper(), $fTop, $black, $x, $y)
    $ds = [string]$L.date
    $dw = $g.MeasureString($ds, $fTop).Width
    $g.DrawString($ds, $fTop, $black, ($x + $cw - $dw), $y)
    $y += 3.6
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 0.4)
    $g.DrawLine($pen, $x, $y, ($x + $cw), $y)
    $y += 0.8
    # klient: najwiekszy rozmiar, ktory miesci sie w 2 wierszach (max 13 mm)
    $client = [string]$L.client
    $size = 17.0
    while ($size -gt 7) {
      $f = New-Object System.Drawing.Font("Arial", $size, [System.Drawing.FontStyle]::Bold)
      $m = $g.MeasureString($client, $f, [int][Math]::Floor($cw))
      $one = $g.MeasureString($client, $f)
      $f.Dispose()
      if ($m.Height -le 13.0 -and ($one.Width -le $cw -or $size -le 11)) { break }
      $size -= 1
    }
    $fC = New-Object System.Drawing.Font("Arial", $size, [System.Drawing.FontStyle]::Bold)
    $rc = New-Object System.Drawing.RectangleF($x, $y, $cw, 13.0)
    $g.DrawString($client, $fC, $black, $rc)
    $ch = [Math]::Min(13.0, $g.MeasureString($client, $fC, [int][Math]::Floor($cw)).Height)
    $y += $ch + 0.5
    $items = [string]$L.items
    $itemPt = if ($items.Length -gt 60) { 6.5 } else { 8.0 }
    $fItems = New-Object System.Drawing.Font("Arial", $itemPt)
    $ri = New-Object System.Drawing.RectangleF($x, $y, $cw, ($script:lh - $y - 1.0))
    $g.DrawString($items, $fItems, $black, $ri)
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
