$ErrorActionPreference = "Stop"

$workspace = "c:\Users\lilia\Documents\Portfolio Website"
$previewPort = 4173
$baseLocal = "http://127.0.0.1:$previewPort"
$baseRemote = "https://sarahingeklug.myportfolio.com"

$routes = @(
  "/",
  "/work/",
  "/contact/",
  "/stella-water-cooker/",
  "/velma-milk-frother/",
  "/woodwave-shelf/",
  "/additive-manufacturing/",
  "/drop-tray/"
)

$previewProc = Start-Process -FilePath "cmd.exe" `
  -ArgumentList "/c", "npm run preview -- --host 127.0.0.1 --port $previewPort" `
  -WorkingDirectory $workspace `
  -WindowStyle Hidden `
  -PassThru

Start-Sleep -Seconds 8

Write-Output "Route checks:"
foreach ($route in $routes) {
  $localCode = curl.exe -s -o NUL -w "%{http_code}" "$baseLocal$route"
  $remoteCode = curl.exe -s -o NUL -w "%{http_code}" "$baseRemote$route"
  Write-Output "$route local=$localCode remote=$remoteCode"
}

$assetMatches = (Get-Content "src/pages/index.html" -Raw | Select-String -Pattern '/_mirror/[^"'' ]+' -AllMatches).Matches.Value
$assetPaths = $assetMatches | Select-Object -Unique | Select-Object -First 15

Write-Output "Asset checks:"
foreach ($assetPath in $assetPaths) {
  $code = curl.exe -s -o NUL -w "%{http_code}" "$baseLocal$assetPath"
  Write-Output "$assetPath $code"
}

Stop-Process -Id $previewProc.Id -Force
