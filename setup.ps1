# Installs the usage-band mod for Claude Code on Windows.
#   powershell -ExecutionPolicy Bypass -File setup.ps1              install or update
#   powershell -ExecutionPolicy Bypass -File setup.ps1 -Uninstall   remove it
# The work is done by install.py; this only finds a Python 3.8+ to run it.
param([switch]$Uninstall)

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$rest = @(Join-Path $here 'install.py')
if ($Uninstall) { $rest += '--uninstall' }

$candidates = @(
  @{ exe = 'py'; pre = @('-3') },
  @{ exe = 'python'; pre = @() },
  @{ exe = 'python3'; pre = @() }
)
foreach ($c in $candidates) {
  if (-not (Get-Command $c.exe -ErrorAction SilentlyContinue)) { continue }
  # The Microsoft Store's python stub exists on PATH but exits non-zero.
  $probe = $c.pre + @('-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)')
  & $c.exe @probe 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { continue }
  & $c.exe @($c.pre + $rest)
  exit $LASTEXITCODE
}

Write-Host 'Python 3.8 or newer was not found. Install it from https://www.python.org/downloads/'
Write-Host '(tick "Add python.exe to PATH"), or follow the manual steps in README.md.'
exit 1
