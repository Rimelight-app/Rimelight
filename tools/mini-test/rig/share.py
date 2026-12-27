import http.server,os
os.chdir('/home/claude/vm/share')
class H(http.server.SimpleHTTPRequestHandler):
    def do_PUT(s):
        open(os.path.basename(s.path),'wb').write(s.rfile.read(int(s.headers['Content-Length']))); s.send_response(200); s.end_headers()
    def log_message(s,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',8765),H).serve_forever()
