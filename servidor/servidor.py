#!/usr/bin/env python3
"""Servidor do PCP Embalagens na rede interna (versão Python, alternativa ao servidor.ps1).
Mesma API e mesmos arquivos de dados do servidor.ps1: pode trocar um pelo outro."""
import base64, hashlib, hmac, http.server, json, os, re, secrets, shutil, socketserver, sys, threading, time, urllib.parse
from datetime import date, datetime, timedelta

PORTA = int(os.environ.get('PCP_PORTA', sys.argv[1] if len(sys.argv) > 1 else 8080))
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(BASE, 'app'); DADOS = os.path.join(BASE, 'dados'); BACKUPS = os.path.join(BASE, 'backups')
os.makedirs(DADOS, exist_ok=True); os.makedirs(BACKUPS, exist_ok=True); os.makedirs(os.path.join(BASE, 'entrada-mdmbox'), exist_ok=True)
USUARIOS = os.path.join(DADOS, '_usuarios.json'); REVS = os.path.join(DADOS, '_revs.json')
AREAS = [
    {'id': 'programacao', 'nome': 'Programação diária', 'colecoes': ['programacao', 'producao', 'pedidos', 'config', 'entregas', 'chapas']},
    {'id': 'entregas', 'nome': 'Programação de entregas', 'colecoes': ['entregas']},
    {'id': 'estoque', 'nome': 'Estoque de chapas', 'colecoes': ['chapas']},
    {'id': 'pedidos', 'nome': 'Pedidos e importação da planilha', 'colecoes': ['pedidos', 'config']},
    {'id': 'producao', 'nome': 'Produção, indicadores e metas', 'colecoes': ['producao', 'apontamentosImportados', 'metasMaquinas', 'painelMaquinas', 'paradas', 'config']},
    {'id': 'expedicao', 'nome': 'Prontos / Saídas', 'colecoes': ['saidasPCP', 'pedidos']},
    {'id': 'maquinas', 'nome': 'Máquinas', 'colecoes': ['maquinas', 'paradas', 'setups', 'operadores', 'estoque']},
]
ITER = 120000
LOCK = threading.Lock(); SESSOES = {}; FALHAS = {}

def ler(p, padrao):
    try:
        with open(p, encoding='utf-8-sig') as f: return json.load(f)
    except FileNotFoundError: return padrao
def gravar_txt(p, txt):
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f: f.write(txt)
    os.replace(tmp, p)
def gravar(p, obj): gravar_txt(p, json.dumps(obj, ensure_ascii=False, indent=1))
def hash_senha(senha, salt, it): return base64.b64encode(hashlib.pbkdf2_hmac('sha256', senha.encode('utf-8'), base64.b64decode(salt), it, 32)).decode()
def publico(u): return {k: u.get(k) for k in ('usuario', 'nome', 'admin', 'ativo', 'permissoes', 'trocarSenha', 'criadoEm')}
def pode_gravar(u, col):
    if u.get('admin'): return True
    perm = u.get('permissoes') or {}
    if col == 'historico': return any(v == 'editar' for v in perm.values())
    return any(perm.get(a['id']) == 'editar' and col in a['colecoes'] for a in AREAS)
def backup_diario():
    d = os.path.join(BACKUPS, date.today().isoformat())
    if os.path.isdir(d): return
    os.makedirs(d)
    for n in os.listdir(DADOS):
        if n.endswith('.json'): shutil.copy2(os.path.join(DADOS, n), d)
    lim = (date.today() - timedelta(days=30)).isoformat()
    for n in os.listdir(BACKUPS):
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}', n) and n < lim: shutil.rmtree(os.path.join(BACKUPS, n), ignore_errors=True)
TIPOS = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.csv': 'text/csv; charset=utf-8', '.woff2': 'font/woff2'}

# ---------- MDMBox: exportação da Consulta de chapas / OC ----------
# O MDMBox grava a exportação em \\<servidor>\MDMBox\Temp\<usuário>\ConsChpOC.xls. Pasta e nome podem ser trocados em servidor\mdmbox.json.
MDMBOX_PADRAO = {'pastaTemp': r'\\SERVIDOR-ERP\MDMBox\Temp', 'arquivo': 'ConsChpOC.xls'}
def config_mdmbox():
    c = dict(MDMBOX_PADRAO)
    try:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mdmbox.json'), encoding='utf-8-sig') as f: c.update({k: v for k, v in json.load(f).items() if isinstance(v, str) and v})
    except FileNotFoundError: pass
    except Exception as e: print('mdmbox.json inválido:', e, flush=True)
    if os.environ.get('PCP_MDMBOX_TEMP'): c['pastaTemp'] = os.environ['PCP_MDMBOX_TEMP']
    return c
def pastas_mdmbox(c):
    # Pasta Temp do MDMBox (e a subpasta de cada usuário), a Área de Trabalho deste computador e a pasta entrada-mdmbox do PCP.
    pastas = [c['pastaTemp']]
    try: pastas += [os.path.join(c['pastaTemp'], d) for d in os.listdir(c['pastaTemp']) if os.path.isdir(os.path.join(c['pastaTemp'], d))]
    except OSError: pass
    home = os.path.expanduser('~')
    pastas += [os.path.join(home, 'Desktop'), os.path.join(home, 'OneDrive', 'Desktop'), os.path.join(home, 'Área de Trabalho'), os.path.join(BASE, 'entrada-mdmbox')]
    return pastas
def nome_confere(tipo, nome, c):
    n = nome.lower()
    if tipo == 'chapas': return n == c['arquivo'].lower()
    return bool(re.match(r'^produ[cç][aã]o.*\.xlsx?$', n))
def achar_export_mdmbox(tipo='chapas'):
    c = config_mdmbox(); achados = []
    for raiz in pastas_mdmbox(c):
        try:
            for f in os.listdir(raiz):
                if nome_confere(tipo, f, c) and os.path.isfile(os.path.join(raiz, f)): achados.append(os.path.join(raiz, f))
        except OSError: pass
    if not achados:
        if tipo == 'chapas': return None, c, f'Não achei o arquivo {c["arquivo"]} em {c["pastaTemp"]}. No MDMBox: Estoque > Chapas > Consulta chapas / OC > Consultar > Exportar Excel.'
        return None, c, 'Não achei a exportação da produção (arquivo começando com "producao"). No MDMBox: Consulta geral da produção > Apontamentos > Consultar > Exportar, salvando na Área de Trabalho do computador do servidor como producao.xls.'
    return max(achados, key=os.path.getmtime), c, ''

class H(http.server.BaseHTTPRequestHandler):
    server_version = 'PCPEmbalagens/1'
    def log_message(self, f, *a): print(datetime.now().strftime('%H:%M:%S'), self.client_address[0], f % a, flush=True)
    def enviar(self, cod, corpo, tipo='application/json; charset=utf-8', extra=None):
        b = corpo if isinstance(corpo, bytes) else (corpo if isinstance(corpo, str) else json.dumps(corpo, ensure_ascii=False)).encode('utf-8')
        self.send_response(cod); self.send_header('Content-Type', tipo); self.send_header('Content-Length', str(len(b)))
        self.send_header('Cache-Control', 'no-store' if tipo.startswith('application/json') else 'no-cache'); self.send_header('X-Content-Type-Options', 'nosniff')
        for k, v in (extra or []): self.send_header(k, v)
        self.end_headers(); self.wfile.write(b)
    def erro(self, cod, msg): self.enviar(cod, {'erro': msg})
    def sessao(self):
        m = re.search(r'(?:^|;\s*)pcp_sessao=([0-9a-f]{64})', self.headers.get('Cookie', ''))
        if not m: return None
        s = SESSOES.get(m.group(1))
        if not s or s['expira'] < time.time(): return None
        u = next((x for x in ler(USUARIOS, []) if x['usuario'] == s['usuario'] and x.get('ativo', True)), None)
        if u: s['expira'] = time.time() + 12 * 3600
        return u
    def corpo(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n > 200 * 1024 * 1024: raise ValueError('grande demais')
        return self.rfile.read(n).decode('utf-8') if n else ''
    def nova_sessao(self, usuario):
        t = secrets.token_hex(32); SESSOES[t] = {'usuario': usuario, 'expira': time.time() + 12 * 3600}
        return [('Set-Cookie', f'pcp_sessao={t}; HttpOnly; SameSite=Strict; Path=/')]
    def do_GET(self): self.rota('GET')
    def do_POST(self): self.rota('POST')
    def do_PUT(self): self.rota('PUT')
    def rota(self, met):
        url = urllib.parse.urlparse(self.path); p = urllib.parse.unquote(url.path)
        try:
            if not p.startswith('/api/'): return self.estatico(p) if met == 'GET' else self.erro(405, 'método')
            if met != 'GET' and self.headers.get('X-PCP') != '1': return self.erro(403, 'requisição inválida')
            with LOCK: return self.api(met, p, urllib.parse.parse_qs(url.query))
        except Exception as e:
            print('ERRO', e, flush=True); return self.erro(500, 'erro no servidor: ' + str(e))
    def estatico(self, p):
        if p in ('', '/'): p = '/index.html'
        f = os.path.realpath(os.path.join(APP, p.lstrip('/')))
        if not f.startswith(os.path.realpath(APP) + os.sep) or not os.path.isfile(f): return self.erro(404, 'não encontrado')
        with open(f, 'rb') as h: self.enviar(200, h.read(), TIPOS.get(os.path.splitext(f)[1].lower(), 'application/octet-stream'))
    def api(self, met, p, q):
        us = ler(USUARIOS, [])
        if p == '/api/estado' and met == 'GET':
            u = self.sessao(); return self.enviar(200, {'modo': 'servidor', 'configurado': bool(us), 'usuario': publico(u) if u else None, 'areas': AREAS})
        if p == '/api/primeiro-admin' and met == 'POST':
            if us: return self.erro(409, 'O administrador já foi criado.')
            b = json.loads(self.corpo() or '{}'); e = validar_novo(b, True)
            if e: return self.erro(400, e)
            u = criar(b['usuario'], b.get('nome') or b['usuario'], b['senha'], True, {}); gravar(USUARIOS, [u])
            return self.enviar(200, {'ok': True}, extra=self.nova_sessao(u['usuario']))
        if p == '/api/login' and met == 'POST':
            ip = self.client_address[0]; f = FALHAS.get(ip, {'n': 0, 'ate': 0})
            if f['ate'] > time.time(): return self.erro(429, 'Muitas tentativas. Aguarde 5 minutos.')
            b = json.loads(self.corpo() or '{}'); nome = str(b.get('usuario', '')).strip().lower()
            u = next((x for x in us if x['usuario'] == nome and x.get('ativo', True)), None)
            if not u or not hmac.compare_digest(hash_senha(str(b.get('senha', '')), u['salt'], u['iter']), u['hash']):
                f['n'] += 1
                if f['n'] >= 5: f = {'n': 0, 'ate': time.time() + 300}
                FALHAS[ip] = f; return self.erro(401, 'Usuário ou senha incorretos.')
            FALHAS.pop(ip, None); return self.enviar(200, {'ok': True, 'usuario': publico(u)}, extra=self.nova_sessao(u['usuario']))
        u = self.sessao()
        if not u: return self.erro(401, 'Faça login.')
        if p == '/api/sair' and met == 'POST':
            for t, s in list(SESSOES.items()):
                if s['usuario'] == u['usuario'] and t in self.headers.get('Cookie', ''): SESSOES.pop(t, None)
            return self.enviar(200, {'ok': True}, extra=[('Set-Cookie', 'pcp_sessao=; Max-Age=0; Path=/')])
        if p == '/api/minha-senha' and met == 'POST':
            b = json.loads(self.corpo() or '{}')
            if not hmac.compare_digest(hash_senha(str(b.get('atual', '')), u['salt'], u['iter']), u['hash']): return self.erro(400, 'Senha atual incorreta.')
            if len(str(b.get('nova', ''))) < 6: return self.erro(400, 'A nova senha precisa ter pelo menos 6 caracteres.')
            for x in us:
                if x['usuario'] == u['usuario']: x.update(senha_campos(b['nova'])); x['trocarSenha'] = False
            gravar(USUARIOS, us); return self.enviar(200, {'ok': True})
        if p == '/api/autorizar' and met == 'POST':
            # Autorização pontual do PCP (ex.: repetir etapa): confere usuário administrador + senha, sem trocar a sessão.
            ip = 'aut:' + self.client_address[0]; f = FALHAS.get(ip, {'n': 0, 'ate': 0})
            if f['ate'] > time.time(): return self.erro(429, 'Muitas tentativas. Aguarde 5 minutos.')
            b = json.loads(self.corpo() or '{}'); nome = str(b.get('usuario', '')).strip().lower()
            x = next((y for y in us if y['usuario'] == nome and y.get('ativo', True)), None)
            if not x or not hmac.compare_digest(hash_senha(str(b.get('senha', '')), x['salt'], x['iter']), x['hash']):
                f['n'] += 1
                if f['n'] >= 5: f = {'n': 0, 'ate': time.time() + 300}
                FALHAS[ip] = f; return self.erro(401, 'Usuário ou senha incorretos.')
            FALHAS.pop(ip, None)
            if not x.get('admin'): return self.erro(403, 'Este usuário não é administrador (PCP).')
            print(datetime.now().strftime('%H:%M:%S'), 'autorizacao concedida por', nome, 'para', u['usuario'], flush=True)
            return self.enviar(200, {'ok': True, 'nome': x.get('nome') or nome})
        if p == '/api/revs' and met == 'GET': return self.enviar(200, ler(REVS, {}))
        mm = re.fullmatch(r'/api/mdmbox/(chapas|producao)', p)
        if mm and met == 'GET':
            arq, c, msg = achar_export_mdmbox(mm.group(1))
            if not arq: return self.enviar(200, {'existe': False, 'erro': msg, 'pasta': c['pastaTemp']})
            if q.get('baixar') == ['1']:
                with open(arq, 'rb') as f: return self.enviar(200, f.read(), 'application/vnd.ms-excel')
            st = os.stat(arq)
            return self.enviar(200, {'existe': True, 'arquivo': os.path.basename(arq), 'pasta': os.path.basename(os.path.dirname(arq)), 'modificado': datetime.utcfromtimestamp(st.st_mtime).strftime('%Y-%m-%dT%H:%M:%SZ'), 'tamanho': st.st_size})
        m = re.fullmatch(r'/api/dados/([A-Za-z]{1,40})', p)
        if m:
            col = m.group(1); revs = ler(REVS, {}); rev = int(revs.get(col, 0)); arq = os.path.join(DADOS, col + '.json')
            if met == 'GET':
                if q.get('rev', [''])[0] == str(rev): return self.enviar(200, '{"rev":%d,"igual":true}' % rev)
                txt = open(arq, encoding='utf-8').read() if os.path.exists(arq) else '[]'
                return self.enviar(200, '{"rev":%d,"dados":%s}' % (rev, txt))
            if met == 'PUT':
                if not pode_gravar(u, col): return self.erro(403, 'Você só tem permissão para visualizar esta informação (%s).' % col)
                forcar = self.headers.get('X-Forcar') == '1' and u.get('admin')
                if not forcar and self.headers.get('X-Rev') != str(rev): return self.enviar(409, {'erro': 'Outra pessoa alterou estes dados agora há pouco.', 'rev': rev})
                txt = self.corpo()
                if not txt.lstrip().startswith('['): return self.erro(400, 'dados inválidos')
                json.loads(txt)
                backup_diario(); gravar_txt(arq, txt); revs[col] = rev + 1; gravar(REVS, revs)
                return self.enviar(200, {'rev': rev + 1})
        if p == '/api/usuarios':
            if not u.get('admin'): return self.erro(403, 'Só o administrador gerencia usuários.')
            if met == 'GET': return self.enviar(200, [publico(x) for x in us])
            if met == 'POST':
                b = json.loads(self.corpo() or '{}'); nome = str(b.get('usuario', '')).strip().lower()
                x = next((y for y in us if y['usuario'] == nome), None)
                if not x:
                    e = validar_novo(b, False)
                    if e: return self.erro(400, e)
                    us.append(criar(nome, b.get('nome') or nome, b['senha'], bool(b.get('admin')), b.get('permissoes') or {}, True))
                else:
                    if 'nome' in b: x['nome'] = str(b['nome'])[:80]
                    if 'permissoes' in b: x['permissoes'] = limpar_perm(b['permissoes'])
                    if 'admin' in b: x['admin'] = bool(b['admin'])
                    if 'ativo' in b: x['ativo'] = bool(b['ativo'])
                    if b.get('senha'):
                        if len(b['senha']) < 6: return self.erro(400, 'A senha precisa ter pelo menos 6 caracteres.')
                        x.update(senha_campos(b['senha'])); x['trocarSenha'] = True
                    if not any(y.get('admin') and y.get('ativo', True) for y in us): return self.erro(400, 'Precisa existir pelo menos um administrador ativo.')
                gravar(USUARIOS, us); return self.enviar(200, {'ok': True})
        return self.erro(404, 'não encontrado')

def limpar_perm(p): return {a['id']: (p.get(a['id']) if p.get(a['id']) in ('nenhum', 'ver', 'editar') else 'ver') for a in AREAS}
def senha_campos(s):
    salt = base64.b64encode(secrets.token_bytes(16)).decode(); return {'salt': salt, 'iter': ITER, 'hash': hash_senha(s, salt, ITER)}
def criar(usuario, nome, senha, admin, perm, trocar=False):
    return {'usuario': usuario.strip().lower(), 'nome': str(nome)[:80], 'admin': admin, 'ativo': True, 'permissoes': limpar_perm(perm), 'trocarSenha': trocar, 'criadoEm': datetime.now().isoformat(timespec='seconds'), **senha_campos(senha)}
def validar_novo(b, primeiro):
    if not re.fullmatch(r'[a-z0-9._-]{2,30}', str(b.get('usuario', '')).strip().lower()): return 'Usuário: use de 2 a 30 letras minúsculas, números, ponto, hífen ou sublinhado (sem espaço e sem acento).'
    if len(str(b.get('senha', ''))) < 6: return 'A senha precisa ter pelo menos 6 caracteres.'
    return ''

class S(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True; allow_reuse_address = True
if __name__ == '__main__':
    print(f'PCP Embalagens - servidor na porta {PORTA}. Pasta do sistema: {APP}', flush=True)
    S(('0.0.0.0', PORTA), H).serve_forever()
