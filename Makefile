.PHONY: help setup pair connect check-home refresh-home public-demo browser-test dev-backend dev-frontend build run test lint clean

PYTHON ?= $(shell for py in python3.13 python3.12 python3.11 python3; do command -v $$py >/dev/null 2>&1 && echo $$py && break; done)
UV := $(shell command -v uv 2>/dev/null)
VENV := .venv
VENV_BIN := $(VENV)/bin
DASHBOARD_HOST ?= 127.0.0.1
DASHBOARD_PORT ?= 8420

help:
	@echo "Cardoni Home Dashboard — Available targets:"
	@echo "  make setup         Create .venv (prefers uv, else Python 3.11+), install locked dependencies"
	@echo "  make pair          Use a one-time browser form for the local Docker setup"
	@echo "  make connect       Authorize Home Assistant and review the private mapping"
	@echo "  make check-home    Check the live mapping without issuing commands"
	@echo "  make refresh-home  Review additions to the live mapping"
	@echo "  make public-demo   Build isolated static demo for Vercel"
	@echo "  make browser-test  Test private and public builds in Chrome"
	@echo "  make dev-backend   Run FastAPI backend with hot reload on $(DASHBOARD_HOST):$(DASHBOARD_PORT)"
	@echo "  make dev-frontend  Run Vite frontend dev server on 127.0.0.1:5173"
	@echo "  make build         Type-check and build production frontend bundle (frontend/dist)"
	@echo "  make run           Run production FastAPI server on $(DASHBOARD_HOST):$(DASHBOARD_PORT)"
	@echo "  make test          Run backend (pytest) and frontend (vitest) test suites"
	@echo "  make lint          Run backend (ruff) and frontend (tsc) linters"
	@echo "  make clean         Remove build artifacts and caches (preserves .venv, .env, data/)"

setup:
	@if [ -n "$(UV)" ]; then \
		echo "Using uv to sync Python 3.11+ environment into $(VENV)..."; \
		$(UV) sync --locked --extra dev; \
	else \
		$(PYTHON) -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)' || { \
			echo "Error: Python 3.11+ is required (found $$($(PYTHON) --version 2>&1)). Install uv or Python 3.11+."; \
			exit 1; \
		}; \
		if [ ! -d "$(VENV)" ]; then \
			$(PYTHON) -m venv $(VENV); \
		fi; \
		$(VENV_BIN)/pip install --upgrade pip; \
		$(VENV_BIN)/pip install -e ".[dev]"; \
	fi
	cd frontend && npm ci --ignore-scripts

pair:
	$(VENV_BIN)/python -m backend.pair

connect:
	$(VENV_BIN)/python -m backend.setup_home

check-home:
	$(VENV_BIN)/python -m backend.setup_home --check

refresh-home:
	$(VENV_BIN)/python -m backend.setup_home --refresh

public-demo:
	cd frontend && npm run build:public

browser-test: build public-demo
	cd frontend && npm run test:browser && AUTH_TEST=1 npm run test:browser && PUBLIC_DEMO=1 npm run test:browser

dev-backend:
	$(VENV_BIN)/uvicorn backend.main:app --reload --host $(DASHBOARD_HOST) --port $(DASHBOARD_PORT) --no-access-log --ws-max-size 1024

dev-frontend:
	cd frontend && npm run dev

build:
	cd frontend && npm run build

run:
	$(VENV_BIN)/uvicorn backend.main:app --host $(DASHBOARD_HOST) --port $(DASHBOARD_PORT) --no-access-log --ws-max-size 1024

test:
	$(VENV_BIN)/pytest
	cd frontend && npm run test

lint:
	$(VENV_BIN)/ruff check backend
	cd frontend && npm run lint

clean:
	rm -rf frontend/dist frontend/dist-public frontend/.vite .pytest_cache .ruff_cache .mypy_cache build dist *.egg-info
	find backend -type d -name "__pycache__" -exec rm -rf {} + 2>/dev/null || true
