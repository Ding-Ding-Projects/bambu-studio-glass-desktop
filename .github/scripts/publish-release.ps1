# Publishes one normal GitHub release for this run, bound to the exact commit,
# then reads it back. Called by .github/workflows/release.yml.
$ErrorActionPreference = 'Stop'
$repo = $env:GITHUB_REPOSITORY
$sha = $env:GITHUB_SHA
$version = (Get-Content -Raw app/package.json | ConvertFrom-Json).version
# The packaged app is numbered <major>.<minor>.<run> by scripts/package-app.cjs; the release matches it.
if ($env:BSG_BUILD_RUN) { $parts = $version.Split('.'); $version = "$($parts[0]).$($parts[1]).$env:BSG_BUILD_RUN" }
$tag = "v$version-ci.$env:GITHUB_RUN_NUMBER"

# 1. Require every desktop and companion asset from the root build.
$files = @()
$files += Get-ChildItem app/dist/squirrel-windows -File | Where-Object { $_.Name -match 'Setup.*\.exe$|^RELEASES$|\.nupkg$' }
$files += Get-ChildItem app/dist -Filter '*.exe' -File
$files += Get-ChildItem tools/build-assistant/dist -Filter '*.exe' -File
$files += Get-Item -LiteralPath "tools/deploy/dist/BambuStudio-Glass-Deploy-$version.exe"
$files += Get-Item -LiteralPath 'site/dist/bambu-studio-glass-docs-mobile.pdf'
foreach ($want in @('Setup.*\.exe$', '^RELEASES$', '-full\.nupkg$', 'Build-Assistant', 'Glass-Deploy-', 'docs-mobile\.pdf$', '-x64\.exe$')) {
  if (-not ($files | Where-Object { $_.Name -match $want })) { throw "Missing release asset matching $want" }
}
$lines = $files | ForEach-Object { "$((Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLower())  $($_.Name)" }
$lines | Set-Content -Encoding ascii SHA256SUMS.txt

# 2. Code name: the next unused dish from the public catalogue whose photo is
#    published in a catalog-v1 release. Any failure ships the version alone.
$codeName = $null; $photo = $null
try {
  $catalog = Invoke-RestMethod -TimeoutSec 30 'https://raw.githubusercontent.com/Ding-Ding-Projects/dim-sum-photos/main/catalog/index.json'
  $assets = @{}
  $rels = gh api 'repos/Ding-Ding-Projects/dim-sum-photos/releases?per_page=100' | ConvertFrom-Json
  foreach ($r in $rels | Where-Object { $_.tag_name -like 'catalog-v1*' -and -not $_.draft }) {
    foreach ($a in $r.assets) { if (-not $assets.ContainsKey($a.name)) { $assets[$a.name] = $a.browser_download_url } }
  }
  $used = (gh release list -R $repo --limit 1000 --json name | ConvertFrom-Json).name -join "`n"
  foreach ($d in $catalog.dishes) {
    if (-not $d.name.en -or -not $d.name.zhHant -or -not $d.image.path) { continue }
    $label = "$($d.name.en) · $($d.name.zhHant)"
    $file = Split-Path -Leaf $d.image.path
    if ($used.Contains($label) -or -not $assets.ContainsKey($file)) { continue }
    $codeName = $label; $photo = $assets[$file]; break
  }
} catch { Write-Host "Code name unavailable: $($_.Exception.Message)" }

# 3. Timing starts at the first job's start time.
$jobs = gh api "repos/$repo/actions/runs/$env:GITHUB_RUN_ID/jobs?per_page=100" | ConvertFrom-Json
$started = ($jobs.jobs | ForEach-Object { [datetime]::Parse($_.started_at).ToUniversalTime() } | Sort-Object | Select-Object -First 1)
function Get-TorontoStamp([datetime]$Utc) {
  $tz = [TimeZoneInfo]::FindSystemTimeZoneById('Eastern Standard Time')
  $local = [TimeZoneInfo]::ConvertTimeFromUtc($Utc, $tz)
  $zone = if ($tz.IsDaylightSavingTime($Utc)) { 'EDT' } else { 'EST' }
  return "$($local.ToString('yyyy-MM-dd HH:mm:ss')) $zone"
}

# 4. Lines of code and the estimate of a person's time (scripts/release-lines.mjs). Any failure
#    leaves them out of the notes; it never stops the release.
$linesText = @()
try {
  $prevTag = (gh release list -R $repo --limit 20 --exclude-drafts --json tagName | ConvertFrom-Json | Where-Object { $_.tagName -ne $tag } | Select-Object -First 1).tagName
  $prevCommit = $null
  if ($prevTag) { $prevCommit = (git rev-parse --verify --quiet "$prevTag^{commit}" 2>$null); if ($LASTEXITCODE -ne 0) { $prevCommit = $null } }
  if ($prevTag -and $prevCommit) { $linesText = @(node scripts/release-lines.mjs $sha $prevTag $prevCommit) }
  else { $linesText = @(node scripts/release-lines.mjs $sha) }
  if ($LASTEXITCODE -ne 0) { $linesText = @() }
} catch { Write-Host "Line counts unavailable: $($_.Exception.Message)"; $linesText = @() }

function Write-Notes([string]$CompletedText, [string]$DurationText) {
  $n = @("Bambu Studio Glass $version, built from $sha.", '')
  if ($codeName) { $n += @("Code name: $codeName ([photo]($photo), from the [public catalogue](https://github.com/Ding-Ding-Projects/dim-sum-photos)).", '') }
  else { $n += @('No code name: no unused dish with a published photo could be resolved.', '') }
  $n += @(
    'Signing: unsigned. Windows SmartScreen may show an unknown publisher warning.',
    '',
    'This release contains the desktop installer, portable app, build and deployment assistants, and phone documentation. Container publication and appliance boot checks have independent results.',
    ''
  )
  if ($linesText.Count) { $n += $linesText + @('') }
  $n += @(
    "Workflow started: $(Get-TorontoStamp $started)",
    "Workflow completed: $CompletedText",
    "Workflow duration: $DurationText",
    '', 'SHA-256:', '```') + $lines + @('```')
  $n | Set-Content -Encoding utf8 notes.md
}
Write-Notes 'pending' 'pending'

$title = "Bambu Studio Glass $version (build $env:GITHUB_RUN_NUMBER)"
if ($codeName) { $title += " · $codeName" }
$paths = @($files | ForEach-Object { $_.FullName }) + @((Resolve-Path SHA256SUMS.txt).Path)
# Recovery branches are never offered by the desktop updater.
gh release create $tag @paths -R $repo --target $sha --title $title --notes-file notes.md --latest=false
if ($LASTEXITCODE -ne 0) { throw 'gh release create failed' }

# 5. The tag must point at exactly this commit.
$obj = (gh api "repos/$repo/git/ref/tags/$tag" | ConvertFrom-Json).object
for ($i = 0; $obj.type -eq 'tag' -and $i -lt 5; $i++) { $obj = (gh api "repos/$repo/git/tags/$($obj.sha)" | ConvertFrom-Json).object }
if ($obj.type -ne 'commit' -or $obj.sha -ne $sha) { throw "Tag $tag points at $($obj.type) $($obj.sha), expected commit $sha" }

# 6. Timing through publication, then read the release back.
$completed = (Get-Date).ToUniversalTime()
$span = $completed - $started
Write-Notes (Get-TorontoStamp $completed) ('{0:00}:{1:00}:{2:00}' -f [int][math]::Floor($span.TotalHours), $span.Minutes, $span.Seconds)
gh release edit $tag -R $repo --notes-file notes.md
if ($LASTEXITCODE -ne 0) { throw 'Could not write the timing into the release notes' }
$view = gh release view $tag -R $repo --json isDraft,isPrerelease,assets,url,tagName | ConvertFrom-Json
if ($view.isDraft -or $view.isPrerelease) { throw 'Release is not a normal release' }
if ($view.assets.Count -ne $paths.Count) { throw "Release has $($view.assets.Count) assets, expected $($paths.Count)" }
foreach ($path in $paths) {
  $file = Get-Item -LiteralPath $path
  $asset = @($view.assets | Where-Object { $_.name -eq $file.Name })
  if ($asset.Count -ne 1 -or $asset[0].size -ne $file.Length -or $asset[0].digest -ne "sha256:$((Get-FileHash -LiteralPath $path).Hash)") {
    throw "Release asset verification failed for $($file.Name)"
  }
}
# Promote it to the update channel when main contains this commit and no newer build is
# already latest. Requiring main to be unchanged meant that while pushes kept arriving, no
# build ever became latest and installed apps saw no update at all.
if ($env:GITHUB_REF -eq 'refs/heads/main') {
  $status = gh api "repos/$repo/compare/$sha...main" --jq .status
  if ($LASTEXITCODE) { throw 'Could not verify the update channel' }
  if ($status -in @('ahead', 'identical')) {
    $latestTag = gh api "repos/$repo/releases/latest" --jq .tag_name 2>$null
    $latestRun = if ($latestTag -match '-ci\.(\d+)$') { [int]$Matches[1] } else { 0 }
    if ([int]$env:GITHUB_RUN_NUMBER -gt $latestRun) {
      gh release edit $tag -R $repo --latest
      if ($LASTEXITCODE) { throw 'Could not promote the verified main release' }
    }
  }
}
"Published $($view.url)"
