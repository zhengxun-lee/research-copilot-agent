# Override the interpreter with: make test PYTHON=/path/to/python
PYTHON ?= python3
PIP    ?= $(PYTHON) -m pip

.PHONY: venv install run test test-web check-web build-web benchmark lint format clean

venv:
	@test -d .venv || $(PYTHON) -m venv .venv
	.venv/bin/python -m pip install -U pip

install:
	$(PIP) install -e ".[dev]"

run:
	$(PYTHON) web_app.py

test:
	$(PYTHON) -m pytest tests/ -v

lint:
	$(PYTHON) -m flake8 agent/ llm/ tools/ retrievers/ routing/ ingest/ semantic_router/ tests/ web_app.py web_runtime.py model_settings.py project_api.py project_evidence.py research/ config.py api_config.py config_loader.py --max-line-length=120 --extend-ignore=E203,W503

format:
	$(PYTHON) -m isort agent/ llm/ tools/ retrievers/ routing/ ingest/ semantic_router/ web_app.py web_runtime.py model_settings.py project_api.py project_evidence.py research/ config.py api_config.py config_loader.py --profile=black --line-length=120
	$(PYTHON) -m black agent/ llm/ tools/ retrievers/ routing/ ingest/ semantic_router/ web_app.py web_runtime.py model_settings.py project_api.py project_evidence.py research/ config.py api_config.py config_loader.py --line-length=120

clean:
	find . -type d \( -name .git -o -name .venv -o -name node_modules -o -name .local-backups -o \
		-name data -o -name artifacts \) -prune -o \
		-type d \( -name __pycache__ -o -name .pytest_cache -o -name .mypy_cache -o -name .ruff_cache \) \
		-prune -exec rm -rf -- {} + -o -type f \( -name '*.pyc' -o -name '*.pyo' \) -exec rm -f -- {} +

# Frontend development tasks; Node is not needed to serve checked-in assets.
test-web:
	npm test

check-web:
	npm run check

build-web:
	npm run build:console
	npm run build:projects

benchmark:
	@mkdir -p artifacts
	$(PYTHON) scripts/benchmark_context.py > artifacts/context-benchmark.json
