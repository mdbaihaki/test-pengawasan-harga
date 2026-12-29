# API smoke test + latency benchmark. Prints status, cold/warm ms, bytes and a
# response fingerprint per endpoint (timestamp ignored) for before/after comparison.
# Usage: powershell -File scripts/bench-api.ps1 [-Base https://api.example.com] [-Out result.csv] [-BodyDir dir]
param([string]$Base = 'http://localhost:3001', [string]$Out = '', [string]$BodyDir = '')
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Web
function Q($h) { ($h.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$([System.Web.HttpUtility]::UrlEncode($_.Value))" }) -join '&' }
$v = 'CILI MERAH KULAI / KULAI HIBRID'; $p = 'RUNCIT'
$weeks = (Invoke-RestMethod "$Base/api/v1/fama/weeks?$(Q @{varieti=$v; peringkat=$p})" -TimeoutSec 120).data
$wk = ($weeks | Sort-Object { $m = [regex]::Match($_, 'M(\d+)\s*:\s*(\d+)'); [int]$m.Groups[2].Value * 100 + [int]$m.Groups[1].Value } -Descending)[0]
$f  = @{varieti=$v; peringkat=$p}
$fw = @{varieti=$v; peringkat=$p; minggu=$wk}
$targets = [ordered]@{
  'health'               = "/health"
  'years'                = "/api/v1/fama/years"
  'settings'             = "/api/v1/fama/settings"
  'weeks/latest'         = "/api/v1/fama/weeks/latest"
  'weeks'                = "/api/v1/fama/weeks?$(Q $f)"
  'hierarchy/jenis'      = "/api/v1/fama/hierarchy/jenis?$(Q @{peringkat=$p})"
  'hierarchy/varieti'    = "/api/v1/fama/hierarchy/varieti?$(Q @{peringkat=$p})"
  'hierarchy/negeri'     = "/api/v1/fama/hierarchy/negeri?$(Q $f)"
  'hierarchy/peringkat'  = "/api/v1/fama/hierarchy/peringkat?$(Q @{varieti=$v})"
  'catalog'              = "/api/v1/fama/catalog"
  'dates'                = "/api/v1/fama/dates?$(Q $fw)"
  'map'                  = "/api/v1/fama/map?$(Q $f)&geo=negeri"
  'map/change-summary'   = "/api/v1/fama/map/change-summary?$(Q @{peringkat=$p})"
  'price-range'          = "/api/v1/fama/price-range?$(Q $fw)"
  'units'                = "/api/v1/fama/units?$(Q $fw)"
  'trend-spc'            = "/api/v1/fama/trend-spc?$(Q $f)&days=365"
  'weekly'               = "/api/v1/fama/weekly?$(Q $f)&geo=negeri"
  'daily'                = "/api/v1/fama/daily?$(Q $fw)&geo=negeri&limit=100"
  'monthly'              = "/api/v1/fama/monthly?$(Q $f)"
  'powerbi/embed'        = "/api/v1/powerbi/embed"
}
$rows = foreach ($k in $targets.Keys) {
  $url = "$Base$($targets[$k])"; $res = @()
  foreach ($i in 1..2) {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try { $r = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 180 -Headers @{'Accept-Encoding'='gzip'}; $code = $r.StatusCode; $body = $r.Content } catch { $code = $_.Exception.Response.StatusCode.value__; $body = '' }
    $res += [pscustomobject]@{ ms = $sw.ElapsedMilliseconds; code = $code; bytes = [Text.Encoding]::UTF8.GetByteCount($body); body = $body }
  }
  $hash = if ($res[1].body) { $j = $res[1].body | ConvertFrom-Json; if ($j.PSObject.Properties.Name -contains 'timestamp') { $j.timestamp = $null }; $s = $j | ConvertTo-Json -Depth 20 -Compress; ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($s)))).Replace('-','').Substring(0,12) } else { '' }
  if ($BodyDir) { New-Item -ItemType Directory -Force $BodyDir | Out-Null; [IO.File]::WriteAllText((Join-Path $BodyDir (($k -replace '[\\/]','_') + '.json')), $res[1].body) }
  [pscustomobject]@{ endpoint = $k; status = $res[1].code; cold_ms = $res[0].ms; warm_ms = $res[1].ms; bytes = $res[1].bytes; shape_hash = $hash }
}
"latest week used: $wk"
$rows | Format-Table -AutoSize
if ($Out) { $rows | Export-Csv $Out -NoTypeInformation }


