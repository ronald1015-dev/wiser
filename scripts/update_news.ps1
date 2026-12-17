<#
  Wiser HK Local 10-Media Direct News Updater (Pure Windows PowerShell - No Python Needed!)
  Scrapes: HK01, Now News, TVB News, on.cc, Ming Pao, Yahoo HK, Sing Tao, RTHK, info.gov.hk, Transport Dept
  Performs: Stage-2 article intro fetch -> HK location extraction -> LandsD ALS geocoding -> Cross-media Event Merging
  Outputs: data/news.geojson & data/news-data.js
#>
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Root = Split-Path -Parent $PSScriptRoot
$NewsJsonPath = Join-Path $Root "data\news.geojson"
$NewsJsPath   = Join-Path $Root "data\news-data.js"
$CorrPath     = Join-Path $Root "data\location_corrections.json"
$NowIso = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")

# Load self-learning location corrections dictionary
$CorrectionsPlaces = @{}
if (Test-Path $CorrPath) {
  try {
    $cJson = Get-Content $CorrPath -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($p in $cJson.places.PSObject.Properties) {
      $CorrectionsPlaces[$p.Name] = $p.Value
    }
    Write-Host "[OK] Loaded $($CorrectionsPlaces.Count) learned location rules from location_corrections.json"
  } catch {}
}

$DistrictCentroids = @{
  "中西區"=@(22.2819,114.1549); "中環"=@(22.2819,114.1581); "金鐘"=@(22.2790,114.1647); "上環"=@(22.2864,114.1517)
  "灣仔"=@(22.2770,114.1751); "銅鑼灣"=@(22.2804,114.1852); "跑馬地"=@(22.2697,114.1855); "天后"=@(22.2827,114.1917)
  "北角"=@(22.2910,114.2008); "鰂魚涌"=@(22.2879,114.2098); "太古"=@(22.2846,114.2165); "筲箕灣"=@(22.2788,114.2292)
  "柴灣"=@(22.2643,114.2367); "香港仔"=@(22.2481,114.1553); "鴨脷洲"=@(22.2435,114.1542); "黃竹坑"=@(22.2481,114.1682)
  "尖沙咀"=@(22.2974,114.1722); "佐敦"=@(22.3049,114.1717); "油麻地"=@(22.3129,114.1710); "旺角"=@(22.3193,114.1694)
  "太子"=@(22.3245,114.1683); "大角咀"=@(22.3214,114.1618); "深水埗"=@(22.3307,114.1622); "長沙灣"=@(22.3355,114.1563)
  "荔枝角"=@(22.3372,114.1483); "美孚"=@(22.3378,114.1376); "紅磡"=@(22.3046,114.1869); "土瓜灣"=@(22.3175,114.1886)
  "何文田"=@(22.3156,114.1802); "九龍塘"=@(22.3369,114.1761); "九龍城"=@(22.3282,114.1916); "啟德"=@(22.3313,114.1999)
  "黃大仙"=@(22.3420,114.1937); "鑽石山"=@(22.3401,114.2017); "慈雲山"=@(22.3489,114.2008); "新蒲崗"=@(22.3357,114.1973)
  "九龍灣"=@(22.3232,114.2142); "牛頭角"=@(22.3155,114.2190); "觀塘"=@(22.3121,114.2264); "藍田"=@(22.3068,114.2333)
  "油塘"=@(22.2977,114.2377); "將軍澳"=@(22.3075,114.2598); "坑口"=@(22.3156,114.2644); "寶琳"=@(22.3225,114.2582)
  "西貢"=@(22.3814,114.2708); "荃灣"=@(22.3707,114.1178); "葵涌"=@(22.3569,114.1286); "青衣"=@(22.3583,114.1066)
  "沙田"=@(22.3821,114.1877); "大圍"=@(22.3729,114.1786); "火炭"=@(22.3953,114.1983); "馬鞍山"=@(22.4245,114.2317)
  "大埔"=@(22.4508,114.1642); "粉嶺"=@(22.4922,114.1387); "上水"=@(22.5011,114.1277); "元朗"=@(22.4445,114.0222)
  "天水圍"=@(22.4586,114.0033); "屯門"=@(22.3908,113.9770); "東涌"=@(22.2891,113.9410); "大嶼山"=@(22.2614,113.9461)
}

$Hdr = @{
  "User-Agent" = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
}

function Get-Utf8Text([string]$Url, [int]$Timeout = 6) {
  $req = [System.Net.HttpWebRequest]::Create($Url)
  $req.UserAgent = $Hdr["User-Agent"]
  $req.Timeout = $Timeout * 1000
  $req.ReadWriteTimeout = $Timeout * 1000
  $resp = $req.GetResponse()
  try {
    $sr = New-Object System.IO.StreamReader($resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
    return $sr.ReadToEnd()
  } finally {
    $resp.Close()
  }
}

function Clean-Html([string]$t) {
  if (-not $t) { return "" }
  $t = [regex]::Replace($t, "<script[\s\S]*?</script>", " ", "IgnoreCase")
  $t = [regex]::Replace($t, "<style[\s\S]*?</style>", " ", "IgnoreCase")
  $t = [regex]::Replace($t, "<[^>]+>", " ")
  $t = [System.Net.WebUtility]::HtmlDecode($t)
  return ([regex]::Replace($t, "\s+", " ")).Trim()
}

function Parse-IsoDate([string]$s) {
  if (-not $s) { return $NowIso }
  try { return ([datetime]::Parse($s)).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ") }
  catch { return $NowIso }
}

function Make-Id([string]$s) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($s)
  $hash = ([System.Security.Cryptography.SHA1]::Create()).ComputeHash($bytes)
  return ([System.BitConverter]::ToString($hash)).Replace("-","").Substring(0,12).ToLower()
}

$RawItems = New-Object System.Collections.ArrayList

function Add-Raw($source, $title, $desc, $url, $pubIso) {
  $title = (Clean-Html $title)
  if (-not $title -or -not $url) { return }
  [void]$RawItems.Add([pscustomobject]@{
    source = $source; title = $title; desc = (Clean-Html $desc); url = $url.Trim(); published_at = $pubIso
  })
}

# 1. HK01 (JSON API: Local + Breaking)
foreach ($catId in @(2, 6)) {
  try {
    $j = (Get-Utf8Text "https://web-data.api.hk01.com/v2/feed/category/$catId`?offset=0&limit=25") | ConvertFrom-Json
    $c = 0
    foreach ($it in $j.items) {
      $d = $it.data
      if ($d.title -and $d.canonicalUrl) {
        $pub = if ($d.publishTime) { ([datetimeoffset]::FromUnixTimeSeconds([long]$d.publishTime)).UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ssZ") } else { $NowIso }
        Add-Raw "HK01 香港01" $d.title $d.description $d.canonicalUrl $pub
        $c++
      }
    }
    Write-Host "[OK] HK01 (cat=$catId): $c items"
  } catch { Write-Host "[WARN] HK01 cat=$catId failed" }
}

# 2. Now News (Official JSON API v2)
try {
  $j = (Get-Utf8Text "https://newsapi1.now.com/pccw-news-api/api/getNewsListv2?category=119&pageNo=1&pageSize=30") | ConvertFrom-Json
  $c = 0
  foreach ($row in $j) {
    if ($row.title -and $row.newsId) {
      $pub = if ($row.publishDate -and [double]$row.publishDate -gt 1e11) { ([datetimeoffset]::FromUnixTimeMilliseconds([long]$row.publishDate)).UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ssZ") } else { $NowIso }
      Add-Raw "Now 新聞" $row.title $row.summary "https://news.now.com/home/local/player?newsId=$($row.newsId)" $pub
      $c++
    }
  }
  Write-Host "[OK] Now 新聞: $c items"
} catch { Write-Host "[WARN] Now News failed" }

# 3. TVB News & on.cc 東網 (Direct HTML + site-scoped RSS for complete breaking coverage)
try {
  $html = Get-Utf8Text "https://hk.on.cc/hk/news/index.html"
  $seen = @{}
  $c = 0
  foreach ($m in [regex]::Matches($html, 'href="(/hk/bkn/cnt/news/[^"]+\.html)"[\s\S]{0,420}?<span[^>]*>([^<]{5,90})</span>')) {
    $path = $m.Groups[1].Value; $t = $m.Groups[2].Value
    if (-not $seen.ContainsKey($path)) {
      $seen[$path] = $true
      Add-Raw "on.cc 東網" $t "" "https://hk.on.cc$path" $NowIso
      $c++
    }
  }
  Write-Host "[OK] on.cc 東網 (Direct HTML): $c items"
} catch { Write-Host "[WARN] on.cc HTML failed" }

# 4-9. Official RSS Feeds (Ming Pao, Yahoo HK, RTHK, info.gov.hk, SingTao, TVB, on.cc)
$RssFeeds = @(
  @("明報即時新聞", "https://news.mingpao.com/rss/ins/s00001.xml", 35),
  @("Yahoo 香港新聞", "https://hk.news.yahoo.com/rss/hong-kong", 30),
  @("RTHK 本地新聞", "https://rthk.hk/rthk/news/rss/c_expressnews_clocal.xml", 30),
  @("政府新聞公報", "https://www.info.gov.hk/gia/rss/general_zh.xml", 30),
  @("星島頭條", "https://news.google.com/rss/search?q=$([uri]::EscapeDataString('site:stheadline.com (爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 交通意外 OR 工程 OR 工業意外 OR 地盤意外)'))&hl=zh-HK&gl=HK&ceid=HK:zh-Hant", 20),
  @("TVB 無綫新聞", "https://news.google.com/rss/search?q=$([uri]::EscapeDataString('site:news.tvb.com (爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 交通意外 OR 工程 OR 集體運輸 OR 招標 OR 工業意外 OR 地盤意外)'))&hl=zh-HK&gl=HK&ceid=HK:zh-Hant", 20),
  @("on.cc 東網", "https://news.google.com/rss/search?q=$([uri]::EscapeDataString('site:hk.on.cc (爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 交通意外 OR 工程 OR 集體運輸 OR 招標 OR 工業意外 OR 地盤意外)'))&hl=zh-HK&gl=HK&ceid=HK:zh-Hant", 20),
  @("香港基建工程新聞", "https://news.google.com/rss/search?q=$([uri]::EscapeDataString('香港 (基建 OR 集體運輸 OR 綠色集運 OR 招標 OR 動工 OR 通車 OR 幹線 OR 填海 OR 北部都會區 OR 工業意外 OR 工程意外 OR 地盤意外 OR 墮棚) when:2d'))&hl=zh-HK&gl=HK&ceid=HK:zh-Hant", 20)
)
foreach ($f in $RssFeeds) {
  try {
    [xml]$xml = Get-Utf8Text $f[1]
    $c = 0
    foreach ($it in ($xml.rss.channel.item | Select-Object -First $f[2])) {
      Add-Raw $f[0] ([string]$it.title) ([string]$it.description) ([string]$it.link) (Parse-IsoDate ([string]$it.pubDate))
      $c++
    }
    Write-Host "[OK] $($f[0]): $c items"
  } catch { Write-Host "[WARN] $($f[0]) failed" }
}

# 10. Transport Department Special Traffic News XML
try {
  [xml]$tdXml = Get-Utf8Text "https://resource.data.one.gov.hk/td/tc/specialtrafficnews.xml"
  $c = 0
  foreach ($msg in ($tdXml.SelectNodes("//message") | Select-Object -First 20)) {
    $txt = Clean-Html ($msg.ChinText)
    if ($txt) {
      $t = if ($txt.Length -gt 65) { $txt.Substring(0,65) + "..." } else { $txt }
      Add-Raw "運輸署特別交通消息" $t $txt "https://www.td.gov.hk/tc/special_news/spnews.htm" $NowIso
      $c++
    }
  }
  Write-Host "[OK] 運輸署特別交通消息: $c items"
} catch { Write-Host "[WARN] TD Traffic failed" }

# 11. Phase 2 Social Media & Forum Feeds (last 7 days; UI slider filters 2h / 24h / 7d)
$SocialCutoff = (Get-Date).ToUniversalTime().AddDays(-7)
$SocialKw = "(爆水管 OR 水浸 OR 山泥傾瀉 OR 塌樹 OR 停電 OR 路陷 OR 封路 OR 火警 OR 交通意外 OR 塞車 OR 突發 OR 基建 OR 集體運輸 OR 綠色集運 OR 北部都會區 OR 工業意外 OR 工程意外 OR 地盤意外)"
$SocialFeeds = @(
  @("LIHKG 連登", "site:lihkg.com $SocialKw when:7d"),
  @("Facebook 公開貼文", "site:facebook.com 香港 $SocialKw when:7d"),
  @("Instagram 公開貼文", "site:instagram.com 香港 $SocialKw when:7d"),
  @("Threads 公開貼文", "site:threads.net 香港 $SocialKw when:7d")
)
foreach ($sf in $SocialFeeds) {
  try {
    $su = "https://news.google.com/rss/search?q=$([uri]::EscapeDataString($sf[1]))&hl=zh-HK&gl=HK&ceid=HK:zh-Hant"
    [xml]$sxml = Get-Utf8Text $su
    $sc = 0
    foreach ($it in ($sxml.rss.channel.item | Select-Object -First 20)) {
      $pubIso = Parse-IsoDate ([string]$it.pubDate)
      try {
        if ([datetime]::Parse($pubIso).ToUniversalTime() -lt $SocialCutoff) { continue }
      } catch {}
      Add-Raw $sf[0] ([string]$it.title) ([string]$it.description) ([string]$it.link) $pubIso
      $sc++
    }
    Write-Host "[OK] $($sf[0]) (24h): $sc items"
  } catch { Write-Host "[WARN] $($sf[0]) failed" }
}

function Get-SourceTier([string]$src) {
  if ($src -match "LIHKG|Facebook|Instagram|Threads|Telegram") { return "social" }
  return "media"
}

Write-Host "Total raw headlines collected across 10 outlets: $($RawItems.Count)"

# Classification & HK Location Regex
function Classify-Text([string]$t) {
  if ($t -match "爆水管|爆喉|食水管|鹹水管|水管爆裂|暫停食水|水務署|爆鹹水|爆食水") { return @("water", "水務署 (WSD)") }
  if ($t -match "水浸|嚴重水浸|渠務署|淤塞|雨水渠|排洪") { return @("flooding", "渠務署 (DSD)") }
  if ($t -match "山泥傾瀉|斜坡|塌山泥|擋土牆|土力工程處|落石") { return @("slope", "土木工程拓展署 (CEDD)") }
  if ($t -match "塌樹|大樹倒塌|樹枝塌下|塌棚") { return @("tree", "康文署 / 路政署") }
  if ($t -match "封路|交通意外|全線封閉|行車線封閉|路陷|地陷|相撞|翻側|直撼|撞車|交通受阻") { return @("traffic", "運輸署 (TD)") }
  if ($t -match "火警|三級火|二級火|起火|冒煙|棚架火|棚網|爆炸") { return @("fire", "消防處 (FSD)") }
  if ($t -match "停電|電力故障|電壓驟降|電纜|變電站") { return @("power", "機電工程署 / 電力公司") }
  if ($t -match "工業意外|工程意外|地盤意外|奪命工傷|致命工傷|工傷|高處墮下|墮棚|塌棚|工人墮|工人被壓|工人觸電|吊臂|吊運意外|天秤倒塌|密閉空間|勞工處") { return @("industrial", "勞工處 / 屋宇署 / 發展局") }
  if ($t -match "地盤|大型工程|基建工程|渠務工程|水務工程|道路工程|隧道工程|工程車|天秤|棚架|基建|挖掘|集體運輸|綠色集運|綠色運輸|智軌|北環綫|東九龍綫|填海|北部都會區|幹線|幹道|新鐵路|路政署") { return @("construction", "發展局 / 路政署 / 運流局") }
  return $null
}

$PlaceRx = [regex]"((?:中西區|中環|金鐘|上環|西營盤|堅尼地城|灣仔|銅鑼灣|跑馬地|天后|炮台山|北角|鰂魚涌|太古|西灣河|筲箕灣|柴灣|小西灣|香港仔|鴨脷洲|黃竹坑|薄扶林|赤柱|淺水灣|尖沙咀|佐敦|油麻地|旺角|太子|大角咀|深水埗|長沙灣|荔枝角|美孚|石硤尾|紅磡|土瓜灣|何文田|九龍塘|九龍城|啟德|黃大仙|鑽石山|慈雲山|新蒲崗|樂富|九龍灣|牛頭角|觀塘|藍田|油塘|秀茂坪|將軍澳|坑口|寶琳|調景嶺|康城|西貢|清水灣|荃灣|葵涌|青衣|葵芳|荔景|沙田|大圍|火炭|馬鞍山|大埔|粉嶺|上水|元朗|天水圍|屯門|洪水橋|東涌|大嶼山|赤鱲角|機場|長洲|南丫島|大欖隧道|獅子山隧道|紅隧|西隧|東隧|吐露港公路|屯門公路|呈祥道|龍翔道|觀塘繞道|東區走廊)(?:[\u4e00-\u9fff0-9]{0,12}(?:道|街|路|邨|苑|廣場|中心|大廈|站|隧道|大橋|公路|交匯處|天橋|斜坡|公園|工業大廈))?)"

function Fetch-ArticleIntro([string]$url) {
  if (-not $url -or $url -match "news\.google\.com|td\.gov\.hk") { return "" }
  try {
    $html = Get-Utf8Text $url
    $chunks = @()
    $tot = 0
    foreach ($m in [regex]::Matches($html, "<p[^>]*>([\s\S]*?)</p>", "IgnoreCase")) {
      $txt = Clean-Html $m.Groups[1].Value
      if ($txt.Length -ge 18 -and $txt -notmatch "版權所有|下載App|Cookie|私隱政策") {
        $chunks += $txt
        $tot += $txt.Length
        if ($tot -ge 420) { break }
      }
    }
    $joined = ($chunks -join " ")
    if ($joined.Length -gt 420) { return $joined.Substring(0, 420) }
    return $joined
  } catch { return "" }
}

function Haversine-M($lat1, $lon1, $lat2, $lon2) {
  $r = 6371000.0
  $p1 = $lat1 * [math]::PI / 180; $p2 = $lat2 * [math]::PI / 180
  $dp = ($lat2 - $lat1) * [math]::PI / 180; $dl = ($lon2 - $lon1) * [math]::PI / 180
  $a = [math]::Pow([math]::Sin($dp/2),2) + [math]::Cos($p1)*[math]::Cos($p2)*[math]::Pow([math]::Sin($dl/2),2)
  return $r * 2 * [math]::Atan2([math]::Sqrt($a), [math]::Sqrt(1 - $a))
}

function Title-Sim([string]$t1, [string]$t2) {
  $c1 = [regex]::Replace($t1, "[^\u4e00-\u9fffA-Za-z0-9]", "")
  $c2 = [regex]::Replace($t2, "[^\u4e00-\u9fffA-Za-z0-9]", "")
  if ($c1.Length -lt 2 -or $c2.Length -lt 2) { return 0.0 }
  $b1 = @{}; for ($i=0; $i -lt $c1.Length-1; $i++) { $b1[$c1.Substring($i,2)] = $true }
  $b2 = @{}; for ($i=0; $i -lt $c2.Length-1; $i++) { $b2[$c2.Substring($i,2)] = $true }
  $inter = 0
  foreach ($k in $b1.Keys) { if ($b2.ContainsKey($k)) { $inter++ } }
  $union = $b1.Count + $b2.Count - $inter
  if ($union -le 0) { return 0.0 }
  return [double]$inter / [double]$union
}

# Filter relevant articles & run Stage-2 intro fetch
$Events = New-Object System.Collections.ArrayList
$ProcessedUrls = @{}
$MergedCount = 0

foreach ($it in $RawItems) {
  if ($ProcessedUrls.ContainsKey($it.url)) { continue }
  $cls = Classify-Text "$($it.title) $($it.desc)"
  if (-not $cls) { continue }
  $ProcessedUrls[$it.url] = $true

  # Stage-2: Fetch article intro for more precise location!
  $intro = if ($Events.Count -lt 35) { Fetch-ArticleIntro $it.url } else { "" }
  $fullText = "$($it.title) $($it.desc) $intro"

  # Pick longest/most specific HK place match
  $loc = ""
  foreach ($m in $PlaceRx.Matches($fullText)) {
    if ($m.Groups[1].Value.Length -gt $loc.Length) { $loc = $m.Groups[1].Value }
  }

  $geom = $null; $hkN = $null; $hkE = $null; $hasLoc = $false

  # Layer 1: Check self-learning location_corrections.json first (longest matching key wins)
  $bestCorrKey = ""
  foreach ($ck in $CorrectionsPlaces.Keys) {
    if ($ck -and ($loc.Contains($ck) -or $fullText.Contains($ck)) -and $ck.Length -gt $bestCorrKey.Length) {
      $bestCorrKey = $ck
    }
  }
  if ($bestCorrKey -ne "") {
    $cp = $CorrectionsPlaces[$bestCorrKey]
    $geom = @{ type = "Point"; coordinates = @([double]$cp.lon, [double]$cp.lat) }
    $hkN = $cp.hk80_northing; $hkE = $cp.hk80_easting; $hasLoc = $true
    if ($loc -eq "") { $loc = $bestCorrKey }
  }
  elseif ($loc -ne "") {
    # Layer 2: Detect expected district centroid (check $loc FIRST, then $fullText!)
    $expCenter = $null
    foreach ($dk in $DistrictCentroids.Keys) {
      if ($loc.Contains($dk)) { $expCenter = $DistrictCentroids[$dk]; break }
    }
    if (-not $expCenter) {
      foreach ($dk in $DistrictCentroids.Keys) {
        if ($fullText.Contains($dk)) { $expCenter = $DistrictCentroids[$dk]; break }
      }
    }

    # Layer 3: ALS Top-5 candidates checked against District Fence (<= 4.8 km)
    try {
      $als = Invoke-RestMethod "https://www.als.gov.hk/lookup?q=$([uri]::EscapeDataString($loc))&n=5" -Headers @{"Accept"="application/json"; "User-Agent"=$Hdr["User-Agent"]} -TimeoutSec 6
      foreach ($s in $als.SuggestedAddress) {
        $geo = $s.Address.PremisesAddress.GeospatialInformation
        if ($geo -is [array]) { $geo = $geo[0] }
        $lat = [double]$geo.Latitude; $lon = [double]$geo.Longitude
        if ($lat -lt 22.12 -or $lat -gt 22.58 -or $lon -lt 113.80 -or $lon -gt 114.45) { continue }
        if ($expCenter) {
          $dm = Haversine-M $lat $lon $expCenter[0] $expCenter[1]
          if ($dm -gt 4800) { continue }
        }
        $geom = @{ type = "Point"; coordinates = @($lon, $lat) }
        $hkN = [int][math]::Round([double]$geo.Northing)
        $hkE = [int][math]::Round([double]$geo.Easting)
        $hasLoc = $true
        break
      }
    } catch {}

    # Fallback to verified district centroid if all ALS results failed District Fence
    if (-not $hasLoc -and $expCenter) {
      $geom = @{ type = "Point"; coordinates = @([double]$expCenter[1], [double]$expCenter[0]) }
      $hasLoc = $true
    }
  }

  $summary = if ($intro.Length -gt 20) { if ($intro.Length -gt 110) { $intro.Substring(0,110) + "..." } else { $intro } }
             elseif ($it.desc.Length -gt 10) { if ($it.desc.Length -gt 110) { $it.desc.Substring(0,110) + "..." } else { $it.desc } }
             else { $it.title }

  $tier = Get-SourceTier $it.source
  $repObj = @{ source = $it.source; title = $it.title; url = $it.url; published_at = $it.published_at; tier = $tier }

  # Cross-Media Event Merging check
  $mergedInto = $null
  foreach ($ev in $Events) {
    if ($ev.properties.category -ne $cls[0]) { continue }
    $isMatch = $false
    if ($ev.geometry -and $geom) {
      $d = Haversine-M $ev.geometry.coordinates[1] $ev.geometry.coordinates[0] $geom.coordinates[1] $geom.coordinates[0]
      if ($d -le 350) { $isMatch = $true }
    }
    if (-not $isMatch -and (Title-Sim $ev.properties.title $it.title) -ge 0.34) {
      $isMatch = $true
    }
    if ($isMatch) { $mergedInto = $ev; break }
  }

  if ($mergedInto) {
    $hasSrc = $false
    foreach ($r in $mergedInto.properties.reports) {
      if ($r.source -eq $it.source -or $r.url -eq $it.url) { $hasSrc = $true; break }
    }
    if (-not $hasSrc) {
      $mergedInto.properties.reports += $repObj
      $mergedInto.properties.report_count = $mergedInto.properties.reports.Count
      if ($tier -eq "media") { $mergedInto.properties.source_tier = "media" }
      if ($tier -eq "social") { $mergedInto.properties.has_social = $true }
      $MergedCount++
    }
    if (-not $mergedInto.geometry -and $geom) {
      $mergedInto.geometry = $geom
      $mergedInto.properties.location_name = $loc
      $mergedInto.properties.has_location = $true
      $mergedInto.properties.hk80_northing = $hkN
      $mergedInto.properties.hk80_easting = $hkE
    }
  } else {
    $feat = @{
      type = "Feature"
      geometry = $geom
      properties = @{
        id = Make-Id "$($it.source)|$($it.title)"
        title = $it.title
        summary = $summary
        category = $cls[0]
        department = $cls[1]
        location_name = if ($hasLoc) { $loc } else { "" }
        has_location = $hasLoc
        hk80_northing = $hkN
        hk80_easting = $hkE
        nearest_lamppost = ""
        source = $it.source
        source_tier = $tier
        has_social = ($tier -eq "social")
        url = $it.url
        published_at = $it.published_at
        report_count = 1
        reports = @($repObj)
      }
    }
    [void]$Events.Add($feat)
  }
}

$Sorted = $Events | Sort-Object { $_.properties.published_at } -Descending
$MappedN = ($Sorted | Where-Object { $_.geometry -ne $null }).Count
$UnmappedN = $Sorted.Count - $MappedN

$Out = @{
  type = "FeatureCollection"
  metadata = @{
    generated_at = $NowIso
    total_records = $Sorted.Count
    mapped_records = $MappedN
    unmapped_records = $UnmappedN
    merged_reports = $MergedCount
    sources_active = 10
  }
  features = @($Sorted)
}

$JsonText = $Out | ConvertTo-Json -Depth 7
[System.IO.File]::WriteAllText($NewsJsonPath, $JsonText, [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText($NewsJsPath, "window.WISER_NEWS_DATA = $JsonText;`n", [System.Text.UTF8Encoding]::new($false))

Write-Host "========================================================"
Write-Host "[DONE] Saved $($Sorted.Count) merged events (Mapped: $MappedN | Unmapped: $UnmappedN | Cross-media merges: $MergedCount)"
Write-Host "Updated: data\news.geojson & data\news-data.js"
Write-Host "Refresh your browser (F5) on index.html to see the latest news!"
