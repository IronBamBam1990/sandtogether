# ============================================================
# SandTogether - co-op multiplayer mod for Sandustry
# Author / Autor: KAMIL PADULA
# Self-contained installer: no Node.js, no internet required (uses the game's own
# runtime for the shared patcher, else its built-in PowerShell patcher).
# Run install.bat (recommended) or right-click -> Run with PowerShell
# ============================================================

$ErrorActionPreference = "Stop"

# Windows PowerShell 5.1 needs this script's UTF-8 BOM to read the Chinese text.
$installerLang = if ($env:ST_LANG) { $env:ST_LANG } else { $PSUICulture }
$useChinese = $installerLang -like 'zh*'
function Get-InstallerText($en, $zh) {
    if ($useChinese) { return $zh }
    return $en
}

$installerTitle = Get-InstallerText "SandTogether installer (by Kamil Padula)" "SandTogether 安装程序（作者 Kamil Padula）"
if ($useChinese -and $Host.Name -eq "ConsoleHost") {
    try { $Host.UI.RawUI.WindowTitle = $installerTitle } catch {}
}
Write-Host ""
Write-Host "=== $installerTitle ===" -ForegroundColor Yellow
Write-Host ""

function Fail($msg) {
    Write-Host ""
    Write-Host (Get-InstallerText "ERROR: $msg" "安装出错：$msg") -ForegroundColor Red
    Write-Host (Get-InstallerText "Send a screenshot of this window to the mod author for help." "请将这个窗口的截图发给模组作者，以便排查问题。") -ForegroundColor Yellow
    if ($Host.Name -eq "ConsoleHost") { Read-Host (Get-InstallerText "Press Enter to close" "按回车键关闭窗口") }
    exit 1
}

# --- 1. Locate Steam (registry) + all libraries -----------------------------
$steamRoot = $null
try { $steamRoot = (Get-ItemProperty "HKCU:\Software\Valve\Steam" -ErrorAction Stop).SteamPath -replace '/', '\' } catch {}
if (-not $steamRoot -or -not (Test-Path $steamRoot)) { $steamRoot = "C:\Program Files (x86)\Steam" }
Write-Host (Get-InstallerText "Steam: $steamRoot" "Steam 目录：$steamRoot")

$candidates = @()
# The installer normally runs from <library>\steamapps\workshop\content\2764460\<item>, or from a copy
# inside the game folder: walk up from the script first. The registry can point at a stale Steam folder.
$up = $PSScriptRoot
for ($i = 0; $i -lt 8 -and $up; $i++) {
    if (Test-Path "$up\Sandustry.exe") { $candidates += $up }
    if ((Split-Path $up -Leaf) -ieq 'steamapps') { $candidates += "$up\common\Sandustry" }
    $up = Split-Path $up -Parent
}
$candidates += "$steamRoot\steamapps\common\Sandustry"
$vdf = "$steamRoot\steamapps\libraryfolders.vdf"
if (Test-Path $vdf) {
    foreach ($m in (Select-String '"path"\s+"(.+?)"' $vdf -AllMatches).Matches) {
        $lib = $m.Groups[1].Value.Replace('\\', '\')
        $candidates += "$lib\steamapps\common\Sandustry"
    }
}
$gamePath = $null
foreach ($c in $candidates) { if (Test-Path "$c\Sandustry.exe") { $gamePath = $c; break } }
if (-not $gamePath) {
    Write-Host (Get-InstallerText "Game not found automatically. Checked:" "未能自动找到游戏，已检查以下目录") -ForegroundColor Yellow
    $candidates | ForEach-Object { Write-Host "  $_" }
    $gamePath = Read-Host (Get-InstallerText "Enter the Sandustry folder path (the one with Sandustry.exe)" "请输入 Sandustry 的安装目录（包含 Sandustry.exe 的文件夹）")
    if (-not (Test-Path "$gamePath\Sandustry.exe")) { Fail (Get-InstallerText "No Sandustry.exe in '$gamePath'" "在「$gamePath」中找不到 Sandustry.exe") }
}
Write-Host (Get-InstallerText "Game: $gamePath" "游戏目录：$gamePath") -ForegroundColor Green

# --- 2. Close the game ------------------------------------------------------
Get-Process Sandustry -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

$res = "$gamePath\resources"

# --- 3. Extract app.asar (pure PowerShell asar reader) ----------------------
function Extract-Asar($asarPath, $outDir, $unpackedDir) {
    Write-Host (Get-InstallerText "Unpacking game code (1-2 minutes)..." "正在解包游戏文件，预计需要 1 到 2 分钟……") -ForegroundColor Yellow
    $bytes = [System.IO.File]::ReadAllBytes($asarPath)
    $headerSize = [System.BitConverter]::ToUInt32($bytes, 4)
    $jsonLen = [System.BitConverter]::ToUInt32($bytes, 12)
    $json = [System.Text.Encoding]::UTF8.GetString($bytes, 16, $jsonLen)
    $index = $json | ConvertFrom-Json
    $base = 8 + $headerSize
    $script:extracted = 0

    function Walk($node, $rel) {
        foreach ($prop in $node.files.PSObject.Properties) {
            $name = $prop.Name
            $child = $prop.Value
            $childRel = if ($rel) { "$rel\$name" } else { $name }
            if ($child.PSObject.Properties['files']) {
                $dir = Join-Path $outDir $childRel
                if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
                Walk $child $childRel
            } else {
                $dest = Join-Path $outDir $childRel
                $destDir = Split-Path $dest -Parent
                if (-not (Test-Path $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }
                if ($child.PSObject.Properties['unpacked'] -and $child.unpacked) {
                    $src = Join-Path $unpackedDir $childRel
                    if (Test-Path $src) { Copy-Item $src $dest -Force }
                } else {
                    $off = $base + [int64]$child.offset
                    $size = [int]$child.size
                    $fs = [System.IO.File]::Open($dest, 'Create', 'Write')
                    $fs.Write($bytes, $off, $size)
                    $fs.Close()
                }
                $script:extracted++
                if ($script:extracted % 200 -eq 0) { Write-Host (Get-InstallerText "  ... $script:extracted files" "  已解包 $script:extracted 个文件……") }
            }
        }
    }
    Walk $index ""
    Write-Host (Get-InstallerText "Unpacked $script:extracted files." "解包完成，共 $script:extracted 个文件。") -ForegroundColor Green
}

# app.asar PRESENT = Steam (re)placed it — fresh install OR Steam auto-updated the game.
# In both cases re-extract fresh so the unpacked "app" folder matches the CURRENT game build,
# then sideline app.asar so the game loads our patched folder (not the untouched asar).
# (This is the fix for "after install the game is standard/unmodded" — Steam restoring app.asar.)
if (Test-Path "$res\app.asar") {
    if (Test-Path "$res\app") { Write-Host (Get-InstallerText "Steam replaced app.asar - re-extracting fresh to match current build..." "Steam 已替换 app.asar，正在重新解包以匹配当前游戏版本……") -ForegroundColor Yellow; Remove-Item "$res\app" -Recurse -Force }
    Extract-Asar "$res\app.asar" "$res\app" "$res\app.asar.unpacked"
    if (Test-Path "$res\app.asar.bak") { Remove-Item "$res\app.asar.bak" -Force }
    Rename-Item "$res\app.asar" "app.asar.bak"
} elseif (-not (Test-Path "$res\app\main.js")) {
    # no live app.asar and no unpacked folder -> fall back to our backup
    if (Test-Path "$res\app.asar.bak") { Extract-Asar "$res\app.asar.bak" "$res\app" "$res\app.asar.unpacked" }
    else { Fail (Get-InstallerText "app.asar not found in $res (Steam: verify integrity of game files first)" "在 $res 中找不到 app.asar。请先在 Steam 中验证游戏文件的完整性。") }
}

# --- 3b. start from a pristine bundle.js ------------------------------------
# The installer patches bundle.js IN PLACE, so every subsequent run used to find its own earlier
# patches already there. Until now that was worked around with extra anchor variants "from one mod
# version to the next", which had to be added on EVERY hook change and carry no meaning beyond the
# history of our own testing. Instead we keep a pristine copy of bundle.js next to it and start from
# that copy every time, which leaves patches.json with variants for DIFFERENT GAME VERSIONS only.
# When Steam replaces app.asar the "app" folder is deleted and unpacked again, so the pristine copy
# disappears with it and is recreated from the current build - no extra handling needed.
$bjs  = "$res\app\dist\js\bundle.js"
$borig = "$res\app\dist\js\bundle.js.orig"
if (Test-Path $bjs) {
    if (Test-Path $borig) {
        Copy-Item $borig $bjs -Force
        Write-Host (Get-InstallerText "[i] bundle.js restored from the pristine copy" "[i] 已从备份还原原版 bundle.js")
    } else {
        $probe = [System.IO.File]::ReadAllText($bjs)
        if ($probe.Contains('window.SandTogether')) {
            # the state from before this change: bundle already patched, no pristine copy yet.
            # We restore the clean file from the app.asar backup the installer sets aside on its first run.
            if (Test-Path "$res\app.asar.bak") {
                Write-Host (Get-InstallerText `
                    "[i] bundle.js was already patched and there is no pristine copy - unpacking a clean one from app.asar.bak..." `
                    "[i] bundle.js 已打过补丁，未找到原版副本。正在从 app.asar.bak 中提取原版文件……") -ForegroundColor Yellow
                Extract-Asar "$res\app.asar.bak" "$res\app" "$res\app.asar.unpacked"
                Copy-Item $bjs $borig -Force
            } else {
                Write-Host (Get-InstallerText `
                    "[!] bundle.js is patched, no pristine copy and no app.asar.bak - verify the game files in Steam and run the installer again" `
                    "[!] bundle.js 已打过补丁，且找不到原版副本或 app.asar.bak。请在 Steam 中验证游戏文件的完整性，然后重新运行安装程序。") -ForegroundColor Red
            }
        } else {
            Copy-Item $bjs $borig -Force
            Write-Host (Get-InstallerText "[i] pristine bundle.js copy saved" "[i] 已备份原版 bundle.js")
        }
    }
}

# --- 4. Version check -------------------------------------------------------
$patches = Get-Content "$PSScriptRoot\src\patches.json" -Raw -Encoding UTF8 | ConvertFrom-Json
try {
    $gv = (Get-Content "$res\app\package.json" -Raw | ConvertFrom-Json).version
    Write-Host (Get-InstallerText "Game build: $gv (mod supports: $($patches.supportedVersions -join ', '))" "游戏版本：$gv（模组支持的版本：$($patches.supportedVersions -join ', ')）")
    # the MOD version we are installing: without it a stale Steam Workshop copy is invisible
    try {
        $head = (Get-Content "$PSScriptRoot\src\sandtogether.js" -TotalCount 40) -join "`n"   # -Raw and -TotalCount are mutually exclusive
        $mv = [regex]::Match($head, 'const VER = "([^"]+)"')
        if ($mv.Success) { Write-Host (Get-InstallerText "Mod version: $($mv.Groups[1].Value)   (installing from $PSScriptRoot)" "模组版本：$($mv.Groups[1].Value)（安装来源：$PSScriptRoot）") -ForegroundColor Cyan }
    } catch {}
} catch {}

# --- 5. Shared patcher: src\patch.js, the engine the other installers and the auto-updater use ---
# Runs under the game's own Electron as Node, else a node on PATH. patch.js writes its report file
# as soon as it starts; no report means it never ran, and steps 6-10 below do the work instead.
function Show-Done {
    Write-Host ""
    Write-Host (Get-InstallerText "=== DONE! SandTogether installed. ===" "=== SandTogether 安装完成！===") -ForegroundColor Green
    Write-Host (Get-InstallerText `
        "Launch Sandustry from Steam. The SandTogether panel appears top-right (click its header or Ctrl+Shift+H to hide)." `
        "从 Steam 启动 Sandustry 后，右上角会显示 SandTogether 面板。点击面板标题或按 Ctrl+Shift+H 即可隐藏。")
    Write-Host (Get-InstallerText `
        "TIP: if Steam keeps updating the game and reverting the mod, set Steam -> Sandustry -> Properties -> Updates -> 'Only update on launch', and launch via SandTogether-START.bat." `
        "如果 Steam 自动更新游戏后模组经常失效，请在 Steam 库中右键点击 Sandustry，依次选择「属性」→「更新」→「只在我启动时更新此游戏」，再用 SandTogether-START.bat 启动游戏。")
    Write-Host (Get-InstallerText `
        "Uninstall: Steam -> Sandustry -> Properties -> Installed Files -> Verify integrity, then delete resources\app." `
        "如需卸载，请在 Steam 库中右键点击 Sandustry，依次选择「属性」→「已安装文件」→「验证游戏文件的完整性」，完成后删除游戏目录下的 resources\app 文件夹。")
    if ($Host.Name -eq "ConsoleHost") { Read-Host (Get-InstallerText "Press Enter to close" "按回车键关闭窗口") }
}

# Electron fuse wire: sentinel, version byte (1), length byte, then one byte per fuse.
# Fuse 0 is RunAsNode: '1' = the exe runs scripts with ELECTRON_RUN_AS_NODE, anything else = it would start the game.
function Test-RunAsNode($exe) {
    if (-not (Test-Path $exe)) { return $false }
    $sentinel = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'
    $enc = [System.Text.Encoding]::GetEncoding(28591)
    $fs = [System.IO.File]::OpenRead($exe)
    try {
        $buf = New-Object byte[] (8MB)
        $carry = ''
        while (($n = $fs.Read($buf, 0, $buf.Length)) -gt 0) {
            $text = $carry + $enc.GetString($buf, 0, $n)
            $i = $text.IndexOf($sentinel, [System.StringComparison]::Ordinal)
            if ($i -ge 0 -and $i + $sentinel.Length + 2 -lt $text.Length) {
                $w = $i + $sentinel.Length
                return (([int]$text[$w] -eq 1) -and ([int]$text[$w + 2] -eq 0x31))
            }
            $carry = $text.Substring([Math]::Max(0, $text.Length - 64))
        }
    } finally { $fs.Close() }
    return $false
}

function Invoke-SharedPatcher($runtime, $asNode) {
    $report = Join-Path $env:TEMP ("sandtogether-patch-" + $PID + ".json")
    Remove-Item $report, "$report.out", "$report.err" -ErrorAction SilentlyContinue
    $argList = @("`"$PSScriptRoot\src\patch.js`"", "`"$res\app`"", '--report', "`"$report`"")
    $prev = $env:ELECTRON_RUN_AS_NODE
    $prevLang = $env:ST_LANG
    if ($asNode) { $env:ELECTRON_RUN_AS_NODE = '1' }
    if ($useChinese) { $env:ST_LANG = 'zh' }
    try {
        $p = Start-Process -FilePath $runtime -ArgumentList $argList -NoNewWindow -PassThru -RedirectStandardOutput "$report.out" -RedirectStandardError "$report.err"
        $null = $p.Handle   # keeps ExitCode readable after the process ends
        if (-not $p.WaitForExit(90000)) { try { $p.Kill() } catch {}; Write-Host (Get-InstallerText "[!] patcher did not finish within 90 s - stopped" "[!] 补丁程序运行超过 90 秒，已将其停止。") -ForegroundColor Yellow }
    } catch { Write-Host (Get-InstallerText "[!] could not run $runtime : $($_.Exception.Message)" "[!] 无法运行 $runtime。$($_.Exception.Message)") -ForegroundColor Yellow; return $null }
    finally { $env:ELECTRON_RUN_AS_NODE = $prev; $env:ST_LANG = $prevLang }
    if (Test-Path "$report.out") { Get-Content "$report.out" -Encoding UTF8 | ForEach-Object { Write-Host $_ } }
    if (Test-Path "$report.err") { Get-Content "$report.err" -Encoding UTF8 | ForEach-Object { Write-Host $_ -ForegroundColor Yellow } }
    if (-not (Test-Path $report)) { return $null }
    $r = Get-Content $report -Encoding UTF8 -Raw | ConvertFrom-Json
    $r | Add-Member -NotePropertyName exitCode -NotePropertyValue $p.ExitCode
    return $r
}

$shared = $null
if ($env:ST_PS_PATCHER -ne '1') {
    if (Test-RunAsNode "$gamePath\Sandustry.exe") { Write-Host (Get-InstallerText "Patching with the game's runtime..." "正在使用游戏自带的运行环境应用补丁……"); $shared = Invoke-SharedPatcher "$gamePath\Sandustry.exe" $true }
    else { Write-Host (Get-InstallerText "[i] Sandustry.exe can't run scripts (RunAsNode fuse off or not found)" "[i] Sandustry.exe 无法运行脚本（RunAsNode 开关已关闭或不存在）") }
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $shared -and $nodeCmd) { Write-Host (Get-InstallerText "Patching with node ($($nodeCmd.Source))..." "正在使用 Node.js（$($nodeCmd.Source)）应用补丁……"); $shared = Invoke-SharedPatcher $nodeCmd.Source $false }
}
if ($shared -and $shared.ok -and $shared.exitCode -eq 0) { Show-Done; exit 0 }
if ($shared -and $shared.error) { Fail $shared.error }
if ($shared) { Write-Host (Get-InstallerText `
    "[!] the shared patcher stopped without a result - using the built-in PowerShell patcher" `
    "[!] 通用补丁程序已退出，但未返回结果。将改用内置的 PowerShell 补丁程序。") -ForegroundColor Yellow }
else { Write-Host (Get-InstallerText "[i] using the built-in PowerShell patcher" "[i] 正在使用内置的 PowerShell 补丁程序") }

# --- 6. Copy mod files ------------------------------------------------------
Copy-Item "$PSScriptRoot\src\sandtogether.js" "$res\app\dist\js\sandtogether.js" -Force
Copy-Item "$PSScriptRoot\src\st-main.js" "$res\app\st-main.js" -Force
Copy-Item "$PSScriptRoot\src\st-patch-engine.js" "$res\app\st-patch-engine.js" -Force
Write-Host (Get-InstallerText "[+] mod files copied" "[+] 已复制模组文件")

# --- 7. index.html ----------------------------------------------------------
$p = "$res\app\dist\index.html"
$s = [System.IO.File]::ReadAllText($p)
if ($s.Contains("js/sandtogether.js")) { Write-Host (Get-InstallerText "[=] index.html (already patched)" "[=] index.html（已打过补丁）") }
else {
    $s = $s.Replace('<script type="module" src="js/bundle.js"></script>', "<script src=""js/sandtogether.js""></script>`n    <script type=""module"" src=""js/bundle.js""></script>")
    if (-not $s.Contains("js/sandtogether.js")) { Fail (Get-InstallerText "index.html anchor not found" "在 index.html 中找不到要修改的代码") }
    [System.IO.File]::WriteAllText($p, $s)
    Write-Host "[+] index.html"
}

# --- 8. preload.js ----------------------------------------------------------
$p = "$res\app\preload.js"
$s = [System.IO.File]::ReadAllText($p)
if ($s.Contains("sandtogetherNet")) { Write-Host (Get-InstallerText "[=] preload.js (already patched)" "[=] preload.js（已打过补丁）") }
else {
    $s += "`n" + [System.IO.File]::ReadAllText("$PSScriptRoot\src\st-preload-append.js")
    [System.IO.File]::WriteAllText($p, $s)
    Write-Host "[+] preload.js"
}

# --- 9. main.js -------------------------------------------------------------
$p = "$res\app\main.js"
$s = [System.IO.File]::ReadAllText($p)
$MARK_A = "// --- SandTogether init ---"
$MARK_B = "// --- /SandTogether init ---"
$block = @"


$MARK_A
try {
  const _stUd = process.argv.find((a) => a.startsWith('--st-userdata='));
  if (_stUd) { app.setPath('userData', _stUd.split('=')[1]); console.log('[SandTogether] userData override:', _stUd.split('=')[1]); }
} catch (e) { console.error('[SandTogether] userdata error:', e); }
try {
  app.whenReady().then(() => {
    try { require('./st-main.js').init({ getMainWindow: () => mainWindow }); }
    catch (e) { console.error('[SandTogether] init error:', e); }
  });
} catch (e) { console.error('[SandTogether] bootstrap error:', e); }
$MARK_B
"@
$ia = $s.IndexOf($MARK_A)
if ($ia -ge 0) { $ib = $s.IndexOf($MARK_B); $s = $s.Substring(0, $ia).TrimEnd() + $s.Substring($ib + $MARK_B.Length) }
$s += $block
$anchor = $patches.mainJs.singleInstanceAnchor
if ($s.Contains($anchor)) { $s = $s.Replace($anchor, $patches.mainJs.singleInstancePatched) }
[System.IO.File]::WriteAllText($p, $s)
Write-Host "[+] main.js"

# --- 10. bundle.js anchor patches (multi-version: tries each variant) --------
$p = "$res\app\dist\js\bundle.js"
$s = [System.IO.File]::ReadAllText($p)

# Steam sometimes ships a RE-MINIFIED bundle for the same game version: identical code,
# but the FH module alias is renamed (e.g. "ie.FH" -> "se.FH") so every literal anchor
# misses and the installer wrongly says "NOT supported". Detect the alias from the bundle
# itself; when the literal anchor misses, retry with "ie.FH" rewritten to the real alias.
$fhAlias = $null
foreach ($mFH in [regex]::Matches($s, '([A-Za-z_$][A-Za-z0-9_$]{0,3})\.FH\.events\.emit\(')) {
    # must work on an ALREADY-PATCHED bundle too (the vanilla emit(e,"...") form is gone then)
    $tail = $s.Substring($mFH.Index, [Math]::Min(220, $s.Length - $mFH.Index))
    if ($tail.Contains('"frame:update"')) { $fhAlias = $mFH.Groups[1].Value; break }
}
$adaptAlias = [bool]($fhAlias -and $fhAlias -ne 'ie')
if ($adaptAlias) { Write-Host (Get-InstallerText `
    "[i] FH module alias in this build: '$fhAlias' (re-minified bundle - anchors rewritten from 'ie.FH')" `
    "[i] 此版本重新压缩了游戏代码，FH 模块的别名为「$fhAlias」。已按此别名调整补丁中的 ie.FH。") -ForegroundColor Yellow }

$dirty = $false
$criticalFail = $false
$featureMiss = 0
foreach ($pt in $patches.bundle) {
    $applied = $false
    $already = $false
    foreach ($v in $pt.variants) {
        $pairs = @(,@($v.anchor, $v.patched))
        if ($adaptAlias) { $pairs += ,@($v.anchor.Replace('ie.FH', "$fhAlias.FH"), $v.patched.Replace('ie.FH', "$fhAlias.FH")) }
        foreach ($pair in $pairs) {
            $anch = $pair[0]; $patched = $pair[1]
            if ($s.IndexOf($patched, [System.StringComparison]::Ordinal) -ge 0) { $already = $true; break }
            $i1 = $s.IndexOf($anch, [System.StringComparison]::Ordinal)
            if ($i1 -lt 0) { continue }
            $i2 = $s.IndexOf($anch, $i1 + 1, [System.StringComparison]::Ordinal)
            if ($i2 -ge 0) { continue }  # not unique, try next pair/variant
            $s = $s.Substring(0, $i1) + $patched + $s.Substring($i1 + $anch.Length)
            $dirty = $true; $applied = $true
            break
        }
        if ($applied -or $already) { break }
    }
    $hookName = if ($useChinese -and $pt.nameZh) { $pt.nameZh } else { $pt.name }
    if ($applied) { Write-Host (Get-InstallerText "[+] bundle: $hookName" "[+] bundle.js：$hookName") }
    elseif ($already) { Write-Host (Get-InstallerText "[=] bundle: $hookName (already patched)" "[=] bundle.js：$hookName（已打过补丁）") }
    else {
        if ($pt.critical) { Write-Host (Get-InstallerText "[X] bundle: $hookName - NO MATCHING VARIANT (critical)" "[X] bundle.js：$hookName（关键补丁，未找到匹配的代码）") -ForegroundColor Red; $criticalFail = $true }
        else { Write-Host (Get-InstallerText "[!] bundle: $hookName - not found, feature disabled on this build" "[!] bundle.js：$hookName（未找到匹配的代码，已停用此功能）") -ForegroundColor Yellow; $featureMiss++ }
    }
}
if ($dirty) { [System.IO.File]::WriteAllText($p, $s) }
if ($criticalFail) {
    $aliasInfo = if ($fhAlias) { $fhAlias } else { "?" }
    Fail (Get-InstallerText `
        "This game version is NOT supported by the mod yet (core hook didn't match, even after alias adaptation '$aliasInfo'). Supported: $($patches.supportedVersions -join ', '). Your game may have auto-updated to a newer build. Watch the Workshop page for an update, or opt into a supported version via Steam betas." `
        "模组暂不支持当前游戏版本。调整模块别名（$aliasInfo）后，关键补丁仍无法匹配。支持的游戏版本：$($patches.supportedVersions -join ', ')。游戏可能已自动更新，请留意 Steam 创意工坊的模组更新，或在 Steam 的「测试版」中切换到受支持的版本。")
}
if ($featureMiss -gt 8) {
    Write-Host (Get-InstallerText `
        "WARNING: $featureMiss features did not match this game build - the game likely updated and the mod needs a new release." `
        "警告：有 $featureMiss 项功能与当前游戏版本不兼容。游戏可能已更新，模组还需适配。") -ForegroundColor Red
    Write-Host (Get-InstallerText `
        "Co-op will connect, but many tools will NOT sync. Check the Workshop page for a mod update and re-run install.bat after updating." `
        "仍可联机，但许多工具的操作将无法同步。请前往 Steam 创意工坊检查模组更新，更新后重新运行 install.bat。") -ForegroundColor Red
} elseif ($featureMiss -gt 0) { Write-Host (Get-InstallerText `
    "Note: $featureMiss optional feature(s) not available on this game build, but co-op will work." `
    "当前游戏版本不支持 $featureMiss 项可选功能，仍可正常联机。") -ForegroundColor Yellow }

Show-Done
