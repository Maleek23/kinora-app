# End-to-end check of the paid surface, signed in as an ADMIN_EMAILS account.
#
#   $env:CHROMA_EMAIL="you@studio.test"
#   $env:CHROMA_PASSWORD="..."
#   $env:CHROMA_FREE_EMAIL="free@studio.test"
#   $env:CHROMA_FREE_PASSWORD="..."
#   powershell -ExecutionPolicy Bypass -File scripts\e2e-smoke.ps1
#
# Requires the production server on http://127.0.0.1:5000 and a seeded Pro
# account (ideally listed in ADMIN_EMAILS) plus a seeded Free account.

param(
  [string]$BaseUrl = "http://127.0.0.1:5000",
  [string]$Email = $env:CHROMA_EMAIL,
  [string]$Password = $env:CHROMA_PASSWORD,
  [string]$FreeEmail = $env:CHROMA_FREE_EMAIL,
  [string]$FreePassword = $env:CHROMA_FREE_PASSWORD
)

if (-not $Email -or -not $Password -or -not $FreeEmail -or -not $FreePassword) {
  throw "Set CHROMA_EMAIL, CHROMA_PASSWORD, CHROMA_FREE_EMAIL and CHROMA_FREE_PASSWORD."
}

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$tmp = Join-Path $env:TEMP "chroma-e2e"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding($false)
$results = New-Object System.Collections.Generic.List[object]

function Add-Result {
  param([string]$Name, [bool]$Ok, [string]$Detail)
  $script:results.Add([pscustomobject]@{
    Check  = $Name
    Result = $(if ($Ok) { "PASS" } else { "FAIL" })
    Detail = $Detail
  })
  $colour = if ($Ok) { "DarkGreen" } else { "DarkRed" }
  Write-Host ("{0,-28} {1}  {2}" -f $Name, $(if ($Ok) { "PASS" } else { "FAIL" }), $Detail) -ForegroundColor $colour
}

function Call-Api {
  param([string[]]$CurlArgs)
  $out = Join-Path $tmp ("body-" + [guid]::NewGuid().ToString("N") + ".json")
  $code = & curl.exe -s --max-time 420 -o $out -w "%{http_code}" @CurlArgs
  $body = if (Test-Path $out) { [IO.File]::ReadAllText($out) } else { "" }
  Remove-Item $out -ErrorAction SilentlyContinue
  [pscustomobject]@{ Code = [int]$code; Body = $body }
}

function Get-JsonField {
  param([string]$Body, [string]$Field)
  try { ($Body | ConvertFrom-Json).$Field } catch { $null }
}

function Login {
  param([string]$Who, [string]$Secret, [string]$Jar)
  $file = Join-Path $tmp ("login-" + [guid]::NewGuid().ToString("N") + ".json")
  [IO.File]::WriteAllText($file, (@{ email = $Who; password = $Secret } | ConvertTo-Json -Compress), $utf8)
  $r = Call-Api @("-c", $Jar, "-H", "Content-Type: application/json", "--data-binary", "@$file", "$BaseUrl/api/login")
  Remove-Item $file -ErrorAction SilentlyContinue
  $r
}

$adminJar = Join-Path $tmp "admin-cookies.txt"
$freeJar = Join-Path $tmp "free-cookies.txt"
Remove-Item $adminJar, $freeJar -ErrorAction SilentlyContinue

Write-Host "`n== A. Account ==" -ForegroundColor Cyan
$login = Login -Who $Email -Secret $Password -Jar $adminJar
Add-Result "login admin" ($login.Code -eq 200) "HTTP $($login.Code) tier=$(Get-JsonField $login.Body 'tier')"
Add-Result "tier is pro" ((Get-JsonField $login.Body 'tier') -eq 'pro') "tier=$(Get-JsonField $login.Body 'tier')"

$user = Call-Api @("-b", $adminJar, "$BaseUrl/api/user")
Add-Result "GET /api/user" ($user.Code -eq 200) "HTTP $($user.Code) tier=$(Get-JsonField $user.Body 'tier')"
$isAdminPro = (Get-JsonField $user.Body 'tier') -eq 'pro'
Add-Result "admin runs as pro" $isAdminPro "tier=$(Get-JsonField $user.Body 'tier')"

$usage = Call-Api @("-b", $adminJar, "$BaseUrl/api/usage")
$unlimited = Get-JsonField $usage.Body 'unlimited'
Add-Result "usage unlimited" ($usage.Code -eq 200 -and "$unlimited" -eq "True") "HTTP $($usage.Code) unlimited=$unlimited"

$stats = Call-Api @("-b", $adminJar, "$BaseUrl/api/dashboard/stats")
Add-Result "dashboard stats" ($stats.Code -eq 200) "HTTP $($stats.Code)"

$presets = Call-Api @("-b", $adminJar, "$BaseUrl/api/presets")
Add-Result "list presets" ($presets.Code -eq 200) "HTTP $($presets.Code)"

Write-Host "`n== B. Analyse a still ==" -ForegroundColor Cyan
$imagePath = Join-Path $root "attached_assets\reference_grades\00_before.png"
$imageB64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($imagePath))
$dataUrl = "data:image/png;base64,$imageB64"

$analyseFile = Join-Path $tmp "analyse.json"
[IO.File]::WriteAllText($analyseFile, (@{ imageData = $dataUrl } | ConvertTo-Json -Compress), $utf8)
$analyse = Call-Api @("-b", $adminJar, "-H", "Content-Type: application/json", "--data-binary", "@$analyseFile", "$BaseUrl/api/analyze")
Remove-Item $analyseFile -ErrorAction SilentlyContinue
Add-Result "POST /api/analyze" ($analyse.Code -eq 200) "HTTP $($analyse.Code)"

Write-Host "`n== C. Generate a 65^3 LUT in every format ==" -ForegroundColor Cyan
$formats = @(".cube", ".3dl", ".lut", ".look", ".xmp", ".dctl")
$files = @{}
foreach ($format in $formats) {
  $payloadFile = Join-Path $tmp ("payload" + ($format -replace '\.', '') + ".json")
  $payload = @{
    imageData    = $dataUrl
    gridSize     = "65"
    intensity    = 100
    format       = $format
    precision    = "12"
    exportPreview = $false
  } | ConvertTo-Json -Compress
  [IO.File]::WriteAllText($payloadFile, $payload, $utf8)
  $started = Get-Date
  $r = Call-Api @("-b", $adminJar, "-H", "Content-Type: application/json", "--data-binary", "@$payloadFile", "$BaseUrl/api/generate-lut")
  Remove-Item $payloadFile -ErrorAction SilentlyContinue
  $secs = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
  if ($format -eq ".dctl") {
    # A baked DCTL is capped at 33^3 by design; 65 must be a clear 400, not a 500.
    $refused = $r.Code -eq 400 -and $r.Body -match 'capped'
    Add-Result "generate 65^3 .dctl refused" $refused "HTTP $($r.Code) $(Get-JsonField $r.Body 'error')"

    $payload33 = Join-Path $tmp "payloadDctl33.json"
    [IO.File]::WriteAllText($payload33, (@{
      imageData = $dataUrl; gridSize = "33"; intensity = 100; format = ".dctl"; precision = "12"
    } | ConvertTo-Json -Compress), $utf8)
    $d33 = Call-Api @("-b", $adminJar, "-H", "Content-Type: application/json", "--data-binary", "@$payload33", "$BaseUrl/api/generate-lut")
    Remove-Item $payload33 -ErrorAction SilentlyContinue
    $d33lut = Get-JsonField $d33.Body 'lutData'
    if ($d33lut) { [IO.File]::WriteAllText((Join-Path $tmp "generated-33.dctl"), $d33lut, $utf8) }
    Add-Result "generate 33^3 .dctl" ($d33.Code -eq 200 -and $d33lut) "HTTP $($d33.Code) $(if ($d33lut) { "$([math]::Round($d33lut.Length / 1KB, 1)) KB" } else { Get-JsonField $d33.Body 'error' })"
    continue
  }

  $lut = Get-JsonField $r.Body 'lutData'
  $ok = $r.Code -eq 200 -and $lut -and $lut.Length -gt 1000
  if ($ok) {
    $ext = $format -replace '^\.', ''
    $path = Join-Path $tmp ("generated-65.$ext")
    [IO.File]::WriteAllText($path, $lut, $utf8)
    $files[$format] = $path
  }
  Add-Result "generate 65³ $format" $ok "HTTP $($r.Code) $(if ($lut) { "$([math]::Round($lut.Length / 1MB, 2)) MB" } else { Get-JsonField $r.Body 'error' }) ${secs}s"
}

$cube = $files[".cube"]
if ($cube) {
  $sizeLine = (Select-String -Path $cube -Pattern '^LUT_3D_SIZE' | Select-Object -First 1).Line
  $entries = (Get-Content $cube | Measure-Object -Line).Lines
  Add-Result "cube header" ($sizeLine -eq "LUT_3D_SIZE 65") "$sizeLine, $entries lines"
}

Write-Host "`n== D. Inspect, convert, optimise ==" -ForegroundColor Cyan
if ($cube) {
  $inspect = Call-Api @("-b", $adminJar, "-F", "file=@$cube;type=text/plain", "$BaseUrl/api/lut/analyze")
  Add-Result "POST /api/lut/analyze" ($inspect.Code -eq 200) "HTTP $($inspect.Code)"

  foreach ($target in @("3dl", "lut")) {
    $conv = Call-Api @("-b", $adminJar, "-F", "file=@$cube;type=text/plain", "-F", "targetFormat=$target", "$BaseUrl/api/lut/convert")
    # /api/lut/convert streams the converted LUT as text, not JSON.
    $converted = if ($conv.Code -eq 200) { $conv.Body } else { $null }
    $ok = $conv.Code -eq 200 -and $converted -and $converted.Length -gt 1000
    if ($ok) {
      [IO.File]::WriteAllText((Join-Path $tmp "converted-65.$target"), $converted, $utf8)
    }
    $detail = if ($ok) { "$([math]::Round($converted.Length / 1MB, 2)) MB" } else { $conv.Body.Substring(0, [Math]::Min(120, $conv.Body.Length)) }
    Add-Result "convert cube -> $target" $ok "HTTP $($conv.Code) $detail"
  }

  $opt = Call-Api @("-b", $adminJar, "-F", "file=@$cube;type=text/plain", "-F", "outputFormat=cube", "$BaseUrl/api/lut/optimize")
  Add-Result "POST /api/lut/optimize" ($opt.Code -eq 200) "HTTP $($opt.Code) $(Get-JsonField $opt.Body 'error')"
} else {
  Add-Result "convert + optimise" $false "no .cube to work from"
}

Write-Host "`n== E. Reference-frame pair, 65^3 ==" -ForegroundColor Cyan
$before = Join-Path $root "attached_assets\reference_grades\00_before.png"
$after = Join-Path $root "attached_assets\reference_grades\02_arrakis.png"
$pair = Call-Api @(
  "-b", $adminJar,
  "-F", "before=@$before;type=image/png",
  "-F", "after=@$after;type=image/png",
  "-F", "gridSize=65",
  "-F", "intensity=100",
  "-F", "format=.cube",
  "-F", "precision=12",
  "$BaseUrl/api/generate-paired-lut"
)
$pairLut = Get-JsonField $pair.Body 'lutData'
$fidelity = $null
try { $fidelity = ($pair.Body | ConvertFrom-Json).fidelity } catch { }
Add-Result "paired solve 65^3" ($pair.Code -eq 200 -and $pairLut) "HTTP $($pair.Code) mean dE00=$($fidelity.meanDeltaE) max=$($fidelity.maxDeltaE) coverage=$($fidelity.coverage)"

Write-Host "`n== F. Video → LUT, 33^3 ==" -ForegroundColor Cyan
$video = Join-Path $root "attached_assets\video_test\reference.mp4"
$videoLut = Call-Api @(
  "-b", $adminJar,
  "-F", "video=@$video;type=video/mp4",
  "-F", "gridSize=33",
  "-F", "intensity=100",
  "-F", "format=.cube",
  "-F", "frameCount=6",
  "$BaseUrl/api/generate-video-lut"
)
Add-Result "video → LUT" ($videoLut.Code -eq 200 -and (Get-JsonField $videoLut.Body 'lutData')) "HTTP $($videoLut.Code) frames=$(Get-JsonField $videoLut.Body 'frameCount') duration=$(Get-JsonField $videoLut.Body 'durationSec')s $(Get-JsonField $videoLut.Body 'error')"

Write-Host "`n== G. Free account is still fenced ==" -ForegroundColor Cyan
$freeLogin = Login -Who $FreeEmail -Secret $FreePassword -Jar $freeJar
$freeCreated = $false
if ($freeLogin.Code -ne 200) {
  # First run: create the fence-test account. Deliberately no tier field, and
  # the server must land it on Free even if one were supplied.
  $regFile = Join-Path $tmp "register-free.json"
  [IO.File]::WriteAllText($regFile, (@{
    email = $FreeEmail; password = $FreePassword; username = "free-smoke"; tier = "pro"
  } | ConvertTo-Json -Compress), $utf8)
  $reg = Call-Api @("-H", "Content-Type: application/json", "--data-binary", "@$regFile", "$BaseUrl/api/register")
  Remove-Item $regFile -ErrorAction SilentlyContinue
  $freeCreated = $reg.Code -eq 201
  $freeLogin = Login -Who $FreeEmail -Secret $FreePassword -Jar $freeJar
}
Add-Result "login free" ($freeLogin.Code -eq 200) "HTTP $($freeLogin.Code) tier=$(Get-JsonField $freeLogin.Body 'tier')"
if ($freeCreated) {
  Add-Result "signup tier forced free" ((Get-JsonField $freeLogin.Body 'tier') -eq 'free') "asked for pro, got $(Get-JsonField $freeLogin.Body 'tier')"
} else {
  Add-Result "signup tier forced free" ((Get-JsonField $freeLogin.Body 'tier') -eq 'free') "existing free account, tier=$(Get-JsonField $freeLogin.Body 'tier')"
}

$blockPayload = Join-Path $tmp "block.json"
$blockImage = Join-Path $root "attached_assets\test-reference-image.jpg"
$blockB64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($blockImage))
$blockBody = @{
  imageData = "data:image/jpeg;base64,$blockB64"
  gridSize  = "65"
  intensity = 100
  format    = ".cube"
} | ConvertTo-Json -Compress
[IO.File]::WriteAllText($blockPayload, $blockBody, $utf8)
$blocked = Call-Api @("-b", $freeJar, "-H", "Content-Type: application/json", "--data-binary", "@$blockPayload", "$BaseUrl/api/generate-lut")
Remove-Item $blockPayload -ErrorAction SilentlyContinue
Add-Result "free blocked at 65³" ($blocked.Code -eq 403) "HTTP $($blocked.Code) $(Get-JsonField $blocked.Body 'requiredTier')"

if ($cube) {
  $freeConvert = Call-Api @("-b", $freeJar, "-F", "file=@$cube;type=text/plain", "-F", "targetFormat=lut", "$BaseUrl/api/lut/convert")
  Add-Result "free blocked on .lut" ($freeConvert.Code -eq 403) "HTTP $($freeConvert.Code)"
  $freeOpt = Call-Api @("-b", $freeJar, "-F", "file=@$cube;type=text/plain", "$BaseUrl/api/lut/optimize")
  Add-Result "free blocked on optimise" ($freeOpt.Code -eq 403) "HTTP $($freeOpt.Code)"
}

Write-Host "`n== Summary ==" -ForegroundColor Cyan
$failed = @($results | Where-Object { $_.Result -eq "FAIL" })
$results | Format-Table -AutoSize | Out-String | Write-Host
$report = Join-Path $tmp "report.txt"
($results | Format-Table -AutoSize | Out-String) | Set-Content $report -Encoding UTF8
Write-Host "$($results.Count - $failed.Count)/$($results.Count) passed. Artefacts in $tmp" -ForegroundColor $(if ($failed.Count) { "DarkRed" } else { "DarkGreen" })
if ($failed.Count) { exit 1 }
