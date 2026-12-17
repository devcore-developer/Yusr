param(
  [string]$Root = 'D:\DevCore\Yusr Al-Maarifa',
  [string]$Out = ''
)
# ============ جمع كود مشروع "يسر المعرفة" في ملف ZIP واحد ============
# بينسخ: فولدر src كامل + prisma (أو db) + أي فولدر اختبارات + ملفات الإعداد في جذر المشروع.
# مابينسخش: ملفات الأسرار (.env / المفاتيح / حسابات الخدمة) ولا node_modules ولا .next ولا .git ولا public.
# المشروع الأصلي مابيتغيرش: النسخ بتتم في مجلد مؤقت، بيتم ضغطها، ثم بيتمسح.

$ErrorActionPreference = 'Stop'
# نسخ PowerShell القديمة محتاجة تحميل مكتبة الضغط يدوياً
Add-Type -AssemblyName System.IO.Compression.FileSystem
$Root = (Resolve-Path -LiteralPath $Root).ProviderPath
# مكان الملف الناتج: الديسكتوب، ولو مش موجود يتحط بجوار فولدر المشروع
$desk = [Environment]::GetFolderPath('Desktop')
if (-not $Out) {
  if ($desk -and (Test-Path -LiteralPath $desk)) {
    $Out = Join-Path $desk 'yusr-for-agent.zip'
  } else {
    $Out = Join-Path (Split-Path -Parent $Root) 'yusr-for-agent.zip'
  }
}
# الفولدرات اللي بتتنسخ كاملة (لو موجودة)
$dirs = @('src', 'prisma', 'db', 'drizzle', 'migrations', 'tests', 'test', 'e2e', '__tests__', 'scripts', 'docs')
# فولدرات بيتم تجاهلها في أي مكان
$skipDirs = @('node_modules', '.next', '.git', '.turbo', '.cache', 'dist', 'build', 'coverage', '.vercel', '.swc')
# ملفات بيتم تجاهلها: أسرار + مخرجات بناء + ملفات قواعد بيانات
$skipFiles = @('\A\.env(\..+)?\z', '\.(log|zip|db|sqlite|sqlite3|bak|pem|key|pfx|p12|keystore|jks|tsbuildinfo)\z', '\A\.npmrc\z', '\A\.netrc\z', '\A\.yarnrc', '\A(desktop\.ini|Thumbs\.db|\.DS_Store)\z')
# اسم فيه كلمة تدل على سر وامتداده مش كود (زي service-account.json)
$secretName = '(secret|credential|service[-_]?account)'
$codeExt = '\.(ts|tsx|js|jsx|mjs|cjs|vue|css|scss|md|prisma|sql|sh|ps1)\z'
# أمثلة إعدادات مابتحتويش أسرار فبتتنسخ عادي
$keepFiles = '\A\.env\.(example|sample|template)\z'

function Test-Skip([System.IO.FileInfo]$f) {
  $rel = $f.FullName.Substring($Root.Length)
  foreach ($d in $skipDirs) {
    if ($rel -imatch ('[\\/]' + [regex]::Escape($d) + '([\\/]|\z)')) { return $true }
  }
  $n = $f.Name
  if ($n -imatch $keepFiles) { return $false }
  foreach ($p in $skipFiles) {
    if ($n -imatch $p) { return $true }
  }
  if ($n -imatch $secretName -and $n -inotmatch $codeExt) { return $true }
  return $false
}

$stage = Join-Path ([IO.Path]::GetTempPath()) ('yusr-bundle-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage -Force | Out-Null
$copied = 0
$found = @()
foreach ($d in $dirs) {
  $p = Join-Path $Root $d
  if (Test-Path -LiteralPath $p -PathType Container) {
    $found += $d
    Get-ChildItem -LiteralPath $p -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object { -not (Test-Skip $_) } | ForEach-Object {
      $dest = Join-Path $stage $_.FullName.Substring($Root.Length + 1)
      New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
      Copy-Item -LiteralPath $_.FullName -Destination $dest
      $copied++
    }
  }
}
# ملفات جذر المشروع فقط (فولدرات الجذر مابتتنسخش)
Get-ChildItem -LiteralPath $Root -File -Force -ErrorAction SilentlyContinue | Where-Object { -not (Test-Skip $_) } | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $stage $_.Name)
  $copied++
}
if (Test-Path -LiteralPath $Out -PathType Leaf) {
  Remove-Item -LiteralPath $Out -Force
}
[IO.Compression.ZipFile]::CreateFromDirectory($stage, $Out, [IO.Compression.CompressionLevel]::Optimal, $false)
Remove-Item -LiteralPath $stage -Recurse -Force
'Folders copied: ' + ($found -join ', ')
if ($found -notcontains 'prisma' -and $found -notcontains 'db') {
  'NOTE: no prisma/db folder at the project root - send schema.prisma separately.'
}
'{0} files zipped to {1} ({2:N0} KB)' -f $copied, $Out, ((Get-Item -LiteralPath $Out).Length / 1KB)
