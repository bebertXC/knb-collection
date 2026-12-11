# Encyclopédie One Piece (cartes françaises) :
#  1. séries et cartes : liste officielle française de Bandai (fr.onepiece-cardgame.com)
#  2. cotes : guide des prix public Cardmarket (jeu n° 18)
#  3. scellé : catalogue public Cardmarket, rattaché aux séries sorties en français
# Écrit data/op/index.json, data/op/<bloc>.json, data/op/search.json, data/op/sealed.json.
# Fonctionne avec Windows PowerShell 5.1 et PowerShell 7 (GitHub Actions).
param([string]$Root = (Split-Path $PSScriptRoot -Parent))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$utf8 = New-Object Text.UTF8Encoding($false)
$D = Join-Path $Root 'data/op'
if (-not (Test-Path $D)) { [void](New-Item -ItemType Directory -Path $D) }
$http = New-Object System.Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(120)
[void]$http.DefaultRequestHeaders.UserAgent.ParseAdd('knb-collection-updater/1.0')
function Get-Text([string]$u) { $http.GetStringAsync($u).GetAwaiter().GetResult() }
function Write-Json([string]$p, $o) { [IO.File]::WriteAllText($p, (ConvertTo-Json -InputObject $o -Depth 14 -Compress), $utf8) }
function Dec([string]$s) {
  # le site encode parfois deux fois (&amp;apos;)
  $s = [Net.WebUtility]::HtmlDecode([Net.WebUtility]::HtmlDecode($s))
  return ($s -replace '\s+', ' ').Trim()
}
function Strip([string]$s) { Dec (($s -replace '<br\s*/?>', "`n") -replace '<[^>]+>', '') }
$today = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd')
$BASE = 'https://fr.onepiece-cardgame.com'
$small = @('de', 'du', 'des', 'la', 'le', 'les', 'et', 'au', 'aux', 'sur', 'en', 'pour', 'à', 'a', 'dans', 'comme', 'vos', 'vous', 'nos', 'un', 'une')

# Titre officiel en capitales -> « La Domination de Dieu »
function Nice([string]$t) {
  $i = 0
  $w = foreach ($x in ($t -split ' ')) {
    $o = $x
    if ($x.Length -gt 1 -and $x -ceq $x.ToUpper() -and $x -match '\p{Lu}') {
      $lo = $x.ToLower()
      if ($i -gt 0 -and $small -contains $lo) { $o = $lo }
      else {
        # L'HÉRITAGE -> L'Héritage, ROUGE/NOIR -> Rouge/Noir
        $o = [regex]::Replace($lo, "(^|[/'\-])(\p{Ll})", { param($m) $m.Groups[1].Value + $m.Groups[2].Value.ToUpper() })
        # L'Île en début de titre, mais « Mer d'Azur » au milieu
        if ($i -gt 0 -and $o -match "^[LD]'") { $o = $o.Substring(0, 1).ToLower() + $o.Substring(1) }
        if ($i -gt 0 -and $o -match "^[MNSTJ]'") { $o = $lo }   # « Vous m'entendez »
      }
    }
    $i++; $o
  }
  return ($w -join ' ')
}
$MOIS = @{ 'JAN' = 1; 'JANV' = 1; 'FÉV' = 2; 'FEB' = 2; 'JANVIER' = 1; 'FÉVR' = 2; 'FEVR' = 2; 'FÉVRIER' = 2; 'FEVRIER' = 2; 'MARS' = 3; 'AVR' = 4; 'AVRIL' = 4; 'MAI' = 5; 'JUIN' = 6; 'JUIL' = 7; 'JUILLET' = 7
  'AOÛT' = 8; 'AOUT' = 8; 'SEPT' = 9; 'SEPTEMBRE' = 9; 'OCT' = 10; 'OCTOBRE' = 10; 'NOV' = 11; 'NOVEMBRE' = 11; 'DÉC' = 12; 'DEC' = 12; 'DÉCEMBRE' = 12; 'DECEMBRE' = 12 }
$RAR = @{ 'L' = 'Leader'; 'C' = 'Commune'; 'UC' = 'Peu commune'; 'R' = 'Rare'; 'SR' = 'Super rare'; 'SEC' = 'Secrète'; 'SP CARD' = 'Carte spéciale'; 'TR' = 'Trésor rare'; 'P' = 'Promo' }
$CAT = @{ 'LEADER' = 'Leader'; 'CHARACTER' = 'Personnage'; 'PERSONNAGE' = 'Personnage'; 'EVENT' = 'Événement'; 'ÉVÉNEMENT' = 'Événement'; 'STAGE' = 'Lieu'; 'LIEU' = 'Lieu'; 'DON!!' = 'DON!!'; 'ÉVÉNEMENTS' = 'Événement'; 'EVENTS' = 'Événement'; 'PERSONNAGES' = 'Personnage'; 'LIEUX' = 'Lieu' }

# Anciennes dates connues (on ne relit pas la page produit à chaque fois)
$oldDates = @{}
if (Test-Path "$D/index.json") {
  $old = [IO.File]::ReadAllText("$D/index.json", [Text.Encoding]::UTF8) | ConvertFrom-Json
  foreach ($b in $old.blocs) { foreach ($s in $b.sets) { if ($s.date) { $oldDates[$s.id] = $s.date } } }
}

# ---------- 1. Séries et cartes (liste officielle) ----------
$listHtml = Get-Text "$BASE/cardlist/"
$opts = [regex]::Matches($listHtml, '<option value="(\d{6})"[^>]*>([^<]+)')
$series = @()
foreach ($m in $opts) {
  $sv = $m.Groups[1].Value; $label = Dec (($m.Groups[2].Value | ForEach-Object { [Net.WebUtility]::HtmlDecode($_) }) -replace '<br[^>]*>', ' ')
  if ($series.sv -contains $sv) { continue }
  $code = ''; if ($label -match '\[([^\]]+)\]\s*$') { $code = $Matches[1] }
  $title = ($label -replace '\s*\[[^\]]+\]\s*$', '').Trim()
  $kind = 'autres'; $name = $title
  if ($title -match '^(PREMIUM BOOSTER|EXTRA BOOSTER|BOOSTER|DECK[^-]*)\s*-(.+)-$') {
    $pre = $Matches[1]; $name = Nice $Matches[2].Trim()
    $kind = if ($pre -like 'PREMIUM*') { 'premium' } elseif ($pre -like 'EXTRA*') { 'extra' } elseif ($pre -like 'DECK*') { 'decks' } else { 'boosters' }
  }
  elseif ($sv -eq '622901') { $name = 'Cartes promo'; $code = 'P' }
  else { $name = Nice $title }
  $id = if ($code) { ($code.ToLower() -replace '[^a-z0-9]+', '') } else { "s$sv" }
  if ($id -eq 'p') { $id = 'promo' }
  $series += [pscustomobject]@{ sv = $sv; code = $code; name = $name; kind = $kind; id = $id }
}
"Series officielles: $($series.Count)"
if ($series.Count -lt 20) { throw "Liste des series One Piece incomplete ($($series.Count)) : mise a jour annulee." }

$sets = @()
foreach ($se in $series) {
  Start-Sleep -Milliseconds 600   # on reste discret avec le site officiel
  $html = Get-Text "$BASE/cardlist/?search=true&series=$($se.sv)"
  $parts = $html -split '<dl class="modalCol" id="'
  $cards = New-Object Collections.ArrayList; $seen = @{}; $prodUrl = ''
  for ($k = 1; $k -lt $parts.Count; $k++) {
    $h = $parts[$k]
    $bid = ($h -split '"', 2)[0]; if ($seen[$bid]) { continue }; $seen[$bid] = 1
    $info = [regex]::Matches(($h -split '</div>', 2)[0], '<span>([^<]*)</span>')
    $code = if ($info.Count -gt 0) { Dec $info[0].Groups[1].Value } else { ($bid -split '_')[0] }
    $rarTxt = if ($info.Count -gt 1) { Dec $info[1].Groups[1].Value } else { '' }
    $catTxt = if ($info.Count -gt 2) { Dec $info[2].Groups[1].Value } else { '' }
    $nm = if ($h -match '<div class="cardName">([^<]*)</div>') { Dec $Matches[1] } else { $code }
    $o = [ordered]@{ i = "$($se.id)-$($bid.ToLower())"; l = $code; n = $nm; b = $bid }
    $r = $RAR[$rarTxt]; if (-not $r) { $r = $rarTxt }
    if ($bid -match '_p\d+$') { $r = "$r · parallèle" } elseif ($bid -match '_r\d+$') { $r = "$r · variante" }
    if ($r) { $o.r = $r }
    if ($catTxt) { $c2 = $CAT[$catTxt.ToUpper()]; if (-not $c2) { $c2 = Nice $catTxt }; $o.c = $c2 }
    if ($h -match '<div class="cost"><h3>([^<]*)</h3>([^<]*)</div>') { $v = Dec $Matches[2]; if ($v -and $v -ne '-') { if ($Matches[1] -match 'Vie') { $o.vie = $v } else { $o.cout = $v } } }
    if ($h -match '<div class="attrIcon">.*?<i>([^<]*)</i>') { $o.at = Dec $Matches[1] }
    if ($h -match '<div class="power"><h3>[^<]*</h3>([^<]*)</div>') { $v = Dec $Matches[1]; if ($v -and $v -ne '-') { $o.pw = $v } }
    if ($h -match '<div class="counter"><h3>[^<]*</h3>([^<]*)</div>') { $v = Dec $Matches[1]; if ($v -and $v -ne '-') { $o.ct = $v } }
    if ($h -match '<div class="color"><h3>[^<]*</h3>([^<]*)</div>') { $o.t = @((Dec $Matches[1]) -split '/' | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }
    if ($h -match '<div class="feature"><h3>[^<]*</h3>([^<]*)</div>') { $v = Dec $Matches[1]; if ($v -and $v -ne '-') { $o.ty = $v } }
    if ($h -match '(?s)<div class="text"><h3>[^<]*</h3>(.*?)<button') { $v = Strip $Matches[1]; if ($v -and $v -ne '-') { $o.ef = $v } }
    if ($h -match '(?s)<div class="trigger"><h3>[^<]*</h3>(.*?)</div>') { $v = Strip $Matches[1]; if ($v -and $v -ne '-') { $o.tg = $v } }
    if ($h -match '<div class="block"><h3>.*?</h3>([^<]*)</div>') { $v = Dec $Matches[1]; if ($v -and $v -ne '-') { $o.bk = $v } }
    if ($h -match 'data-src="\.\./images/cardlist/card/([^"?]+)') { $o.img = "$BASE/images/cardlist/card/$($Matches[1])" }
    if (-not $prodUrl -and $h -match 'href="(/products/(?:[a-z]+/[a-z0-9-]+(?:/|\.php|\.html)|[a-z0-9-]+\.(?:html|php)))"') { $prodUrl = $Matches[1] }
    [void]$cards.Add([pscustomobject]$o)
  }
  # date de sortie française : page produit officielle (« SORTIE LE 20 NOV. 2026 »)
  $date = $oldDates[$se.id]
  if (-not $date -and $prodUrl) {
    try {
      Start-Sleep -Milliseconds 600
      $ph = Get-Text "$BASE$prodUrl"
      # formats vus : « SORTIE LE 20 NOV. 2026 », « Sortie : 7 Février 2025 » ; on ignore la « sortie anticipée »
      $txt = [Net.WebUtility]::HtmlDecode(($ph -replace '<[^>]+>', ' ')) -replace '[​ ]', ' '
      foreach ($dm in [regex]::Matches($txt, '(?is)sortie(?!\s*anticip)(?:(?!sortie).){0,300}?(\d{1,2})(?:er)?\s+([a-zéûA-ZÉÛ]+)\.?\s+(20\d\d)')) {
        $mo = $MOIS[$dm.Groups[2].Value.ToUpper()]
        if ($mo) { $date = '{0}-{1:00}-{2:00}' -f $dm.Groups[3].Value, $mo, [int]$dm.Groups[1].Value; break }
      }
    } catch { "Page produit illisible: $prodUrl ($($_.Exception.Message))" }
  }
  "$($se.code) $($se.name): $($cards.Count) cartes $date"
  $sets += [pscustomobject]@{ id = $se.id; name = $(if ($se.code -and $se.code -ne 'P') { "$($se.name) ($($se.code))" } else { $se.name }); code = $se.code; kind = $se.kind; date = $date; cards = $cards }
}
$nCards = ($sets | ForEach-Object { $_.cards.Count } | Measure-Object -Sum).Sum
"Cartes officielles: $nCards"
if ($nCards -lt 1500) { throw "Liste des cartes One Piece incomplete ($nCards) : mise a jour annulee." }

# ---------- 2. Cotes et rapprochement Cardmarket ----------
$pgText = Get-Text 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_18.json'
$pg = @{}
$num = '(-?[\d.]+(?:[eE][-+]?\d+)?|null)'
$rx = [regex]('\{"idProduct":(\d+),"idCategory":\d+,"avg":' + $num + ',"low":' + $num + ',"trend":' + $num + ',"avg1":' + $num + ',"avg7":' + $num + ',"avg30":' + $num)
foreach ($m in $rx.Matches($pgText)) { $pg[[int64]$m.Groups[1].Value] = $m }
"Cotes lues: $($pg.Count)"
if ($pg.Count -lt 5000) { throw "Guide des prix Cardmarket One Piece incomplet ($($pg.Count)) : mise a jour annulee." }
function PgVal($m, [int]$g) { $v = $m.Groups[$g].Value; if ($v -eq 'null') { return 0 }; return [Math]::Round([double]::Parse($v, [Globalization.CultureInfo]::InvariantCulture), 2) }

$ns = (Get-Text 'https://downloads.s3.cardmarket.com/productCatalog/productList/products_nonsingles_18.json' | ConvertFrom-Json).products
# extensions « Asia Region Legal » (cartes en anglais pour l'Asie) : écartées
$asia = @{}; foreach ($p in $ns) { if ($p.name -match 'Asia Region') { $asia[[int]$p.idExpansion] = 1 } }
$catText = Get-Text 'https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_18.json'
$crx = [regex]'\{"idProduct":(\d+),"name":"((?:[^"\\]|\\.)*)","idCategory":\d+,"categoryName":"[^"]*","idExpansion":(\d+)'
$byCode = @{}
foreach ($m in $crx.Matches($catText)) {
  $exp = [int]$m.Groups[3].Value; if ($asia[$exp]) { continue }
  $nm = $m.Groups[2].Value
  if ($nm -notmatch '\(([A-Z0-9]+-\d+)\)$') { continue }
  $code = $Matches[1]
  if (-not $byCode[$code]) { $byCode[$code] = New-Object Collections.ArrayList }
  [void]$byCode[$code].Add([pscustomobject]@{ id = [int64]$m.Groups[1].Value; exp = $exp; q = ('"' + $nm + '"' | ConvertFrom-Json) })
}
"Cartes Cardmarket (hors Asie): $($byCode.Count) numeros"

$setExp = @{}; $priced = 0
foreach ($s in $sets) {
  # extension Cardmarket « maison » : celle qui contient le plus de cartes de la série
  # On ne compte que les cartes numérotées au nom de la série (OP18-xxx pour OP-18, ST19-xxx pour ST-19…),
  # sinon une rééditon d'anciennes cartes ferait choisir l'extension d'origine.
  $pre = @(($s.code -split '-(?=[A-Z])') | ForEach-Object { $_ -replace '-', '' } | Where-Object { $_ -match '^[A-Z]+\d+$' })
  $votes = @{}
  foreach ($c in $s.cards) {
    if (-not $pre.Count -or $pre -notcontains (($c.l -split '-')[0])) { continue }
    $l = $byCode[$c.l]; if (-not $l) { continue }
    foreach ($e in @($l | ForEach-Object { $_.exp } | Select-Object -Unique)) { $votes[$e] = 1 + [int]$votes[$e] }
  }
  $hexp = 0; $best = 0; foreach ($e in $votes.Keys) { if ($votes[$e] -gt $best -or ($votes[$e] -eq $best -and $e -lt $hexp)) { $best = $votes[$e]; $hexp = $e } }
  if ($hexp -and $best -ge 3) { $setExp[$s.id] = $hexp }
  # versions d'un même numéro dans la série, dans l'ordre : normale, _p1, _p2…
  $groups = @{}
  foreach ($c in $s.cards) { if (-not $groups[$c.l]) { $groups[$c.l] = New-Object Collections.ArrayList }; [void]$groups[$c.l].Add($c) }
  foreach ($code in $groups.Keys) {
    $all = $byCode[$code]; if (-not $all) { continue }
    $cand = @($all | Where-Object { $_.exp -eq $hexp } | Sort-Object id)
    if (-not $cand.Count) { $first = ($all | Sort-Object id)[0].exp; $cand = @($all | Where-Object { $_.exp -eq $first } | Sort-Object id) }
    $vs = @($groups[$code] | Sort-Object { if ($_.b -match '_[a-z](\d+)$') { [int]$Matches[1] } else { 0 } })
    for ($j = 0; $j -lt $vs.Count; $j++) {
      $cm = $cand[[Math]::Min($j, $cand.Count - 1)]; $c = $vs[$j]
      $c | Add-Member -NotePropertyName cm -NotePropertyValue $cm.id -Force
      $c | Add-Member -NotePropertyName q -NotePropertyValue $cm.q -Force
      $m = $pg[$cm.id]
      if ($m) {
        # groupes : 2 avg, 3 low, 4 trend, 7 avg30
        $p = PgVal $m 4; if (-not $p) { $p = PgVal $m 2 }
        if ($p) { $c | Add-Member -NotePropertyName p -NotePropertyValue $p -Force }
        $v = PgVal $m 7; if ($v) { $c | Add-Member -NotePropertyName p30 -NotePropertyValue $v -Force }
        $v = PgVal $m 3; if ($v) { $c | Add-Member -NotePropertyName pl -NotePropertyValue $v -Force }
        $v = PgVal $m 5; if ($v) { $c | Add-Member -NotePropertyName a1 -NotePropertyValue $v -Force }
        $v = PgVal $m 6; if ($v) { $c | Add-Member -NotePropertyName a7 -NotePropertyValue $v -Force }
        $priced++
      }
    }
  }
}
"Cartes cotees: $priced"

# ---------- 2a. Historique des cotes : un point par semaine et par carte ----------
# data/hist/<serie>.json = { w: [dates], c: { idCarte: [cotes alignées sur w, null si pas de cote] } }, 104 semaines au plus
function Add-History([string]$dir, $sets, [string]$day) {
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
  $n = 0
  foreach ($s in $sets) {
    $cur = @{}; foreach ($c in @($s.cards)) { if ($c.p) { $cur[[string]$c.i] = $c.p } }
    if (-not $cur.Count) { continue }
    $f = Join-Path $dir (($s.id -replace '[^\w.-]', '_') + '.json')
    $w = @(); $old = @{}
    if (Test-Path $f) {
      $h = Get-Content $f -Raw -Encoding UTF8 | ConvertFrom-Json
      $w = @($h.w | ForEach-Object { [string]$_ })
      foreach ($pp in $h.c.PSObject.Properties) { $old[$pp.Name] = @($pp.Value) }
    }
    if ($w.Count -and ([datetime]$day - [datetime]$w[-1]).TotalDays -lt 6) { continue }   # déjà un point cette semaine
    $nw = $w.Count + 1; $cut = [Math]::Max(0, $nw - 104)
    $keys = @($old.Keys) + @($cur.Keys) | Select-Object -Unique
    $out = [ordered]@{}
    foreach ($k in $keys) {
      $v = New-Object System.Collections.ArrayList
      $prev = if ($old.ContainsKey($k)) { $old[$k] } else { @() }
      for ($j = 0; $j -lt $w.Count; $j++) { [void]$v.Add($(if ($j -lt $prev.Count) { $prev[$j] } else { $null })) }
      [void]$v.Add($(if ($cur.ContainsKey($k)) { $cur[$k] } else { $null }))
      if ($cut) { $v.RemoveRange(0, $cut) }
      if (@($v.ToArray() | Where-Object { $null -ne $_ }).Count) { $out[$k] = $v.ToArray() }
    }
    $w = @(@($w) + $day); if ($cut) { $w = $w[$cut..($w.Count - 1)] }
    [IO.File]::WriteAllText($f, (ConvertTo-Json -InputObject ([pscustomobject][ordered]@{ w = $w; c = [pscustomobject]$out }) -Depth 5 -Compress), $utf8)
    $n++
  }
  return $n
}
try { "Historique des cotes : $(Add-History (Join-Path $D 'hist') $sets $today) serie(s) avec un nouveau point" } catch { "Historique des cotes non mis a jour : $($_.Exception.Message)" }   # ne bloque jamais les cotes

# ---------- Écriture des séries, de l'index et de la recherche ----------
$BLOCS = [ordered]@{ boosters = 'Boosters'; extra = 'Extra Boosters'; premium = 'Premium Boosters'; decks = 'Decks de démarrage'; autres = 'Promos et autres' }
$search = New-Object Text.StringBuilder; [void]$search.Append('['); $first = $true
$idxBlocs = @()
foreach ($bk in @('autres', 'decks', 'premium', 'extra', 'boosters')) {
  $ss = @($sets | Where-Object { $_.kind -eq $bk } | Sort-Object { if ($_.date) { $_.date } else { '0' } })
  if (-not $ss.Count) { continue }
  $out = @(); $meta = @()
  foreach ($s in $ss) {
    foreach ($c in $s.cards) {
      $row = @($c.i, $c.n, $s.id, $c.l, $(if ($c.r) { $c.r } else { '' }), $(if ($c.p) { $c.p } else { 0 }), $(if ($c.pl) { $c.pl } else { 0 }), $(if ($c.p30) { $c.p30 } else { 0 }))
      if (-not $first) { [void]$search.Append(",`n") }; $first = $false
      [void]$search.Append((ConvertTo-Json -InputObject $row -Compress))
    }
    $nBase = @($s.cards | Where-Object { $_.b -notmatch '_' }).Count
    $out += [pscustomobject][ordered]@{ id = $s.id; name = $s.name; code = $s.code; date = $s.date; official = $nBase; cards = @($s.cards) }
    $meta += [pscustomobject][ordered]@{ id = $s.id; name = $s.name; code = $s.code; date = $s.date; official = $nBase; total = $s.cards.Count; n = $s.cards.Count }
  }
  Write-Json "$D/$bk.json" @($out)
  $idxBlocs += [pscustomobject][ordered]@{ id = $bk; name = $BLOCS[$bk]; sets = $meta }
}
[void]$search.Append(']')
[IO.File]::WriteAllText("$D/search.json", $search.ToString(), $utf8)
Write-Json "$D/index.json" ([pscustomobject][ordered]@{ updated = $today; game = 'op'; source = 'Liste officielle Bandai (fr.onepiece-cardgame.com) + guide des prix Cardmarket'; blocs = $idxBlocs })

# ---------- 3. Produits scellés ----------
$expSet = @{}; foreach ($k in $setExp.Keys) { if (-not $expSet.ContainsKey($setExp[$k])) { $expSet[$setExp[$k]] = $k } }
$nameOf = @{}; foreach ($s in $sets) { $nameOf[$s.id] = $s }
$TY = @{ 'One Piece Booster Boxes' = 'Display'; 'One Piece Booster' = 'Booster'; 'One Piece Preconstructed Decks' = 'Deck'; 'One Piece Promo Products' = 'Coffret' }
$items = New-Object Text.StringBuilder; [void]$items.Append('['); $first = $true; $n = 0
foreach ($p in $ns) {
  $t = $TY[$p.categoryName]; if (-not $t) { continue }
  if ($asia[[int]$p.idExpansion] -or $p.name -match '(?i)Japanese|Chinese|Korean|\bJP\b') { continue }
  $sid = $expSet[[int]$p.idExpansion]; if (-not $sid) { continue }   # uniquement les séries sorties en français
  $s = $nameOf[$sid]; $en = ($p.name -replace '[‘’ʼ´]', "'" -replace '""', '"' -replace '\s*\(Non-English\)', '').Trim()
  if ($en -match '(?i)\bcase\b') { $t = 'Carton' }
  elseif ($en -match '(?i)double pack') { $t = 'Double Pack' }
  elseif ($s.kind -eq 'decks' -and $t -ne 'Booster') { $t = 'Deck' }
  $nb = ''; if ($en -match '(?i)\((\d+)x (Booster Box|Packs)\)') { $nb = " ($($Matches[1]) $(if ($Matches[2] -match 'Box') { 'displays' } else { 'boosters' }))" }
  $fr = $en
  switch ($t) {
    'Display' { $fr = "Display $($s.name)" }
    'Booster' {
      if ($en -match '(?i)sleeved') { $fr = "Booster sous blister $($s.name)" }
      elseif ($en -match '(?i)bonus pack') { $fr = "Booster bonus $($s.name)" }
      elseif ($en -match '(?i)dash pack|campaign|promotion') { $fr = $en }   # boosters d'événement : nom d'origine
      else { $fr = "Booster $($s.name)" }
    }
    'Carton' { $fr = $(if ($en -match '(?i)sleeved') { "Carton de boosters sous blister $($s.name)" } else { "Carton de displays $($s.name)" }) + $nb }
    'Deck' {
      $fr = "Deck $($s.name)"
      if ($en -match '(?i)(god deck pack|deck pack)$') { $fr += " ($($Matches[1]))" }
    }
  }
  $m = $pg[[int64]$p.idProduct]; $tr = 0; $lo = 0; $a30 = 0
  if ($m) { $tr = PgVal $m 4; $lo = PgVal $m 3; $a30 = PgVal $m 7 }
  $row = @([int]$p.idProduct, $fr, $en, $t, $sid, $tr, $lo, $a30, '')
  if (-not $first) { [void]$items.Append(",`n") }; $first = $false
  [void]$items.Append((ConvertTo-Json -InputObject $row -Compress)); $n++
}
[void]$items.Append(']')
[IO.File]::WriteAllText("$D/sealed.json", $items.ToString(), $utf8)
"Produits scelles: $n"

# ---------- 4. Calendrier des sorties (page « Produits » officielle, dates françaises) ----------
try {
  $ph = Get-Text "$BASE/products/"
  $cal = New-Object System.Collections.ArrayList
  $since = (Get-Date).ToUniversalTime().AddDays(-30).ToString('yyyy-MM-dd')
  foreach ($part in ($ph -split '<li class="linkListColBox"')) {
    $cm = [regex]::Match($part, '^\s*data-cat="(\w+)"'); if (-not $cm.Success -or $cm.Groups[1].Value -eq 'all') { continue }
    $um = [regex]::Match($part, 'href="(https://fr\.onepiece-cardgame\.com/products/[\w\-]+\.html)"')
    $tm = [regex]::Match($part, '<h4 class="linkListColTitle">([^<]*)</h4>')
    if (-not $um.Success -or -not $tm.Success) { continue }
    $title = Dec $tm.Groups[1].Value
    if ($title -match '(?i)sleeve|prot[eè]ge|tapis|playmat|classeur|deck case|storage') { continue }   # accessoires
    $dt = ''
    $dm = [regex]::Match($part, '<time[^>]*>([^<]*)</time>')
    if ($dm.Success) {
      $tx = (Dec $dm.Groups[1].Value).ToUpper()
      $d3 = [regex]::Match($tx, '(\d{1,2})\s+(\p{L}+)\.?\s+(\d{4})')
      $d2 = [regex]::Match($tx, '^(\p{L}+)\.?\s+(\d{4})')
      if ($d3.Success -and $MOIS[$d3.Groups[2].Value]) { $dt = '{0}-{1:D2}-{2:D2}' -f $d3.Groups[3].Value, $MOIS[$d3.Groups[2].Value], [int]$d3.Groups[1].Value }
      elseif ($d2.Success -and $MOIS[$d2.Groups[1].Value]) { $dt = '{0}-{1:D2}' -f $d2.Groups[2].Value, $MOIS[$d2.Groups[1].Value] }
    }
    if ($dt -and $dt -lt $since.Substring(0, $dt.Length)) { continue }   # déjà sorti depuis plus d'un mois
    $img = ''; $im = [regex]::Match($part, 'data-src="(/[^"]+)"'); if ($im.Success -and $im.Groups[1].Value -notmatch '(?i)noimage') { $img = $BASE + (Dec $im.Groups[1].Value) }   # image officielle du produit
    $code = ''; $cd = [regex]::Match($title, '\[([A-Z]+-?\d+)\]'); if ($cd.Success) { $code = $cd.Groups[1].Value }
    $nm = $title; $kind = ''
    $km = [regex]::Match($title, '^(.*?)\s+-(.+)-\s*(\[.*\])?$')
    if ($km.Success) {
      $kind = (Nice $km.Groups[1].Value) -replace "de Démarrage", "de démarrage"
      $nm = "$kind « $(Nice $km.Groups[2].Value.Trim()) »"
    } else { $nm = (Nice ($title -replace '\s*\[[^\]]*\]\s*$', '')).Trim() }
    $type = switch ($cm.Groups[1].Value) {
      'boosters' { if ($title -match '(?i)extra|premium') { 'set spécial' } else { 'extension' } }
      'decks' { 'deck' }
      default { 'coffret' }
    }
    [void]$cal.Add([ordered]@{
        id = ($um.Groups[1].Value -replace '^.*/products/', '' -replace '\.html$', '')
        nom_fr = $nm; nom_en = ''; nom_jp = ''; code = $code; type = $type; resume = ''
        fr = [ordered]@{ date = $dt; statut = $(if ($dt) { 'officiel' } else { 'estimé' }) }
        sources = @([ordered]@{ titre = 'Bandai – page officielle'; url = $um.Groups[1].Value })
        image = $img
      })
  }
  if ($cal.Count -gt 0) { Write-Json "$D/sorties.json" ([ordered]@{ updated = $today; game = 'op'; items = $cal }); "Calendrier: $($cal.Count) sorties" }
} catch { "Calendrier non mis a jour : $($_.Exception.Message)" }
"Termine ($today)."
