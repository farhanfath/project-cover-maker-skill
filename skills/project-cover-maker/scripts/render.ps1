param([string]$CoverJson = 'cover.json')
$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'render.mjs') $CoverJson
exit $LASTEXITCODE
