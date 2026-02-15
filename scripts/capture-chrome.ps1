param(
  [Parameter(Mandatory = $true)]
  [string]$BaseUrl,

  [Parameter(Mandatory = $true)]
  [string]$Prefix,

  [string]$OutputDir = "comparison",
  [int]$Width = 1440,
  [int]$Height = 2200
)

$ErrorActionPreference = "Stop"

$chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
if (!(Test-Path $chromePath)) {
  throw "Chrome not found at $chromePath"
}

$routes = Get-Content "scripts/routes.json" -Raw | ConvertFrom-Json
$absOutputDir = if ([System.IO.Path]::IsPathRooted($OutputDir)) {
  $OutputDir
} else {
  Join-Path (Get-Location).Path $OutputDir
}

New-Item -ItemType Directory -Path $absOutputDir -Force | Out-Null

foreach ($route in $routes) {
  $routeName = if ($route -eq "/") { "home" } else { ($route.Trim("/") -replace "/", "__") }
  $url = "$BaseUrl$route"
  $outPath = Join-Path $absOutputDir "$Prefix-$routeName.png"

  $args = @(
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--window-size=$Width,$Height",
    "--virtual-time-budget=12000",
    "--screenshot=$outPath",
    "$url"
  )

  & $chromePath @args | Out-Null
  Write-Output "$Prefix $route $outPath"
}
