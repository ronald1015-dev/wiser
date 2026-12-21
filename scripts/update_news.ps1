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
  "西營盤"=@(22.2860,114.1422); "堅尼地城"=@(22.2812,114.1277); "半山"=@(22.2782,114.1502); "山頂"=@(22.2711,114.1490)
  "灣仔"=@(22.2770,114.1751); "銅鑼灣"=@(22.2804,114.1852); "跑馬地"=@(22.2697,114.1855); "天后"=@(22.2827,114.1917)
  "炮台山"=@(22.2877,114.1939); "北角"=@(22.2910,114.2008); "鰂魚涌"=@(22.2879,114.2098); "太古"=@(22.2846,114.2165)
  "西灣河"=@(22.2821,114.2225); "筲箕灣"=@(22.2788,114.2292); "杏花邨"=@(22.2768,114.2398); "柴灣"=@(22.2643,114.2367)
  "小西灣"=@(22.2625,114.2496); "香港仔"=@(22.2481,114.1553); "鴨脷洲"=@(22.2435,114.1542); "黃竹坑"=@(22.2481,114.1682)
  "薄扶林"=@(22.2654,114.1329); "赤柱"=@(22.2186,114.2119); "淺水灣"=@(22.2366,114.1972)
  "尖沙咀"=@(22.2974,114.1722); "西九龍"=@(22.3046,114.1615); "佐敦"=@(22.3049,114.1717); "油麻地"=@(22.3129,114.1710)
  "旺角"=@(22.3193,114.1694); "太子"=@(22.3245,114.1683); "大角咀"=@(22.3214,114.1618); "深水埗"=@(22.3307,114.1622)
  "長沙灣"=@(22.3355,114.1563); "荔枝角"=@(22.3372,114.1483); "美孚"=@(22.3378,114.1376); "石硤尾"=@(22.3320,114.1684)
  "紅磡"=@(22.3046,114.1869); "土瓜灣"=@(22.3175,114.1886); "何文田"=@(22.3156,114.1802); "九龍塘"=@(22.3369,114.1761)
  "九龍城"=@(22.3282,114.1916); "啟德"=@(22.3254,114.1967); "黃大仙"=@(22.3420,114.1937); "鑽石山"=@(22.3401,114.2017)
  "慈雲山"=@(22.3489,114.2008); "新蒲崗"=@(22.3357,114.1973); "樂富"=@(22.3381,114.1872); "彩虹"=@(22.3349,114.2089)
  "九龍灣"=@(22.3232,114.2142); "牛頭角"=@(22.3155,114.2190); "觀塘"=@(22.3121,114.2264); "秀茂坪"=@(22.3198,114.2317)
  "藍田"=@(22.3068,114.2333); "油塘"=@(22.2977,114.2377); "將軍澳"=@(22.3075,114.2598); "坑口"=@(22.3156,114.2644)
  "寶琳"=@(22.3225,114.2582); "調景嶺"=@(22.3046,114.2525); "日出康城"=@(22.2957,114.2707); "西貢"=@(22.3814,114.2708)
  "清水灣"=@(22.3247,114.2943); "荃灣"=@(22.3707,114.1178); "深井"=@(22.3672,114.0604); "葵涌"=@(22.3569,114.1286)
  "葵芳"=@(22.3569,114.1277); "青衣"=@(22.3583,114.1066); "沙田"=@(22.3821,114.1877); "大圍"=@(22.3729,114.1786)
  "火炭"=@(22.3953,114.1983); "石門"=@(22.3879,114.2084); "馬鞍山"=@(22.4245,114.2317); "科學園"=@(22.4260,114.2116)
  "大埔"=@(22.4508,114.1642); "粉嶺"=@(22.4922,114.1387); "上水"=@(22.5011,114.1277); "古洞"=@(22.5072,114.1008)
  "新田"=@(22.5023,114.0757); "落馬洲"=@(22.5150,114.0715); "元朗"=@(22.4445,114.0222); "天水圍"=@(22.4586,114.0033)
  "洪水橋"=@(22.4337,113.9949); "厦村"=@(22.4437,113.9927); "屯門"=@(22.3908,113.9770); "掃管笏"=@(22.3712,113.9947)
  "東涌"=@(22.2891,113.9410); "赤鱲角"=@(22.3080,113.9185); "機場"=@(22.3080,113.9185); "愉景灣"=@(22.2974,114.0170)
  "大嶼山"=@(22.2614,113.9461); "長洲"=@(22.2085,114.0282); "南丫島"=@(22.2266,114.1114)
}

$Landmarks = @{
  "銅鑼灣百德新街"=@(22.28045,114.18525,"銅鑼灣"); "百德新街"=@(22.28045,114.18525,"銅鑼灣")
  "尖沙咀站"=@(22.29742,114.17220,"尖沙咀"); "大埔公路沙田嶺段"=@(22.35780,114.16560,"沙田")
  "啟德站"=@(22.33134,114.19990,"啟德"); "啟德車站廣場"=@(22.33134,114.19990,"啟德"); "啟德體育園"=@(22.32280,114.19720,"啟德")
  "愛蝶灣"=@(22.28238,114.22856,"筲箕灣"); "筲箕灣愛賢街及愛禮街"=@(22.28238,114.22856,"筲箕灣")
  "赤柱廣場"=@(22.21860,114.20930,"赤柱"); "沙田石門大涌橋路"=@(22.38790,114.20840,"石門")
  "大埔頌雅苑"=@(22.45960,114.16690,"大埔"); "油塘油美苑"=@(22.29620,114.23850,"油塘")
  "葵涌美適工業大廈"=@(22.35680,114.12920,"葵涌"); "中環站"=@(22.28193,114.15813,"中環")
  "金鐘站"=@(22.27898,114.16469,"金鐘"); "旺角站"=@(22.31926,114.16935,"旺角")
  "旺角朗豪坊"=@(22.31823,114.16866,"旺角"); "太子站"=@(22.32450,114.16826,"太子")
  "紅隧"=@(22.30140,114.18120,"紅磡"); "海底隧道"=@(22.30140,114.18120,"紅磡")
  "西隧"=@(22.30460,114.15710,"油麻地"); "東隧"=@(22.29950,114.23040,"油塘")
  "獅子山隧道"=@(22.35680,114.17820,"沙田"); "大欖隧道"=@(22.41760,114.06310,"元朗")
  "吐露港公路"=@(22.42620,114.20540,"大埔"); "屯門公路"=@(22.36520,114.03720,"屯門")
  "呈祥道"=@(22.34180,114.14920,"深水埗"); "龍翔道"=@(22.34260,114.19040,"黃大仙")
  "觀塘繞道"=@(22.31250,114.21950,"觀塘"); "東區走廊"=@(22.28780,114.21360,"北角")
  "港珠澳大橋"=@(22.31640,113.95080,"機場"); "香港國際機場"=@(22.30800,113.91850,"機場")
  "香港科學園"=@(22.42600,114.21160,"科學園"); "廣華醫院"=@(22.31490,114.17220,"油麻地")
  "瑪麗醫院"=@(22.27040,114.13120,"薄扶林"); "威爾斯親王醫院"=@(22.37970,114.20160,"沙田")
  "伊利沙伯醫院"=@(22.30890,114.17530,"油麻地"); "屯門醫院"=@(22.40740,113.97620,"屯門")
  "東區醫院"=@(22.26950,114.23610,"柴灣")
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

# Noise/Foreign Filtering, Classification & HK Location Regex
$NoiseRx = [regex]"現貨發售|合金車仔|玩具|模型|優惠碼|限時優惠|好人好事合集|懶人包|今日新聞\d+分鐘|(?:火警|消防|疏散|逃生|防火|防汛|救援|應急)[\u4e00-\u9fff]{0,6}演習|防災應急活動|應急教育日|防火應急|火警調查犬|火警偵測系統|專題講座|攤位遊戲|聖誕好去處|賞楓好去處|親子好去處|火災危險警告|十級火警|過熱火警風險|海關發禁售令|公開聆訊|帳目委員會|預言|靈媒|行貨\s*[•・,，]?\s*\d+\s*手|0首|先驗後買|高價收車|保證(?:車輛)?(?:冇|無|沒有)[\u4e00-\u9fff，,、\/]{0,10}水浸|(?:冇|無)撞過[，,\s]*(?:冇|無)水浸"
$ForeignRx = [regex]"秘魯|東京|日本|台灣|台北|高雄|韓國|首爾|泰國|曼谷|印尼|菲律賓|馬來西亞|新加坡|美國|英國|倫敦|紐約|加拿大|澳洲|俄羅斯|烏克蘭|以色列|四川|華盛頓|彰化|捷運|巡防艦|宜陽號|人民幣|以色利"
$SuicideRx = [regex]"珍惜生命|防止自殺|求助熱線|撒瑪利亞|生命熱線|輕生|尋短|自殺|燒炭|企圖自殺|企跳|危坐|墮樓"
$WorkerContextRx = [regex]"地盤|工地|工人|男工|女工|工友|工業意外|工程意外|棚架|吊船|竹棚"
$FireFpStripRx = [regex]"爆炸頭|爆炸性|爆炸糖|火警逃生|火警演習|火警調查犬|火警偵測|火警風險|火災危險警告|十級火警"
$FloodFpStripRx = [regex]"(?:熱|溫|冷|冰|鹽|藥|無|冇|未|防)水浸|水浸(?:熱|軟|泡|車)|沒有[\u4e00-\u9fff，,、\/]{0,10}水浸"
$WaterValveStripRx = [regex]"關上水掣|上水掣|關上水喉"

function Test-HasHKPlace([string]$t) {
  if (-not $t) { return $false }
  foreach ($k in $Landmarks.Keys) { if ($t.Contains($k)) { return $true } }
  foreach ($k in $DistrictCentroids.Keys) { if ($t.Contains($k)) { return $true } }
  return $false
}

function Test-NoiseOrForeign([string]$title, [string]$desc) {
  $t = "$title $desc"
  if ($NoiseRx.IsMatch($t)) { return $true }
  if ($ForeignRx.IsMatch($t) -and -not (Test-HasHKPlace $t)) { return $true }
  return $false
}

function Get-DefaultPriority([string]$cat) {
  if ($cat -in @("water","flooding","slope","industrial","fire")) { return "P1" }
  if ($cat -in @("power","tree","traffic")) { return "P2" }
  return "P3"
}

function Classify-Text([string]$t) {
  if ($SuicideRx.IsMatch($t) -and -not $WorkerContextRx.IsMatch($t)) { return @("other", "警務處 / 救護") }
  $stripped = $FloodFpStripRx.Replace($FireFpStripRx.Replace($t, ""), "")
  if ($t -match "爆水管|爆喉|食水管|鹹水管|水管爆裂|暫停食水|水務署|爆鹹水|爆食水") { return @("water", "水務署 (WSD)") }
  if ($stripped -match "水浸|嚴重水浸|渠務署|淤塞|雨水渠|排水渠|明渠|排洪") { return @("flooding", "渠務署 (DSD)") }
  if ($t -match "山泥傾瀉|斜坡|塌山泥|擋土牆|土力工程處|落石") { return @("slope", "土木工程拓展署 (CEDD)") }
  if ($t -match "塌樹|大樹倒塌|樹枝塌下|塌棚") { return @("tree", "康文署 / 路政署") }
  if ($t -match "封路|交通意外|全線封閉|行車線封閉|路陷|地陷|相撞|翻側|直撼|撞車|交通受阻") { return @("traffic", "運輸署 (TD)") }
  if ($stripped -match "火警|三級火|二級火|四級火|起火|冒煙|棚架起火|棚架火|棚網|爆炸") { return @("fire", "消防處 (FSD)") }
  if ($t -match "停電|電力故障|電壓驟降|電纜|變電站") { return @("power", "機電工程署 / 中電 / 港燈") }
  if ($t -match "工業意外|工程意外|地盤意外|奪命工傷|致命工傷|工傷|墮棚|塌棚|工人墮|工人被壓|工人觸電|吊臂|吊運意外|天秤倒塌|密閉空間|勞工處") { return @("industrial", "勞工處 / 屋宇署 / 發展局") }
  if ($t -match "地盤|大型工程|基建工程|渠務工程|水務工程|道路工程|隧道工程|工程車|天秤|棚架|基建|挖掘|集體運輸|綠色集運|綠色運輸|智軌|北環綫|東九龍綫|填海|北部都會區|幹線|幹道|新鐵路|路政署") { return @("construction", "發展局 / 路政署 / 運流局") }
  return $null
}

$PlaceRx = [regex]"((?:中西區|中環|金鐘|上環|西營盤|堅尼地城|半山|山頂|灣仔|銅鑼灣|跑馬地|天后|炮台山|北角|鰂魚涌|太古|西灣河|筲箕灣|杏花邨|柴灣|小西灣|香港仔|鴨脷洲|黃竹坑|薄扶林|赤柱|淺水灣|尖沙咀|西九龍|佐敦|油麻地|旺角|太子|大角咀|深水埗|長沙灣|荔枝角|美孚|石硤尾|紅磡|土瓜灣|何文田|九龍塘|九龍城|啟德|黃大仙|鑽石山|慈雲山|新蒲崗|樂富|彩虹|九龍灣|牛頭角|觀塘|秀茂坪|藍田|油塘|將軍澳|坑口|寶琳|調景嶺|日出康城|西貢|清水灣|荃灣|深井|葵涌|青衣|葵芳|荔景|沙田|大圍|火炭|石門|馬鞍山|科學園|大埔|粉嶺|上水|古洞|新田|落馬洲|元朗|天水圍|洪水橋|厦村|屯門|掃管笏|東涌|大嶼山|赤鱲角|機場|愉景灣|長洲|南丫島|大欖隧道|獅子山隧道|紅隧|西隧|東隧|吐露港公路|屯門公路|呈祥道|龍翔道|觀塘繞道|東區走廊)(?:[\u4e00-\u9fff0-9]{0,12}(?:道|街|路|邨|苑|廣場|中心|大廈|站|隧道|大橋|公路|交匯處|天橋|斜坡|公園|工業大廈|商場|海旁|碼頭|工業區|村))?)"
$StandalonePlaceRx = [regex]"([\u4e00-\u9fff]{2,8}(?:道|街|路|邨|苑|廣場|中心|大廈|站|隧道|大橋|公路|交匯處|天橋|工業大廈))"

function Clean-PlaceCandidate([string]$s) {
  if (-not $s) { return "" }
  $c = [regex]::Replace($s.Trim(), "^(?:往|由|至|在|於|經|近|沿|向|指|疑|因|有)", "")
  $c = [regex]::Replace($c, "(?:對開|附近|一帶|交界)$", "")
  return $c.Trim()
}

function Extract-BestHKLocation([string]$title, [string]$desc) {
  foreach ($rawSeg in @($title, $desc)) {
    $seg = if ($rawSeg) { $WaterValveStripRx.Replace($rawSeg, "") } else { "" }
    if (-not $seg) { continue }
    $bestLm = ""
    foreach ($lk in $Landmarks.Keys) {
      if ($seg.Contains($lk) -and $lk.Length -gt $bestLm.Length) { $bestLm = $lk }
    }
    if ($bestLm -ne "") { return $bestLm }

    $bestMatch = ""
    foreach ($m in $PlaceRx.Matches($seg)) {
      $cand = Clean-PlaceCandidate $m.Groups[1].Value
      if ($cand.Length -gt $bestMatch.Length) { $bestMatch = $cand }
    }
    if ($bestMatch -ne "") { return $bestMatch }

    $bestSa = ""
    foreach ($m in $StandalonePlaceRx.Matches($seg)) {
      $cand = Clean-PlaceCandidate $m.Groups[1].Value
      if ($cand -and ($cand -notmatch "^(?:今日|事件|情況|人員|新聞|市民|網上|消防|警察)") -and $cand.Length -gt $bestSa.Length) {
        $bestSa = $cand
      }
    }
    if ($bestSa -ne "") { return $bestSa }
  }
  return ""
}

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

$StopBigrams = New-Object 'System.Collections.Generic.HashSet[string]'
foreach ($sb in @("香港","新聞","今日","表示","政府","發生","懷疑","初步","現場","警方","消防","水務","務署","渠務","路政","處長","當局","市民","附近","對開","一帶","進行","完成","恢復","影響","消息","報導","報道","事件","情況","目前","人員","工程")) { [void]$StopBigrams.Add($sb) }
$GenericTopicTags = @("有片","車cam直擊","突發","快訊","珍惜生命","今日新聞","即時新聞")
$RelatedCats = @("water","flooding","traffic","fire","industrial")
$AreaInfraCats = @("water","flooding","slope","power","tree","industrial","construction")
$PrioRank = @{ "P1" = 1; "P2" = 2; "P3" = 3 }

function Get-CanonicalUrl([string]$u) {
  if (-not $u) { return "" }
  try {
    $uri = [Uri]$u
    $q = ""
    if ($uri.Query -match "newsId=([^&]+)") { $q = "?newsId=" + $Matches[1] }
    return ($uri.Scheme + "://" + $uri.Authority + $uri.AbsolutePath + $q).TrimEnd("/")
  } catch {
    return ($u -split "#")[0].TrimEnd("/")
  }
}

function Get-CoreTitle([string]$t) {
  if (-not $t) { return "" }
  $s = [regex]::Replace($t.Trim(), "\s*[\-｜|︱—]\s*(?:香港01|HK01|on\.cc東網|東網|TVB|無綫新聞|Now\s*新聞|明報|星島頭條|星島|香港電台\S*|RTHK|Yahoo\S*|東周刊|有線新聞|dotdotnews|metrohk\S*|www\.\S+).*$", "")
  $s = [regex]::Replace($s, "^(?:有片|車cam直擊|突發|快訊|珍惜生命)\s*[｜|︱：:]\s*", "")
  return $s.Trim()
}

function Get-TopicTag([string]$t) {
  if (-not $t) { return "" }
  if ($t.Trim() -match "^([\u4e00-\u9fffA-Za-z0-9]{4,12})\s*[｜︱]") {
    $tag = $Matches[1]
    if (($GenericTopicTags -contains $tag) -or ($tag -match "^今日新聞\d+分鐘")) { return "" }
    return $tag
  }
  return ""
}

function Get-MeaningfulBigrams([string]$t) {
  $clean = [regex]::Replace((Get-CoreTitle $t), "[^\u4e00-\u9fffA-Za-z0-9]", "")
  $set = New-Object 'System.Collections.Generic.HashSet[string]'
  for ($i=0; $i -lt ($clean.Length - 1); $i++) {
    $bg = $clean.Substring($i, 2)
    if (-not $StopBigrams.Contains($bg)) { [void]$set.Add($bg) }
  }
  return ,$set
}

function Get-OverlapCoeff($b1, $b2, $exclude) {
  $s1 = New-Object 'System.Collections.Generic.HashSet[string]'
  foreach ($x in $b1) { if (-not $exclude -or -not $exclude.Contains($x)) { [void]$s1.Add($x) } }
  $s2 = New-Object 'System.Collections.Generic.HashSet[string]'
  foreach ($x in $b2) { if (-not $exclude -or -not $exclude.Contains($x)) { [void]$s2.Add($x) } }
  $minSz = [Math]::Min($s1.Count, $s2.Count)
  if ($minSz -lt 2) { return @{ coeff = 0.0; shared = 0 } }
  $inter = 0
  foreach ($k in $s1) { if ($s2.Contains($k)) { $inter++ } }
  return @{ coeff = ([double]$inter / [double]$minSz); shared = $inter }
}

function Get-SubDistrict($ev) {
  $p = $ev.properties
  $hay = "$($p.location_name) $($p.title)"
  $best = ""
  foreach ($dk in $DistrictCentroids.Keys) {
    if ($hay.Contains($dk) -and $dk.Length -gt $best.Length) { $best = $dk }
  }
  if ($best -eq "") {
    foreach ($lk in ($Landmarks.Keys | Sort-Object Length -Descending)) {
      if ($hay.Contains($lk)) { return $Landmarks[$lk][2] }
    }
  }
  return $best
}

function Get-HoursApart([string]$iso1, [string]$iso2) {
  $d1 = [datetimeoffset]::MinValue; $d2 = [datetimeoffset]::MinValue
  if ([datetimeoffset]::TryParse($iso1, [ref]$d1) -and [datetimeoffset]::TryParse($iso2, [ref]$d2)) {
    return [Math]::Abs(($d1 - $d2).TotalHours)
  }
  return 0.0
}

function Test-ShouldMerge($evA, $evB) {
  $ap = $evA.properties; $bp = $evB.properties
  $hrs = Get-HoursApart $ap.published_at $bp.published_at
  if ($hrs -gt 18) { return $false }

  $ua = Get-CanonicalUrl $ap.url; $ub = Get-CanonicalUrl $bp.url
  if ($ua -and $ub -and $ua -eq $ub) { return $true }
  $ca = Get-CoreTitle $ap.title; $cb = Get-CoreTitle $bp.title
  if ($ca -and $cb -and $ca -eq $cb) { return $true }
  $ta = Get-TopicTag $ap.title; $tb = Get-TopicTag $bp.title
  if ($ta -and $tb -and $ta -eq $tb) { return $true }

  $ba = Get-MeaningfulBigrams $ap.title
  $bb = Get-MeaningfulBigrams $bp.title
  $ov = Get-OverlapCoeff $ba $bb $null
  $sameCat = ($ap.category -eq $bp.category)

  if ($sameCat -and $ov.shared -ge 3 -and $ov.coeff -ge 0.36) { return $true }

  $da = Get-SubDistrict $evA; $db = Get-SubDistrict $evB
  if ($sameCat -and $da -and $db -and $da -eq $db) {
    $distBg = Get-MeaningfulBigrams $da
    $ovNd = Get-OverlapCoeff $ba $bb $distBg
    if ($ovNd.shared -ge 2 -and $ovNd.coeff -ge 0.24) { return $true }
  }

  if (($RelatedCats -contains $ap.category) -and ($RelatedCats -contains $bp.category) -and $ov.shared -ge 4 -and $ov.coeff -ge 0.48) {
    return $true
  }

  if ($sameCat -and $evA.geometry -and $evB.geometry -and $hrs -le 8) {
    $d = Haversine-M $evA.geometry.coordinates[1] $evA.geometry.coordinates[0] $evB.geometry.coordinates[1] $evB.geometry.coordinates[0]
    $aExact = ($ap.loc_precision -ne "district")
    $bExact = ($bp.loc_precision -ne "district")
    if ($aExact -and $bExact -and $d -le 380) {
      if (($ap.category -eq "traffic" -or $ap.category -eq "other") -and $ov.coeff -lt 0.22) { return $false }
      return $true
    }
    if (($aExact -ne $bExact) -and $da -and $db -and $da -eq $db -and $d -le 1400 -and ($AreaInfraCats -contains $ap.category)) {
      return $true
    }
  }
  return $false
}

# Pre-filter & prioritize RawItems so urgent P1/P2 incidents get Stage-2 body-intro fetch first
$UrgentCats = @("water","flooding","slope","industrial","fire","power","tree","traffic")
$RankedRaw = New-Object System.Collections.ArrayList
$SeenCanon = @{}
foreach ($it in $RawItems) {
  $cu = Get-CanonicalUrl $it.url
  if (-not $it.url -or $SeenCanon.ContainsKey($cu)) { continue }
  if (Test-NoiseOrForeign $it.title $it.desc) { continue }
  $clsTest = Classify-Text "$($it.title) $($it.desc)"
  if (-not $clsTest) { continue }
  $SeenCanon[$cu] = $true
  $rank = if ($UrgentCats -contains $clsTest[0]) { 0 } else { 1 }
  [void]$RankedRaw.Add(@{ item = $it; cls = $clsTest; rank = $rank })
}
$OrderedRaw = $RankedRaw | Sort-Object -Property @{Expression={$_.rank}; Ascending=$true}, @{Expression={$_.item.published_at}; Descending=$true}

# Filter relevant articles & run Stage-2 intro fetch
$Events = New-Object System.Collections.ArrayList
$MergedCount = 0
$IntroFetches = 0

foreach ($entry in $OrderedRaw) {
  $it = $entry.item
  $cls = $entry.cls

  # Stage-2: Fetch article intro for top 45 prioritized incidents!
  $intro = if ($IntroFetches -lt 45) { $IntroFetches++; Fetch-ArticleIntro $it.url } else { "" }
  if (Test-NoiseOrForeign $it.title "$($it.desc) $intro") { continue }
  $clsFull = Classify-Text "$($it.title) $($it.desc) $intro"
  if ($clsFull) { $cls = $clsFull }

  $fullText = "$($it.title) $($it.desc) $intro"
  $loc = Extract-BestHKLocation $it.title "$($it.desc) $intro"
  if ($loc -eq "") {
    foreach ($dk in ($DistrictCentroids.Keys | Sort-Object Length -Descending)) {
      if ($fullText.Contains($dk)) { $loc = $dk; break }
    }
  }

  $geom = $null; $hkN = $null; $hkE = $null; $hasLoc = $false; $locPrecision = "district"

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
    $hkN = $cp.hk80_northing; $hkE = $cp.hk80_easting; $hasLoc = $true; $locPrecision = "exact"
    if ($loc -eq "") { $loc = $bestCorrKey }
  }
  elseif ($loc -ne "") {
    # Layer 2: Detect expected district centroid (check $loc FIRST, then $fullText!)
    $expCenter = $null
    foreach ($dk in ($DistrictCentroids.Keys | Sort-Object Length -Descending)) {
      if ($loc.Contains($dk)) { $expCenter = $DistrictCentroids[$dk]; break }
    }
    if (-not $expCenter) {
      foreach ($lk in ($Landmarks.Keys | Sort-Object Length -Descending)) {
        if ($loc.Contains($lk)) { $expCenter = @($Landmarks[$lk][0], $Landmarks[$lk][1]); break }
      }
    }
    if (-not $expCenter) {
      foreach ($dk in ($DistrictCentroids.Keys | Sort-Object Length -Descending)) {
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

    # Set exact vs district precision from ALS result
    if ($hasLoc) {
      $locPrecision = if ($DistrictCentroids.ContainsKey($loc)) { "district" } else { "exact" }
    }

    # Landmark dictionary fallback before coarse district centroid
    if (-not $hasLoc) {
      foreach ($lk in ($Landmarks.Keys | Sort-Object Length -Descending)) {
        if ($loc.Contains($lk) -or $fullText.Contains($lk)) {
          $lm = $Landmarks[$lk]
          $geom = @{ type = "Point"; coordinates = @([double]$lm[1], [double]$lm[0]) }
          $hasLoc = $true
          $locPrecision = "exact"
          break
        }
      }
    }

    # Fallback to verified district centroid if all ALS results failed District Fence
    if (-not $hasLoc -and $expCenter) {
      $geom = @{ type = "Point"; coordinates = @([double]$expCenter[1], [double]$expCenter[0]) }
      $hasLoc = $true
      $locPrecision = "district"
    }
  }

  $prioVal = Get-DefaultPriority $cls[0]
  $summary = if ($intro.Length -gt 20) { if ($intro.Length -gt 110) { $intro.Substring(0,110) + "..." } else { $intro } }
             elseif ($it.desc.Length -gt 10) { if ($it.desc.Length -gt 110) { $it.desc.Substring(0,110) + "..." } else { $it.desc } }
             else { $it.title }

  $tier = Get-SourceTier $it.source
  $repObj = @{ source = $it.source; title = $it.title; url = $it.url; published_at = $it.published_at; tier = $tier }

  $feat = @{
    type = "Feature"
    geometry = $geom
    properties = @{
      id = Make-Id "$($it.source)|$($it.title)"
      title = $it.title
      summary = $summary
      category = $cls[0]
      priority = $prioVal
      department = $cls[1]
      location_name = if ($hasLoc) { $loc } else { "" }
      has_location = $hasLoc
      loc_precision = $locPrecision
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

  # Multi-Signal Cross-Media Event Merging
  $mergedInto = $null
  foreach ($ev in $Events) {
    if (Test-ShouldMerge $ev $feat) { $mergedInto = $ev; break }
  }

  if ($mergedInto) {
    $rUrl = Get-CanonicalUrl $it.url
    $rCore = Get-CoreTitle $it.title
    $hasSrc = $false
    foreach ($r in $mergedInto.properties.reports) {
      if (($rUrl -and (Get-CanonicalUrl $r.url) -eq $rUrl) -or ($r.source -eq $it.source -and (Get-CoreTitle $r.title) -eq $rCore)) {
        $hasSrc = $true; break
      }
    }
    if (-not $hasSrc) {
      $mergedInto.properties.reports += $repObj
      $mergedInto.properties.report_count = $mergedInto.properties.reports.Count
      if ($tier -eq "media") { $mergedInto.properties.source_tier = "media" }
      if ($tier -eq "social") { $mergedInto.properties.has_social = $true }
      $MergedCount++
    }
    $tExact = ($mergedInto.properties.loc_precision -ne "district")
    $iExact = ($locPrecision -ne "district")
    $betterGeom = ((-not $mergedInto.geometry -and $geom) -or ($geom -and (-not $tExact) -and $iExact) -or ($geom -and ($tExact -eq $iExact) -and ($loc.Length -gt ([string]$mergedInto.properties.location_name).Length)))
    if ($betterGeom) {
      $mergedInto.geometry = $geom
      if ($loc) { $mergedInto.properties.location_name = $loc }
      $mergedInto.properties.has_location = $true
      $mergedInto.properties.loc_precision = $locPrecision
      if ($hkN) { $mergedInto.properties.hk80_northing = $hkN }
      if ($hkE) { $mergedInto.properties.hk80_easting = $hkE }
    }
    if ($mergedInto.properties.category -ne "other" -and $cls[0] -ne "other") {
      $curR = if ($mergedInto.properties.priority -and $PrioRank.ContainsKey($mergedInto.properties.priority)) { $PrioRank[$mergedInto.properties.priority] } else { 3 }
      $newR = $PrioRank[$prioVal]
      if ($newR -lt $curR) { $mergedInto.properties.priority = $prioVal }
    }
    if ($it.published_at -gt $mergedInto.properties.published_at) {
      $mergedInto.properties.published_at = $it.published_at
    }
  } else {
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
