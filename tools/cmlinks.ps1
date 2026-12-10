# Adresse exacte de chaque carte Pokémon sur Cardmarket (page de la carte).
# Cardmarket refuse le lien direct « Products?idProduct= » sans connexion, et ses adresses
# (Singles/Destined-Rivals/Cynthias-Garchomp-ex-V3-DRI232) ne se devinent pas de façon sûre :
# on les lit carte par carte sur prices.pokemontcg.io, qui redirige vers la page Cardmarket.
# Une adresse n'est gardée que si elle finit par le numéro exact de la carte et commence par son
# nom anglais Cardmarket ; sinon l'app ouvre la recherche Cardmarket limitée à la série.
# Écrit le champ « u » des cartes dans data/<bloc>.json. Mémoire : tools/cmlinks.json
# (adresses trouvées, et date du dernier essai raté pour ne réessayer qu'une fois par semaine).
param([string]$Root = (Split-Path $PSScriptRoot -Parent), [int]$Max = 30000)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$utf8 = New-Object Text.UTF8Encoding($false)
$D = Join-Path $Root 'data'; $T = $PSScriptRoot
$h = New-Object System.Net.Http.HttpClientHandler; $h.AllowAutoRedirect = $false
$http = New-Object System.Net.Http.HttpClient($h)
$http.Timeout = [TimeSpan]::FromSeconds(30)
[void]$http.DefaultRequestHeaders.UserAgent.ParseAdd('ma-collection-updater/1.0')
function Read-Json([string]$p) { [IO.File]::ReadAllText($p, [Text.Encoding]::UTF8) | ConvertFrom-Json }
function Write-Json([string]$p, $o) { [IO.File]::WriteAllText($p, (ConvertTo-Json -InputObject $o -Depth 14 -Compress), $utf8) }
function Set-Prop($o, [string]$n, $v) { if ($null -eq $v) { if ($o.PSObject.Properties[$n]) { $o.PSObject.Properties.Remove($n) } } else { $o | Add-Member -NotePropertyName $n -NotePropertyValue $v -Force } }
# même règle que Cardmarket : accents retirés, apostrophes et points supprimés, le reste devient des tirets
function Slug([string]$t) {
  $t = $t.Normalize([Text.NormalizationForm]::FormD)
  $t = -join ($t.ToCharArray() | Where-Object { [Globalization.CharUnicodeInfo]::GetUnicodeCategory($_) -ne 'NonSpacingMark' })
  $t = $t -replace "[’'`.:!?(),""]", '' -replace '&', ' ' -replace '[^A-Za-z0-9\-]+', ' '
  return ((($t.Trim() -replace '\s+', '-') -replace '-+', '-').Trim('-'))
}
$today = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd')
# identifiant pokemontcg.io d'une carte TCGdex : sv08-001 -> sv8-1, sv03.5-199 -> sv3pt5-199, swsh9tg-TG05 inchangé
function PtId([string]$setId, [string]$l) {
  $s = $setId -replace '\.5$', 'pt5' -replace '^([a-z]+)0+(\d)', '$1$2'
  $n = $l -replace '^0+(?=\d)', ''
  return "$s-$n"
}
# adresse lue, gardée seulement si elle correspond bien à la carte
function Check($c, [string]$loc) {
  $m = [regex]::Match($loc, '/Pokemon/Products/Singles/([^/?]+)/([^/?]+)')
  if (-not $m.Success) { return $null }
  $exp = [Uri]::UnescapeDataString($m.Groups[1].Value); $seg = [Uri]::UnescapeDataString($m.Groups[2].Value)
  $num = [string]$c.l; $nm = Slug ([string]$c.q)
  if (-not $nm -or -not $seg.StartsWith($nm + '-')) { return $null }
  if (-not $seg.EndsWith($num)) { return $null }
  $rest = $seg.Substring($nm.Length + 1, $seg.Length - $nm.Length - 1 - $num.Length)   # « V3-DRI » ou « DRI »
  if ($rest -notmatch '^(V\d+-)?[A-Za-z0-9]*[A-Za-z]$') { return $null }
  return "$exp/$seg"
}

$mem = [ordered]@{ u = @{}; t = @{} }
if (Test-Path "$T/cmlinks.json") {
  $j = Read-Json "$T/cmlinks.json"
  foreach ($p in $j.u.PSObject.Properties) { $mem.u[$p.Name] = $p.Value }
  foreach ($p in $j.t.PSObject.Properties) { $mem.t[$p.Name] = $p.Value }
}
$idx = Read-Json "$D/index.json"
$blocs = [ordered]@{}
foreach ($b in $idx.blocs) { $f = "$D/$($b.id).json"; if (Test-Path $f) { $blocs[$b.id] = @(Read-Json $f | ForEach-Object { $_ }) } }

# cartes à chercher : cotées, avec nom Cardmarket, sans adresse connue, pas d'essai raté depuis 7 jours
$todo = New-Object Collections.ArrayList
foreach ($bid in $blocs.Keys) { foreach ($s in $blocs[$bid]) { foreach ($c in @($s.cards)) {
      if (-not $c.cm -or -not $c.q -or $mem.u.ContainsKey($c.i)) { continue }
      $tr = $mem.t[$c.i]; if ($tr -and ((Get-Date $today) - (Get-Date $tr)).TotalDays -lt 7) { continue }
      [void]$todo.Add(@($s.id, $c))
    } } }
if ($todo.Count -gt $Max) { $todo = $todo.GetRange(0, $Max) }
"Cartes a chercher: $($todo.Count)"
$found = 0; $miss = 0
for ($i = 0; $i -lt $todo.Count; $i += 16) {
  $part = $todo.GetRange($i, [Math]::Min(16, $todo.Count - $i))
  $tasks = @(); foreach ($x in $part) { $tasks += $http.GetAsync('https://prices.pokemontcg.io/cardmarket/' + (PtId $x[0] ([string]$x[1].l))) }
  for ($k = 0; $k -lt $part.Count; $k++) {
    $c = $part[$k][1]; $u = $null
    try { $r = $tasks[$k].GetAwaiter().GetResult(); if ($r.Headers.Location) { $u = Check $c $r.Headers.Location.ToString() } } catch { }
    if ($u) { $mem.u[$c.i] = $u; [void]$mem.t.Remove($c.i); $found++ } else { $mem.t[$c.i] = $today; $miss++ }
  }
  if (($i / 16) % 100 -eq 0) { "$i / $($todo.Count)" }
}
"Adresses trouvees: $found ; sans adresse: $miss ; connues: $($mem.u.Count)"
$o = [ordered]@{ u = [ordered]@{}; t = [ordered]@{} }
foreach ($k in ($mem.u.Keys | Sort-Object)) { $o.u[$k] = $mem.u[$k] }
foreach ($k in ($mem.t.Keys | Sort-Object)) { $o.t[$k] = $mem.t[$k] }
Write-Json "$T/cmlinks.json" $o

# ---------- Adresse de chaque carte ----------
$withU = 0
foreach ($bid in $blocs.Keys) {
  foreach ($s in $blocs[$bid]) { foreach ($c in @($s.cards)) { $u = $mem.u[$c.i]; Set-Prop $c 'u' $u; if ($u) { $withU++ } } }
  Write-Json "$D/$bid.json" @($blocs[$bid])
}
"Cartes avec adresse exacte: $withU"
