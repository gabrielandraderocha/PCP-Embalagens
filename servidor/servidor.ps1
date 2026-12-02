# PCP Embalagens - servidor da rede interna.
# Roda no Windows PowerShell 5.1 (já vem no Windows 10/11): não precisa instalar nada.
# Mesma API e mesmos arquivos de dados do servidor.py.
param([int]$Porta = 8080)
$ErrorActionPreference = 'Stop'
Remove-TypeData System.Array -ErrorAction SilentlyContinue   # evita {"value":[...],"Count":n} no ConvertTo-Json do PS 5.1

$Base     = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$App      = Join-Path $Base 'app'
$Dados    = Join-Path $Base 'dados'
$Backups  = Join-Path $Base 'backups'
foreach ($d in @($Dados, $Backups, (Join-Path $Base 'entrada-mdmbox'))) { if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d | Out-Null } }
$ArqUsuarios = Join-Path $Dados '_usuarios.json'
$ArqRevs     = Join-Path $Dados '_revs.json'
$Utf8   = New-Object System.Text.UTF8Encoding($false)
$Iter   = 120000
$Areas  = @(
  [ordered]@{ id = 'programacao'; nome = 'Programação diária';               colecoes = @('programacao', 'producao', 'pedidos', 'config', 'entregas', 'chapas') },
  [ordered]@{ id = 'entregas';    nome = 'Programação de entregas';          colecoes = @('entregas') },
  [ordered]@{ id = 'estoque';     nome = 'Estoque de chapas';                colecoes = @('chapas') },
  [ordered]@{ id = 'pedidos';     nome = 'Pedidos e importação da planilha'; colecoes = @('pedidos', 'config') },
  [ordered]@{ id = 'producao';    nome = 'Produção, indicadores e metas';    colecoes = @('producao', 'apontamentosImportados', 'metasMaquinas', 'painelMaquinas', 'paradas', 'config') },
  [ordered]@{ id = 'expedicao';   nome = 'Prontos / Saídas';                 colecoes = @('saidasPCP', 'pedidos') },
  [ordered]@{ id = 'maquinas';    nome = 'Máquinas';                         colecoes = @('maquinas', 'paradas', 'setups', 'operadores', 'estoque') }
)
$AreasJson = ConvertTo-Json -InputObject $Areas -Depth 5 -Compress
$Sessoes = @{}
$Falhas  = @{}
$Tipos = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8';
            '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.md' = 'text/plain; charset=utf-8'; '.csv' = 'text/csv; charset=utf-8'; '.woff2' = 'font/woff2';
            '.xlsx' = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
$StatusTxt = @{ 200 = 'OK'; 400 = 'Bad Request'; 401 = 'Unauthorized'; 403 = 'Forbidden'; 404 = 'Not Found'; 405 = 'Method Not Allowed'; 409 = 'Conflict'; 413 = 'Payload Too Large'; 429 = 'Too Many Requests'; 500 = 'Internal Server Error' }

function Log([string]$m) { Write-Host ("{0} {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }

# ---------- arquivos ----------
function Ler-Texto([string]$p) { if ([IO.File]::Exists($p)) { return [IO.File]::ReadAllText($p, $Utf8) } return $null }
function Gravar-Texto([string]$p, [string]$t) {
  $tmp = "$p.tmp"
  [IO.File]::WriteAllText($tmp, $t, $Utf8)
  if ([IO.File]::Exists($p)) { [IO.File]::Replace($tmp, $p, [NullString]::Value) } else { [IO.File]::Move($tmp, $p) }
}
function Ler-Usuarios {
  $t = Ler-Texto $ArqUsuarios
  if (-not $t) { return ,@() }
  $x = ConvertFrom-Json $t
  if ($null -eq $x) { return ,@() }
  return ,@($x)
}
function Gravar-Usuarios($us) { Gravar-Texto $ArqUsuarios (ConvertTo-Json -InputObject @($us) -Depth 6) }
function Ler-Revs {
  $h = @{}
  $t = Ler-Texto $ArqRevs
  if ($t) { $o = ConvertFrom-Json $t; foreach ($p in $o.PSObject.Properties) { $h[$p.Name] = [int]$p.Value } }
  return $h
}
function Gravar-Revs($h) { Gravar-Texto $ArqRevs (ConvertTo-Json -InputObject $h -Compress) }
function Backup-Diario {
  $d = Join-Path $Backups (Get-Date -Format 'yyyy-MM-dd')
  if (Test-Path -LiteralPath $d) { return }
  New-Item -ItemType Directory -Path $d | Out-Null
  Get-ChildItem -LiteralPath $Dados -Filter '*.json' | Copy-Item -Destination $d
  $lim = (Get-Date).AddDays(-30).ToString('yyyy-MM-dd')
  Get-ChildItem -LiteralPath $Backups -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}$' -and $_.Name -lt $lim } | Remove-Item -Recurse -Force
  Log "backup diario criado em $d"
}

# ---------- senhas e sessões ----------
function Bytes-Aleatorios([int]$n) { $b = New-Object byte[] $n; $r = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $r.GetBytes($b); $r.Dispose(); return ,$b }
function Hash-Senha([string]$senha, [string]$saltB64, [int]$it) {
  $salt = [Convert]::FromBase64String($saltB64)
  $k = [System.Security.Cryptography.Rfc2898DeriveBytes]::new($senha, $salt, $it, [System.Security.Cryptography.HashAlgorithmName]::SHA256)
  try { return [Convert]::ToBase64String($k.GetBytes(32)) } finally { $k.Dispose() }
}
function Igual([string]$a, [string]$b) {
  if ($null -eq $a -or $null -eq $b -or $a.Length -ne $b.Length) { return $false }
  $d = 0; for ($i = 0; $i -lt $a.Length; $i++) { $d = $d -bor ([int][char]$a[$i] -bxor [int][char]$b[$i]) }
  return ($d -eq 0)
}
function Senha-Campos([string]$s) { $salt = [Convert]::ToBase64String((Bytes-Aleatorios 16)); return @{ salt = $salt; iter = $Iter; hash = (Hash-Senha $s $salt $Iter) } }
function Limpar-Perm($p) {
  $r = [ordered]@{}
  foreach ($a in $Areas) { $v = $null; if ($null -ne $p) { $v = $p.($a.id) }; if (@('nenhum', 'ver', 'editar') -contains $v) { $r[$a.id] = $v } else { $r[$a.id] = 'ver' } }
  return $r
}
function Novo-Usuario([string]$usuario, [string]$nome, [string]$senha, [bool]$admin, $perm, [bool]$trocar) {
  $c = Senha-Campos $senha
  if ($nome.Length -gt 80) { $nome = $nome.Substring(0, 80) }
  return [pscustomobject][ordered]@{ usuario = $usuario.Trim().ToLower(); nome = $nome; admin = $admin; ativo = $true; permissoes = (Limpar-Perm $perm); trocarSenha = $trocar;
                                     criadoEm = (Get-Date -Format 's'); salt = $c.salt; iter = $c.iter; hash = $c.hash }
}
function Validar-Novo($b) {
  $u = ([string]$b.usuario).Trim().ToLower()
  if ($u -notmatch '^[a-z0-9._-]{2,30}$') { return 'Usuário: use de 2 a 30 letras minúsculas, números, ponto, hífen ou sublinhado (sem espaço e sem acento).' }
  if (([string]$b.senha).Length -lt 6) { return 'A senha precisa ter pelo menos 6 caracteres.' }
  return ''
}
function Publico($u) { return [ordered]@{ usuario = $u.usuario; nome = $u.nome; admin = [bool]$u.admin; ativo = ($u.ativo -ne $false); permissoes = $u.permissoes; trocarSenha = [bool]$u.trocarSenha; criadoEm = $u.criadoEm } }
function Pode-Gravar($u, [string]$col) {
  if ($u.admin) { return $true }
  $perm = $u.permissoes
  if ($col -eq 'historico') { foreach ($a in $Areas) { if ($perm.($a.id) -eq 'editar') { return $true } }; return $false }
  foreach ($a in $Areas) { if ($perm.($a.id) -eq 'editar' -and $a.colecoes -contains $col) { return $true } }
  return $false
}
function Nova-Sessao([string]$usuario) {
  $t = ((Bytes-Aleatorios 32) | ForEach-Object { $_.ToString('x2') }) -join ''
  $Sessoes[$t] = @{ usuario = $usuario; expira = (Get-Date).AddHours(12) }
  return "Set-Cookie: pcp_sessao=$t; HttpOnly; SameSite=Strict; Path=/"
}
function Usuario-Da-Sessao($req) {
  $m = [regex]::Match([string]$req.h['cookie'], '(?:^|;\s*)pcp_sessao=([0-9a-f]{64})')
  if (-not $m.Success) { return $null }
  $s = $Sessoes[$m.Groups[1].Value]
  if ($null -eq $s -or $s.expira -lt (Get-Date)) { return $null }
  $todos = Ler-Usuarios   # guardar em variável antes de filtrar: a função devolve o array inteiro como um item só
  $u = @($todos | Where-Object { $_.usuario -eq $s.usuario -and $_.ativo -ne $false })
  if ($u.Count -eq 0) { return $null }
  $s.expira = (Get-Date).AddHours(12)
  return $u[0]
}

# ---------- MDMBox: exportação da Consulta de chapas / OC ----------
# O MDMBox grava a exportação em \\<servidor>\MDMBox\Temp\<usuário>\ConsChpOC.xls. Pasta e nome podem ser trocados em servidor\mdmbox.json.
function Ler-ConfigMdmbox {
  $c = @{ pastaTemp = '\\SERVIDOR-ERP\MDMBox\Temp'; arquivo = 'ConsChpOC.xls' }
  $arqC = Join-Path (Join-Path $Base 'servidor') 'mdmbox.json'
  try {
    $t = Ler-Texto $arqC
    if ($t) { $o = ConvertFrom-Json $t; foreach ($k in @('pastaTemp', 'arquivo')) { $v = [string]$o.$k; if ($v) { $c[$k] = $v } } }
  } catch { Log "mdmbox.json invalido: $($_.Exception.Message)" }
  return $c
}
function Pastas-Mdmbox($c) {
  # Pasta Temp do MDMBox (e a subpasta de cada usuário), a Área de Trabalho deste computador e a pasta entrada-mdmbox do PCP.
  $l = New-Object System.Collections.ArrayList
  [void]$l.Add($c.pastaTemp)
  try { if ([IO.Directory]::Exists($c.pastaTemp)) { foreach ($d in [IO.Directory]::GetDirectories($c.pastaTemp)) { [void]$l.Add($d) } } } catch { }
  try { [void]$l.Add([Environment]::GetFolderPath('Desktop')) } catch { }
  if ($env:USERPROFILE) { [void]$l.Add((Join-Path $env:USERPROFILE 'Desktop')); [void]$l.Add((Join-Path $env:USERPROFILE 'OneDrive\Desktop')) }
  [void]$l.Add((Join-Path $Base 'entrada-mdmbox'))
  return ,$l
}
function Nome-Confere([string]$tipo, [string]$nome, $c) {
  if ($tipo -eq 'chapas') { return ($nome -ieq $c.arquivo) }
  return [regex]::IsMatch($nome, '^produ[cç][aã]o.*\.xlsx?$', [Text.RegularExpressions.RegexOptions]::IgnoreCase)
}
function Achar-ExportMdmbox($c, [string]$tipo) {
  $maisNovo = $null
  foreach ($r in (Pastas-Mdmbox $c)) {
    try {
      if (-not [IO.Directory]::Exists($r)) { continue }
      foreach ($f in [IO.Directory]::GetFiles($r)) {
        if (Nome-Confere $tipo ([IO.Path]::GetFileName($f)) $c) {
          $fi = New-Object IO.FileInfo $f
          if ($null -eq $maisNovo -or $fi.LastWriteTimeUtc -gt $maisNovo.LastWriteTimeUtc) { $maisNovo = $fi }
        }
      }
    } catch { }
  }
  if ($null -ne $maisNovo) { return @{ arquivo = $maisNovo } }
  if ($tipo -eq 'chapas') { return @{ erro = "Não achei o arquivo $($c.arquivo) em $($c.pastaTemp). No MDMBox: Estoque > Chapas > Consulta chapas / OC > Consultar > Exportar Excel." } }
  return @{ erro = 'Não achei a exportação da produção (arquivo começando com "producao"). No MDMBox: Consulta geral da produção > Apontamentos > Consultar > Exportar, salvando na Área de Trabalho do computador do servidor como producao.xls.' }
}
function Ler-Compartilhado([string]$p) {
  # O MDMBox pode estar com o arquivo aberto: ler permitindo que ele continue gravando.
  $fs = [IO.File]::Open($p, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
  try { $ms = New-Object IO.MemoryStream; $fs.CopyTo($ms); return ,$ms.ToArray() } finally { $fs.Dispose() }
}

# ---------- HTTP ----------
function Responder($ns, [int]$cod, [string]$tipo, [byte[]]$corpo, $extra) {
  if ($null -eq $corpo) { $corpo = New-Object byte[] 0 }
  $cache = 'no-cache'; if ($tipo -like 'application/json*') { $cache = 'no-store' }
  $s = "HTTP/1.1 $cod $($StatusTxt[$cod])`r`nContent-Type: $tipo`r`nContent-Length: $($corpo.Length)`r`nCache-Control: $cache`r`nX-Content-Type-Options: nosniff`r`nConnection: close`r`n"
  foreach ($l in @($extra)) { if ($l) { $s += "$l`r`n" } }
  $s += "`r`n"
  $hb = [Text.Encoding]::ASCII.GetBytes($s)
  $ns.Write($hb, 0, $hb.Length)
  if ($corpo.Length -gt 0) { $ns.Write($corpo, 0, $corpo.Length) }
  $ns.Flush()
  return $cod
}
function Json($ns, [int]$cod, [string]$json, $extra) { return (Responder $ns $cod 'application/json; charset=utf-8' ($Utf8.GetBytes($json)) $extra) }
function Erro($ns, [int]$cod, [string]$msg) { return (Json $ns $cod (ConvertTo-Json -InputObject @{ erro = $msg } -Compress) $null) }

function Ler-Requisicao($c) {
  $ns = $c.GetStream()
  $ms = New-Object System.IO.MemoryStream
  $buf = New-Object byte[] 65536
  $fim = -1
  while ($fim -lt 0) {
    $n = $ns.Read($buf, 0, $buf.Length)
    if ($n -le 0) { return $null }
    $ms.Write($buf, 0, $n)
    $txt = [Text.Encoding]::ASCII.GetString($ms.GetBuffer(), 0, [int]$ms.Length)
    $fim = $txt.IndexOf("`r`n`r`n")
    if ($fim -lt 0 -and $ms.Length -gt 65536) { return $null }
  }
  $linhas = $txt.Substring(0, $fim) -split "`r`n"
  $prim = $linhas[0] -split ' '
  $h = @{}
  for ($i = 1; $i -lt $linhas.Length; $i++) { $k = $linhas[$i].IndexOf(':'); if ($k -gt 0) { $h[$linhas[$i].Substring(0, $k).Trim()] = $linhas[$i].Substring($k + 1).Trim() } }
  $cl = 0; if ($h['content-length']) { $cl = [int64]$h['content-length'] }
  if ($cl -gt 209715200) { return @{ grande = $true; ns = $ns } }
  $ini = $fim + 4
  while ($ms.Length -lt $ini + $cl) { $n = $ns.Read($buf, 0, $buf.Length); if ($n -le 0) { break }; $ms.Write($buf, 0, $n) }
  $corpo = ''
  if ($cl -gt 0) { $corpo = $Utf8.GetString($ms.GetBuffer(), $ini, [int][Math]::Min($cl, $ms.Length - $ini)) }
  $alvo = $prim[1]; $q = ''
  $iq = $alvo.IndexOf('?'); if ($iq -ge 0) { $q = $alvo.Substring($iq + 1); $alvo = $alvo.Substring(0, $iq) }
  return @{ ns = $ns; met = $prim[0]; caminho = [Uri]::UnescapeDataString($alvo); q = $q; h = $h; corpo = $corpo }
}

function Estatico($req) {
  $ns = $req.ns; $p = $req.caminho
  if ($p -eq '/' -or $p -eq '') { $p = '/index.html' }
  try {
    $appFull = [IO.Path]::GetFullPath($App).TrimEnd('\') + '\'
    $full = [IO.Path]::GetFullPath((Join-Path $App ($p.TrimStart('/').Replace('/', '\'))))
  } catch { return (Erro $ns 404 'não encontrado') }
  if (-not $full.StartsWith($appFull, [StringComparison]::OrdinalIgnoreCase) -or -not [IO.File]::Exists($full)) { return (Erro $ns 404 'não encontrado') }
  $ext = [IO.Path]::GetExtension($full).ToLower(); $tipo = $Tipos[$ext]; if (-not $tipo) { $tipo = 'application/octet-stream' }
  return (Responder $ns 200 $tipo ([IO.File]::ReadAllBytes($full)) $null)
}

function Api($req, [string]$ip) {
  $ns = $req.ns; $met = $req.met; $p = $req.caminho
  if ($met -ne 'GET' -and $req.h['x-pcp'] -ne '1') { return (Erro $ns 403 'requisição inválida') }
  $us = Ler-Usuarios
  if ($p -eq '/api/estado' -and $met -eq 'GET') {
    $u = Usuario-Da-Sessao $req
    $pub = 'null'; if ($u) { $pub = ConvertTo-Json -InputObject (Publico $u) -Depth 5 -Compress }
    $conf = 'false'; if ($us.Count -gt 0) { $conf = 'true' }
    return (Json $ns 200 ('{"modo":"servidor","configurado":' + $conf + ',"usuario":' + $pub + ',"areas":' + $AreasJson + '}') $null)
  }
  if ($p -eq '/api/primeiro-admin' -and $met -eq 'POST') {
    if ($us.Count -gt 0) { return (Erro $ns 409 'O administrador já foi criado.') }
    $b = ConvertFrom-Json $req.corpo
    $e = Validar-Novo $b; if ($e) { return (Erro $ns 400 $e) }
    $nome = [string]$b.nome; if (-not $nome) { $nome = [string]$b.usuario }
    $u = Novo-Usuario ([string]$b.usuario) $nome ([string]$b.senha) $true $null $false
    Gravar-Usuarios @($u)
    Log "administrador '$($u.usuario)' criado"
    return (Json $ns 200 '{"ok":true}' (Nova-Sessao $u.usuario))
  }
  if ($p -eq '/api/login' -and $met -eq 'POST') {
    $f = $Falhas[$ip]; if ($null -eq $f) { $f = @{ n = 0; ate = [DateTime]::MinValue } }
    if ($f.ate -gt (Get-Date)) { return (Erro $ns 429 'Muitas tentativas. Aguarde 5 minutos.') }
    $b = ConvertFrom-Json $req.corpo
    $nome = ([string]$b.usuario).Trim().ToLower()
    $u = @($us | Where-Object { $_.usuario -eq $nome -and $_.ativo -ne $false })
    $ok = $false
    if ($u.Count -gt 0) { $ok = Igual (Hash-Senha ([string]$b.senha) $u[0].salt ([int]$u[0].iter)) $u[0].hash }
    if (-not $ok) {
      $f.n = $f.n + 1
      if ($f.n -ge 5) { $f = @{ n = 0; ate = (Get-Date).AddMinutes(5) } }
      $Falhas[$ip] = $f
      Log "login recusado: '$nome' de $ip"
      return (Erro $ns 401 'Usuário ou senha incorretos.')
    }
    $Falhas.Remove($ip)
    Log "login: $nome ($ip)"
    return (Json $ns 200 ('{"ok":true,"usuario":' + (ConvertTo-Json -InputObject (Publico $u[0]) -Depth 5 -Compress) + '}') (Nova-Sessao $u[0].usuario))
  }
  $u = Usuario-Da-Sessao $req
  if ($null -eq $u) { return (Erro $ns 401 'Faça login.') }
  if ($p -eq '/api/sair' -and $met -eq 'POST') {
    $m = [regex]::Match([string]$req.h['cookie'], 'pcp_sessao=([0-9a-f]{64})'); if ($m.Success) { $Sessoes.Remove($m.Groups[1].Value) }
    return (Json $ns 200 '{"ok":true}' 'Set-Cookie: pcp_sessao=; Max-Age=0; Path=/')
  }
  if ($p -eq '/api/minha-senha' -and $met -eq 'POST') {
    $b = ConvertFrom-Json $req.corpo
    if (-not (Igual (Hash-Senha ([string]$b.atual) $u.salt ([int]$u.iter)) $u.hash)) { return (Erro $ns 400 'Senha atual incorreta.') }
    if (([string]$b.nova).Length -lt 6) { return (Erro $ns 400 'A nova senha precisa ter pelo menos 6 caracteres.') }
    $c = Senha-Campos ([string]$b.nova)
    foreach ($x in $us) { if ($x.usuario -eq $u.usuario) { $x.salt = $c.salt; $x.iter = $c.iter; $x.hash = $c.hash; $x.trocarSenha = $false } }
    Gravar-Usuarios $us
    return (Json $ns 200 '{"ok":true}' $null)
  }
  if ($p -eq '/api/autorizar' -and $met -eq 'POST') {
    # Autorização pontual do PCP (ex.: repetir etapa): confere usuário administrador + senha, sem trocar a sessão.
    $chave = "aut:$ip"; $f = $Falhas[$chave]; if ($null -eq $f) { $f = @{ n = 0; ate = [DateTime]::MinValue } }
    if ($f.ate -gt (Get-Date)) { return (Erro $ns 429 'Muitas tentativas. Aguarde 5 minutos.') }
    $b = ConvertFrom-Json $req.corpo
    $nomeA = ([string]$b.usuario).Trim().ToLower()
    $xa = @($us | Where-Object { $_.usuario -eq $nomeA -and $_.ativo -ne $false })
    $okA = $false
    if ($xa.Count -gt 0) { $okA = Igual (Hash-Senha ([string]$b.senha) $xa[0].salt ([int]$xa[0].iter)) $xa[0].hash }
    if (-not $okA) {
      $f.n = $f.n + 1
      if ($f.n -ge 5) { $f = @{ n = 0; ate = (Get-Date).AddMinutes(5) } }
      $Falhas[$chave] = $f
      return (Erro $ns 401 'Usuário ou senha incorretos.')
    }
    $Falhas.Remove($chave)
    if (-not $xa[0].admin) { return (Erro $ns 403 'Este usuário não é administrador (PCP).') }
    Log "autorizacao concedida por '$nomeA' para '$($u.usuario)'"
    $nmA = [string]$xa[0].nome; if (-not $nmA) { $nmA = $nomeA }
    return (Json $ns 200 (ConvertTo-Json -InputObject @{ ok = $true; nome = $nmA } -Compress) $null)
  }
  if ($p -eq '/api/revs' -and $met -eq 'GET') { return (Json $ns 200 (ConvertTo-Json -InputObject (Ler-Revs) -Compress) $null) }
  $mm = [regex]::Match($p, '^/api/mdmbox/(chapas|producao)$')
  if ($mm.Success -and $met -eq 'GET') {
    $cfgM = Ler-ConfigMdmbox
    $achou = Achar-ExportMdmbox $cfgM $mm.Groups[1].Value
    if ($achou.erro) { return (Json $ns 200 (ConvertTo-Json -InputObject ([ordered]@{ existe = $false; erro = $achou.erro; pasta = $cfgM.pastaTemp }) -Compress) $null) }
    $fi = $achou.arquivo
    if ($req.q -match '(?:^|&)baixar=1') { return (Responder $ns 200 'application/vnd.ms-excel' (Ler-Compartilhado $fi.FullName) $null) }
    $info = [ordered]@{ existe = $true; arquivo = $fi.Name; pasta = $fi.Directory.Name; modificado = $fi.LastWriteTimeUtc.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'"); tamanho = $fi.Length }
    return (Json $ns 200 (ConvertTo-Json -InputObject $info -Compress) $null)
  }
  $m = [regex]::Match($p, '^/api/dados/([A-Za-z]{1,40})$')
  if ($m.Success) {
    $col = $m.Groups[1].Value; $revs = Ler-Revs; $rev = 0; if ($revs.ContainsKey($col)) { $rev = [int]$revs[$col] }
    $arq = Join-Path $Dados "$col.json"
    if ($met -eq 'GET') {
      $mq = [regex]::Match($req.q, '(?:^|&)rev=(\d+)')
      if ($mq.Success -and [int]$mq.Groups[1].Value -eq $rev) { return (Json $ns 200 ('{"rev":' + $rev + ',"igual":true}') $null) }
      $txt = Ler-Texto $arq; if (-not $txt) { $txt = '[]' }
      return (Json $ns 200 ('{"rev":' + $rev + ',"dados":' + $txt + '}') $null)
    }
    if ($met -eq 'PUT') {
      if (-not (Pode-Gravar $u $col)) { return (Erro $ns 403 "Você só tem permissão para visualizar esta informação ($col).") }
      $forcar = ($req.h['x-forcar'] -eq '1') -and [bool]$u.admin
      if (-not $forcar -and $req.h['x-rev'] -ne [string]$rev) { return (Json $ns 409 ('{"erro":"Outra pessoa alterou estes dados agora há pouco.","rev":' + $rev + '}') $null) }
      $t = $req.corpo.Trim()
      if (-not ($t.StartsWith('[') -and $t.EndsWith(']'))) { return (Erro $ns 400 'dados inválidos') }
      Backup-Diario
      Gravar-Texto $arq $t
      $revs[$col] = $rev + 1; Gravar-Revs $revs
      return (Json $ns 200 ('{"rev":' + ($rev + 1) + '}') $null)
    }
  }
  if ($p -eq '/api/usuarios') {
    if (-not $u.admin) { return (Erro $ns 403 'Só o administrador gerencia usuários.') }
    if ($met -eq 'GET') { $lista = @($us | ForEach-Object { Publico $_ }); return (Json $ns 200 (ConvertTo-Json -InputObject $lista -Depth 6 -Compress) $null) }
    if ($met -eq 'POST') {
      $b = ConvertFrom-Json $req.corpo
      $nome = ([string]$b.usuario).Trim().ToLower()
      $x = @($us | Where-Object { $_.usuario -eq $nome })
      if ($x.Count -eq 0) {
        $e = Validar-Novo $b; if ($e) { return (Erro $ns 400 $e) }
        $nm = [string]$b.nome; if (-not $nm) { $nm = $nome }
        $us = @($us) + (Novo-Usuario $nome $nm ([string]$b.senha) ([bool]$b.admin) $b.permissoes $true)
        Log "usuario '$nome' criado por $($u.usuario)"
      } else {
        $x = $x[0]; $props = @($b.PSObject.Properties | ForEach-Object { $_.Name })
        if ($props -contains 'nome') { $nm = [string]$b.nome; if ($nm.Length -gt 80) { $nm = $nm.Substring(0, 80) }; $x.nome = $nm }
        if ($props -contains 'permissoes') { $x.permissoes = Limpar-Perm $b.permissoes }
        if ($props -contains 'admin') { $x.admin = [bool]$b.admin }
        if ($props -contains 'ativo') { $x.ativo = [bool]$b.ativo }
        if ($b.senha) {
          if (([string]$b.senha).Length -lt 6) { return (Erro $ns 400 'A senha precisa ter pelo menos 6 caracteres.') }
          $c = Senha-Campos ([string]$b.senha); $x.salt = $c.salt; $x.iter = $c.iter; $x.hash = $c.hash; $x.trocarSenha = $true
        }
        $temAdmin = @($us | Where-Object { $_.admin -and $_.ativo -ne $false }).Count -gt 0
        if (-not $temAdmin) { return (Erro $ns 400 'Precisa existir pelo menos um administrador ativo.') }
        Log "usuario '$nome' alterado por $($u.usuario)"
      }
      Gravar-Usuarios $us
      return (Json $ns 200 '{"ok":true}' $null)
    }
  }
  return (Erro $ns 404 'não encontrado')
}

function Atender($c) {
  $c.ReceiveTimeout = 15000; $c.SendTimeout = 60000
  $ip = $c.Client.RemoteEndPoint.Address.ToString()
  $req = Ler-Requisicao $c
  if ($null -eq $req) { return }
  if ($req.grande) { [void](Erro $req.ns 413 'arquivo grande demais'); return }
  try {
    if ($req.caminho.StartsWith('/api/')) { $cod = Api $req $ip; if ($req.met -ne 'GET' -or $cod -ne 200) { Log "$ip $($req.met) $($req.caminho) -> $cod" } }
    elseif ($req.met -eq 'GET') { [void](Estatico $req) }
    else { [void](Erro $req.ns 405 'método não permitido') }
  } catch {
    Log "ERRO em $($req.met) $($req.caminho): $($_.Exception.Message)"
    try { [void](Erro $req.ns 500 ('erro no servidor: ' + $_.Exception.Message)) } catch { }
  }
}

# ---------- início ----------
if (-not (Test-Path -LiteralPath (Join-Path $App 'index.html'))) { Write-Host "Não achei a pasta do sistema em $App" -ForegroundColor Red; Read-Host 'Enter para sair'; exit 1 }
function Mostrar-Enderecos {
  Write-Host "  Neste computador:        http://localhost:$Porta"
  foreach ($a in [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName())) {
    if ($a.AddressFamily -eq 'InterNetwork' -and -not $a.ToString().StartsWith('169.254')) { Write-Host "  Nos outros computadores: http://$($a.ToString()):$Porta" -ForegroundColor Yellow }
  }
}
try { $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $Porta); $listener.Start() }
catch {
  $erroPorta = $_.Exception.Message
  $jaLigado = $false
  try { $r = Invoke-WebRequest -Uri "http://localhost:$Porta/api/estado" -UseBasicParsing -TimeoutSec 3; $jaLigado = ($r.Content -match '"modo"\s*:\s*"servidor"') } catch { }
  Write-Host ''
  if ($jaLigado) { Write-Host '  O servidor do PCP JÁ ESTÁ LIGADO em outra janela (procure na barra de tarefas). Não precisa abrir de novo.' -ForegroundColor Green; Mostrar-Enderecos }
  else { Write-Host "  Não consegui abrir a porta $($Porta): outro programa está usando. $erroPorta" -ForegroundColor Red }
  Write-Host ''; Read-Host 'Enter para fechar esta janela'; exit 1
}
$Host.UI.RawUI.WindowTitle = "PCP Embalagens - servidor (porta $Porta) - NÃO FECHE ESTA JANELA"
Write-Host ''
Write-Host '  PCP Embalagens - servidor da rede interna' -ForegroundColor Green
Mostrar-Enderecos
Write-Host "  Dados: $Dados  |  Backups diários: $Backups"
Write-Host '  Para desligar o servidor, feche esta janela.'
Write-Host ''
$fila = New-Object System.Collections.ArrayList
while ($true) {
  try {
    while ($listener.Pending()) { [void]$fila.Add(@{ c = $listener.AcceptTcpClient(); t = Get-Date }) }
    $fez = $false
    foreach ($item in @($fila)) {
      $c = $item.c
      if ($c.Available -gt 0) {
        $fila.Remove($item); $fez = $true
        try { Atender $c } catch { Log "falha na conexão: $($_.Exception.Message)" } finally { $c.Close() }
      } elseif (((Get-Date) - $item.t).TotalSeconds -gt 20) { $fila.Remove($item); $c.Close() }
    }
    if (-not $fez) { Start-Sleep -Milliseconds 10 }
  } catch { Log "erro no laço principal: $($_.Exception.Message)"; Start-Sleep -Milliseconds 200 }
}
