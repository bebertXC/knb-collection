# Mise à jour quotidienne des données de l'app :
#  1. nouvelles séries / nouvelles cartes françaises (TCGdex)
#  2. cotes Cardmarket de toutes les cartes (guide des prix public)
#  3. catalogue et cotes des produits scellés (catalogue public Cardmarket)
# Fonctionne avec Windows PowerShell 5.1 et PowerShell 7 (GitHub Actions).
param([string]$Root = (Split-Path $PSScriptRoot -Parent), [switch]$NoNew)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$utf8 = New-Object Text.UTF8Encoding($false)
$D = Join-Path $Root 'data'; $T = $PSScriptRoot
$http = New-Object System.Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(120)
[void]$http.DefaultRequestHeaders.UserAgent.ParseAdd('ma-collection-updater/1.0')
function Get-Text([string]$u) { $http.GetStringAsync($u).GetAwaiter().GetResult() }
function Get-Json([string]$u) { (Get-Text $u) | ConvertFrom-Json }
function Read-Json([string]$p) { [IO.File]::ReadAllText($p, [Text.Encoding]::UTF8) | ConvertFrom-Json }
function Write-Json([string]$p, $o) { [IO.File]::WriteAllText($p, (ConvertTo-Json -InputObject $o -Depth 14 -Compress), $utf8) }
function Set-Prop($o, [string]$n, $v) { if ($null -eq $v) { if ($o.PSObject.Properties[$n]) { $o.PSObject.Properties.Remove($n) } } else { $o | Add-Member -NotePropertyName $n -NotePropertyValue $v -Force } }
function Slug([string]$t) {
  $t = $t.Normalize([Text.NormalizationForm]::FormD)
  $t = -join ($t.ToCharArray() | Where-Object { [Globalization.CharUnicodeInfo]::GetUnicodeCategory($_) -ne 'NonSpacingMark' })
  $t = $t -replace "[’'`.:!?(),""]", '' -replace '&', ' ' -replace '[^A-Za-z0-9\-]+', ' '
  return ((($t.Trim() -replace '\s+', '-') -replace '-+', '-').Trim('-'))
}
$today = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd')

# ---------- Chargement des données existantes ----------
$idx = Read-Json "$D/index.json"
$en = Read-Json "$T/en.json"
$blocData = [ordered]@{}
foreach ($b in $idx.blocs) {
  $f = "$D/$($b.id).json"; $al = New-Object Collections.ArrayList
  # ConvertFrom-Json renvoie le tableau d'un bloc ; on énumère ses séries une à une (PS 5.1 et 7)
  if (Test-Path $f) { foreach ($s in @(Read-Json $f | ForEach-Object { $_ })) { if ($s -and $s.id) { [void]$al.Add($s) } } }
  $blocData[$b.id] = $al
}
$setLoc = @{}
foreach ($bid in $blocData.Keys) { foreach ($s in $blocData[$bid]) { $setLoc[$s.id] = @{ bloc = $bid; set = $s } } }
"Series chargees: $($setLoc.Count)"

function Compact($c, [string]$id, [string]$l, [string]$n) {
  $o = [ordered]@{ i = $id; l = $l; n = $n }
  if (-not $c) { return [pscustomobject]$o }
  if ($c.rarity) { $o.r = $c.rarity }
  if ($c.category) { $o.c = $c.category }
  if ($c.hp) { $o.hp = $c.hp }
  if ($c.types) { $o.t = @($c.types) }
  if ($c.stage) { $o.s = $c.stage }
  if ($c.evolveFrom) { $o.e = $c.evolveFrom }
  if ($c.illustrator) { $o.il = $c.illustrator }
  if ($c.trainerType) { $o.tt = $c.trainerType }
  if ($c.energyType) { $o.et = $c.energyType }
  if ($c.effect) { $o.ef = $c.effect }
  if ($c.abilities) { $o.ab = @($c.abilities | ForEach-Object { , @($_.type, $_.name, $_.effect) }) }
  if ($c.attacks) { $o.a = @($c.attacks | ForEach-Object { , @(@($_.cost), $_.name, $_.damage, $_.effect) }) }
  if ($c.weaknesses) { $o.w = (@($c.weaknesses | ForEach-Object { "$($_.type) $($_.value)" }) -join ', ') }
  if ($c.resistances) { $o.rs = (@($c.resistances | ForEach-Object { "$($_.type) $($_.value)" }) -join ', ') }
  if ($null -ne $c.retreat) { $o.rt = $c.retreat }
  if ($c.regulationMark) { $o.rm = $c.regulationMark }
  if ($c.dexId) { $o.dx = @($c.dexId) }
  $v = $c.variants; if ($v) { $o.v = (@(if ($v.normal) { 'Normale' }; if ($v.reverse) { 'Reverse' }; if ($v.holo) { 'Holo' }; if ($v.firstEdition) { "1re $([char]0xE9)dition" }) -join ', ') }
  $cm = $c.pricing.cardmarket
  if ($cm -and $cm.idProduct) { $o.cm = [int64]$cm.idProduct }
  if ($c.image) { $o.img = $c.image }
  return [pscustomobject]$o
}
function Set-Urls($set) {
  $e = $en.($set.id); if (-not $e -or -not $e.a -or -not $e.n) { return }
  $setSlug = Slug $e.n
  $names = @(foreach ($c in @($set.cards)) { , @($c, $e.c.($c.i)) })
  $count = @{}; foreach ($p in $names) { if ($p[1]) { $count[$p[1]] = 1 + [int]$count[$p[1]] } }
  $seen = @{}
  foreach ($p in $names) {
    $c = $p[0]; $nm = $p[1]; if (-not $nm) { continue }
    $v = ''; if ($count[$nm] -gt 1) { $seen[$nm] = 1 + [int]$seen[$nm]; $v = "-V$($seen[$nm])" }
    Set-Prop $c 'u' "$setSlug/$(Slug ($nm -creplace '^M (?=[A-Z])', 'M'))$v-$($e.a)$($c.l)"
  }
}

# ---------- 1. Nouvelles séries et nouvelles cartes ----------
$newCards = 0; $newSets = 0
if (-not $NoNew) {
  $series = Get-Json 'https://api.tcgdex.net/v2/fr/series'
  foreach ($se in @($series)) {
    if ($se.id -eq 'tcgp') { continue }
    try { $sd = Get-Json ('https://api.tcgdex.net/v2/fr/series/' + [Uri]::EscapeDataString($se.id)) } catch { "Serie illisible: $($se.id)"; continue }
    foreach ($sb in @($sd.sets)) {
      $loc = $setLoc[$sb.id]
      $tot = 0; if ($sb.cardCount) { $tot = [int]$sb.cardCount.total }
      if ($loc -and @($loc.set.cards).Count -ge $tot) { continue }
      try { $x = Get-Json ('https://api.tcgdex.net/v2/fr/sets/' + [Uri]::EscapeDataString($sb.id)) } catch { continue }
      $briefs = @($x.cards); if (-not $briefs.Count) { continue }
      $have = @{}; if ($loc) { foreach ($c in @($loc.set.cards)) { $have[$c.i] = $c } }
      $miss = @($briefs | Where-Object { -not $have.ContainsKey($_.id) })
      if (-not $miss.Count -and $loc) { continue }
      # cartes manquantes, par paquets de 16 requêtes simultanées
      $full = @{}
      for ($i = 0; $i -lt $miss.Count; $i += 16) {
        $slice = $miss[$i..([Math]::Min($i + 16, $miss.Count) - 1)]
        $tasks = @{}; foreach ($b in $slice) { $tasks[$b.id] = $http.GetStringAsync('https://api.tcgdex.net/v2/fr/cards/' + [Uri]::EscapeDataString($b.id)) }
        foreach ($b in $slice) { try { $full[$b.id] = ($tasks[$b.id].GetAwaiter().GetResult() | ConvertFrom-Json) } catch {} }
      }
      # noms anglais (liens Cardmarket)
      try {
        $ex = Get-Json ('https://api.tcgdex.net/v2/en/sets/' + [Uri]::EscapeDataString($sb.id))
        $cn = [ordered]@{}; foreach ($c in @($ex.cards)) { $cn[$c.id] = $c.name }
        Set-Prop $en $sb.id ([pscustomobject]@{ n = $ex.name; a = $ex.abbreviation.official; c = [pscustomobject]$cn })
      } catch {}
      $cards = @(foreach ($b in $briefs) { if ($have.ContainsKey($b.id)) { $have[$b.id] } else { Compact $full[$b.id] $b.id $b.localId $b.name; $newCards++ } })
      $date = $x.releaseDate; $off = 0; if ($x.cardCount) { $off = [int]$x.cardCount.official }
      if ($loc) { $set = $loc.set; $set.cards = $cards; Set-Prop $set 'name' $x.name; if ($date) { Set-Prop $set 'date' $date } }
      else {
        $set = [pscustomobject][ordered]@{ id = $sb.id; name = $x.name; date = $date; official = $off; cards = $cards }
        if (-not $blocData.Contains($se.id)) {
          $blocData[$se.id] = New-Object Collections.ArrayList
          $idx.blocs = @($idx.blocs) + [pscustomobject]@{ id = $se.id; name = $sd.name; sets = @() }
        }
        [void]$blocData[$se.id].Add($set); $setLoc[$sb.id] = @{ bloc = $se.id; set = $set; total = $tot }; $newSets++
      }
      Set-Urls $set
      "Serie $($sb.id) : $($miss.Count) carte(s) ajoutee(s)"
    }
  }
}
"Nouvelles series: $newSets ; nouvelles cartes: $newCards"

# ---------- 2. Cotes Cardmarket ----------
$pgText = Get-Text 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_6.json'
$pg = @{}
$num = '(-?[\d.]+(?:[eE][-+]?\d+)?|null)'
$rx = [regex]('\{"idProduct":(\d+),"idCategory":\d+,"avg":' + $num + ',"low":' + $num + ',"trend":' + $num + ',"avg1":' + $num + ',"avg7":' + $num + ',"avg30":' + $num + ',"avg-holo":' + $num + ',"low-holo":' + $num + ',"trend-holo":' + $num + ',"avg1-holo":' + $num + ',"avg7-holo":' + $num + ',"avg30-holo":' + $num)
foreach ($m in $rx.Matches($pgText)) { $pg[[int64]$m.Groups[1].Value] = $m }
"Cotes lues: $($pg.Count)"
if ($pg.Count -lt 10000) { throw "Guide des prix Cardmarket incomplet ($($pg.Count) cotes) : mise a jour annulee." }
function PgVal($m, [int]$g) { $v = $m.Groups[$g].Value; if ($v -eq 'null') { return 0 }; return [Math]::Round([double]::Parse($v, [Globalization.CultureInfo]::InvariantCulture), 2) }
function First([double[]]$vals) { foreach ($v in $vals) { if ($v -gt 0) { return $v } }; return 0 }
$priced = 0
foreach ($bid in $blocData.Keys) {
  foreach ($s in $blocData[$bid]) {
    foreach ($c in @($s.cards)) {
      if (-not $c.cm) { continue }
      $m = $pg[[int64]$c.cm]; if (-not $m) { continue }
      # groupes: 2 avg, 3 low, 4 trend, 7 avg30, 8 avg-holo, 9 low-holo, 10 trend-holo, 13 avg30-holo
      $p = First @((PgVal $m 4), (PgVal $m 2), (PgVal $m 10), (PgVal $m 8))
      $p30 = First @((PgVal $m 7), (PgVal $m 13))
      $pl = First @((PgVal $m 3), (PgVal $m 9))
      Set-Prop $c 'p' $(if ($p) { $p } else { $null }); Set-Prop $c 'p30' $(if ($p30) { $p30 } else { $null }); Set-Prop $c 'pl' $(if ($pl) { $pl } else { $null })
      # moyennes de la veille et des 7 derniers jours (premiers points du graphique d'évolution)
      $a1 = First @((PgVal $m 5), (PgVal $m 11)); $a7 = First @((PgVal $m 6), (PgVal $m 12))
      Set-Prop $c 'a1' $(if ($a1) { $a1 } else { $null }); Set-Prop $c 'a7' $(if ($a7) { $a7 } else { $null })
      $priced++
    }
  }
}
"Cartes cotees: $priced"

# ---------- 2a. Historique des cotes : un point par semaine et par carte (graphique d'évolution) ----------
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
$allSets = foreach ($bid in $blocData.Keys) { $blocData[$bid] }
try { "Historique des cotes : $(Add-History (Join-Path $D 'hist') $allSets $today) serie(s) avec un nouveau point" } catch { "Historique des cotes non mis a jour : $($_.Exception.Message)" }   # ne bloque jamais les cotes

# ---------- 2b. Noms exacts Cardmarket (liens de recherche fiables) ----------
# Les adresses de pages Cardmarket ne peuvent pas être devinées sans erreur : on garde
# le nom exact du produit et son extension, et l'app ouvre une recherche Cardmarket ciblée.
$catText = Get-Text 'https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json'
$cat = @{}
$crx = [regex]'\{"idProduct":(\d+),"name":"((?:[^"\\]|\\.)*)","idCategory":\d+,"categoryName":"[^"]*","idExpansion":(\d+)'
foreach ($m in $crx.Matches($catText)) { $cat[[int64]$m.Groups[1].Value] = $m }
"Catalogue Cardmarket: $($cat.Count) cartes"
if ($cat.Count -lt 10000) { throw "Catalogue Cardmarket incomplet ($($cat.Count)) : mise a jour annulee." }
$named = 0
foreach ($bid in $blocData.Keys) {
  foreach ($s in $blocData[$bid]) {
    foreach ($c in @($s.cards)) {
      # (le champ u, adresse exacte de la carte sur Cardmarket, est tenu par tools/cmlinks.ps1)
      if (-not $c.cm) { continue }
      $m = $cat[[int64]$c.cm]; if (-not $m) { continue }
      $nm = ('"' + $m.Groups[2].Value + '"' | ConvertFrom-Json)
      $nm = ($nm -replace '\s*\[[^\]]*\]\s*$', '').Trim()
      Set-Prop $c 'q' $nm; Set-Prop $c 'x' ([int]$m.Groups[3].Value)
      $named++
    }
  }
}
"Cartes avec nom Cardmarket: $named"

# ---------- Écriture des séries, de l'index et de la recherche ----------
$search = New-Object Text.StringBuilder; [void]$search.Append('['); $first = $true
$newBlocs = @()
foreach ($b in $idx.blocs) {
  $sets = $blocData[$b.id]; if ($null -eq $sets) { $sets = @() }
  $meta = @()
  foreach ($s in $sets) {
    foreach ($c in @($s.cards)) {
      $row = @($c.i, $c.n, $s.id, $c.l, $(if ($c.r) { $c.r } else { '' }), $(if ($c.p) { $c.p } else { 0 }), $(if ($c.pl) { $c.pl } else { 0 }), $(if ($c.p30) { $c.p30 } else { 0 }))
      if (-not $first) { [void]$search.Append(",`n") }; $first = $false
      [void]$search.Append((ConvertTo-Json -InputObject $row -Compress))
    }
    $old = @($b.sets | Where-Object { $_.id -eq $s.id })[0]
    $total = if ($old) { $old.total } elseif ($setLoc[$s.id].total) { $setLoc[$s.id].total } else { @($s.cards).Count }
    $meta += [pscustomobject][ordered]@{ id = $s.id; name = $s.name; date = $s.date; official = $s.official; total = $total; n = @($s.cards).Count }
  }
  $newBlocs += [pscustomobject][ordered]@{ id = $b.id; name = $b.name; sets = $meta }
  Write-Json "$D/$($b.id).json" @($sets)
}
[void]$search.Append(']')
[IO.File]::WriteAllText("$D/search.json", $search.ToString(), $utf8)
Write-Json "$D/index.json" ([pscustomobject][ordered]@{ updated = $today; source = 'TCGdex (tcgdex.dev) + guide des prix Cardmarket'; blocs = $newBlocs })
Write-Json "$T/en.json" $en

# ---------- 3. Produits scellés ----------
$prods = (Get-Text 'https://downloads.s3.cardmarket.com/productCatalog/productList/products_nonsingles_6.json' | ConvertFrom-Json).products
foreach ($p in $prods) { $p.name = $p.name -replace '[‘’ʼ´]', "'" }
$cat = @{
  'Pokémon Booster' = @('Booster', 'Boosters'); 'Pokémon Display' = @('Display', 'Booster-Boxes')
  'Pokémon Elite Trainer Boxes' = @('Coffret Dresseur d''Élite', 'Elite-Trainer-Boxes'); 'Pokémon Box Set' = @('Coffret', 'Box-Sets')
  'Pokémon Tins' = @('Pokébox', 'Tins'); 'Pokémon Blisters' = @('Blister', 'Blisters')
  'Pokémon Theme Decks' = @('Deck', 'Theme-Decks'); 'Pokémon Trainer Kits' = @('Kit du dresseur', 'Trainer-Kits')
}
$asian = '(?i)(\bID/TH\b|Korean|Chinese|Japanese|Japan|\bThai\b|Indonesian|\(Set [AB]\)|\bJP\b|Gym Promo|Start Deck|Gift Box|Gift Set|Expansion Sheet|Promo Pack|Mission Reward|Campaign|Red Envelope|Special Set|Starter Set|Deck Build Box|^[A-Z]*\d+(\.\d+)?[A-Z]?C:|^CS\d|Half Deck|Battle Strength|Premium Trainer Box|High Class|Jumbo Booster|Quick Starter|VS Pack|Concept Pack|Expansion Pack|\bEmpty\b|Constructed Starter|Premium File|Deck Kit|Chain Deck|^WCD |World Championship|Playmat Set)'
$setNames = @()
foreach ($b in $newBlocs) { foreach ($st in $b.sets) { $e = $en.($st.id); if ($e -and $e.n) { $setNames += [pscustomobject]@{ id = $st.id; en = $e.n; fr = $st.name } } } }
$setNames = $setNames | Sort-Object { $_.en.Length } -Descending
function MatchSet([string]$name) {
  foreach ($x in $setNames) {
    foreach ($pre in @($x.en, ('EX ' + $x.en), ($x.en -replace '^Pokémon ', ''))) {
      if ($name.StartsWith($pre + ' ') -or $name.StartsWith($pre + ':')) { return [pscustomobject]@{ id = $x.id; en = $pre; fr = $x.fr } }
    }
  }
  return $null
}
$keep = @($prods | Where-Object { $cat.ContainsKey($_.categoryName) -and $_.name -notmatch $asian })
$votes = @{}; $expTotal = @{}; $match = @{}
foreach ($p in $keep) {
  $expTotal[[int]$p.idExpansion] = 1 + [int]$expTotal[[int]$p.idExpansion]
  $x = MatchSet $p.name; $match[[int]$p.idProduct] = $x; if (-not $x) { continue }
  $k = "$($x.id)|$($p.idExpansion)"; $votes[$k] = 1 + [int]$votes[$k]
}
$expBest = @{}
foreach ($k in $votes.Keys) { $sid, $exp = $k -split '\|'; $exp = [int]$exp; if (-not $expBest.ContainsKey($exp) -or $votes[$k] -gt $expBest[$exp][1]) { $expBest[$exp] = @($sid, $votes[$k]) } }
$expToSet = @{}
foreach ($exp in $expBest.Keys) { if ($expBest[$exp][1] / [double]$expTotal[$exp] -ge 0.3) { $expToSet[$exp] = $expBest[$exp][0] } }
# noms de Pokémon anglais -> français, déduits des cartes
$frById = @{}
foreach ($bid in $blocData.Keys) { foreach ($s in $blocData[$bid]) { foreach ($c in @($s.cards)) { if ($c.c -like 'Pok*mon') { $frById[$c.i] = $c.n } } } }
$suf = '(?i)\s+(ex|gx|v|vmax|vstar|v-union|break|lv\.x|prime|legend|star|☆|δ|\[.*\])$'
$votes2 = @{}
foreach ($sid in $en.PSObject.Properties.Name) {
  $cs = $en.$sid.c; if (-not $cs) { continue }
  foreach ($pp in $cs.PSObject.Properties) {
    $fr = $frById[$pp.Name]; if (-not $fr) { continue }
    $e = ($pp.Value -replace $suf, '' -replace '^(Mega|M|Dark|Light|Radiant|Shining|Rocket''s|Team Rocket''s|Alolan|Galarian|Hisuian|Paldean)\s+', '').Trim()
    $f = ($fr -replace $suf, '' -replace '^(Méga-|M-|Méga |Radieux |Obscur |Lumineux |Brillant )', '' -replace '\s+(d''Alola|de Galar|de Hisui|de Paldea|Radieux|obscur|lumineux|brillant|de la Team Rocket)$', '').Trim()
    if ($e -cnotmatch '^[A-Z][A-Za-z''é\.\-]+$' -or $f -match '\s' -or -not $f) { continue }
    $k = "$e|$f"; $votes2[$k] = 1 + [int]$votes2[$k]
  }
}
$pk = New-Object 'System.Collections.Generic.Dictionary[string,string]'; $pkBest = @{}
foreach ($k in $votes2.Keys) { $e, $f = $k -split '\|', 2; if (-not $pkBest.ContainsKey($e) -or $votes2[$k] -gt $pkBest[$e]) { $pkBest[$e] = $votes2[$k]; $pk[$e] = $f } }
foreach ($w in @('Pokemon', 'Pokémon', 'Box', 'Collection', 'Center', 'Premium', 'Deck', 'Tin', 'Booster', 'Trainer', 'Battle', 'Mega', 'Special', 'Ultra', 'Elite', 'Display', 'Bundle', 'Case', 'Pack', 'Blister', 'Set')) { [void]$pk.Remove($w) }
$pkRx = [regex]('(?<![\w-])(' + (($pk.Keys | Sort-Object Length -Descending | ForEach-Object { [regex]::Escape($_) }) -join '|') + ')(?![\w-])')
$pkEval = [Text.RegularExpressions.MatchEvaluator] { param($m) $pk[$m.Value] }
$repl = @(
  @('(\d+) Elite Trainer Box Case', 'Carton de $1 Coffrets Dresseur d''Élite'), @('(\d+) Booster Box Case', 'Carton de $1 displays'),
  @('(\d+) Sleeved Booster Case', 'Carton de $1 boosters sous blister'), @('Build & Battle Stadium Box', 'Stade Build & Battle'),
  @('Build & Battle Stadium', 'Stade Build & Battle'), @('Premium Checklane Blister', 'Blister premium'), @('\((\d+) Boosters\)', '($1 boosters)'),
  @('\((\d+) Cards\)', '($1 cartes)'), @('Stacking Tin', 'Pokébox empilable'),
  @('Ultra-Premium Collection', 'Collection Ultra-Premium'), @('Booster Bundle Display', 'Display de bundles de boosters'),
  @('Elite Trainer Box', 'Coffret Dresseur d''Élite'), @('Booster Box Case', 'Carton de displays'),
  @('Booster Box', 'Display'), @('Booster Bundle', 'Bundle de boosters'), @('Sleeved Booster', 'Booster sous blister'),
  @('Build & Battle Box', 'Coffret Build & Battle'), @('Premium Collection', 'Collection Premium'),
  @('Special Collection', 'Collection spéciale'), @('Collection Box', 'Coffret collection'),
  @('Binder Collection', 'Collection classeur'), @('Poster Collection', 'Collection poster'), @('Figure Collection', 'Collection figurine'),
  @('Mini Tin Display', 'Présentoir de mini Pokébox'), @('Mini Tin', 'Mini Pokébox'), @('Tin', 'Pokébox'), @('3-Pack Blister', 'Tripack'),
  @('2-Pack Blister', 'Duopack'), @('1-Pack Blister', 'Blister 1 booster'), @('Checklane Blister', 'Blister'), @('Theme Deck', 'Deck à thème'),
  @('League Battle Deck', 'Deck de combat de Ligue'), @('Battle Deck', 'Deck de combat'), @('Trainer Kit', 'Kit du dresseur'), @('Case', 'Carton')
)
function ToFr([string]$name, $x) {
  $t = $name
  if ($x) { $t = $x.fr + $t.Substring($x.en.Length) }
  foreach ($r in $repl) { if ($r[0] -match '\\\(|\(\\d') { $t = $t -replace $r[0], $r[1] } else { $t = $t -replace ('(?<![\w-])' + [regex]::Escape($r[0]) + '(?![\w-])'), $r[1] } }
  return $pkRx.Replace($t, $pkEval)
}
$items = New-Object Text.StringBuilder; [void]$items.Append('['); $first = $true; $n = 0
foreach ($p in $keep) {
  $sid = $expToSet[[int]$p.idExpansion]; $x = $match[[int]$p.idProduct]
  if (-not $sid) {
    if ($x) { $sid = $x.id }
    elseif ($p.categoryName -in @('Pokémon Box Set', 'Pokémon Tins', 'Pokémon Elite Trainer Boxes', 'Pokémon Theme Decks', 'Pokémon Trainer Kits', 'Pokémon Blisters')) { $sid = 'divers' }
    else { continue }
  }
  if ($x -and $x.id -ne $sid) { $x = $null }
  $c = $cat[$p.categoryName]; $m = $pg[[int64]$p.idProduct]
  $tr = 0; $lo = 0; $a30 = 0; if ($m) { $tr = PgVal $m 4; $lo = PgVal $m 3; $a30 = PgVal $m 7 }
  $row = @([int]$p.idProduct, (ToFr $p.name $x), $p.name, $c[0], $sid, $tr, $lo, $a30, "$($c[1])/$(Slug $p.name)")
  if (-not $first) { [void]$items.Append(",`n") }; $first = $false
  [void]$items.Append((ConvertTo-Json -InputObject $row -Compress)); $n++
}
[void]$items.Append(']')
if ($n -lt 1000) { throw "Catalogue scelle incomplet ($n produits) : mise a jour annulee." }
[IO.File]::WriteAllText("$D/sealed.json", $items.ToString(), $utf8)
"Produits scelles: $n"
"Termine ($today)."
