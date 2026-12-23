import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


@pytest.fixture(autouse=True)
def isolate_runtime_storage(tmp_path, monkeypatch):
    """Test executions must never seed production trace/context history."""
    monkeypatch.setenv('RESEARCH_COPILOT_STATE_DIR', str(tmp_path / 'runtime'))
    web_module = sys.modules.get('web_app')
    if web_module is not None:
        from agent.observability import TraceStore
        store = TraceStore(tmp_path / 'runtime' / 'web-traces.sqlite3')
        monkeypatch.setattr(web_module, 'TRACE_STORE', store)
        yield
        store.db.close()
    else:
        yield


@pytest.fixture
def http_server(monkeypatch):
    """Serve the real handler on an OS-assigned port with isolated sessions."""
    import web_app

    monkeypatch.setattr(web_app, "SESSION_STORE", web_app.AgentSessionStore())
    with ThreadingHTTPServer(("127.0.0.1", 0), web_app.ResearchCopilotHandler) as server:
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join(timeout=2)
