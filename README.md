# Local AI Chat Studio

Local AI chat and generation studio with FastAPI, frontend tooling, LM Studio and ComfyUI.

PT-BR: aplicacao local para experimentar chat, geracao e ferramentas de IA sem depender de uma plataforma externa.

## Overview

This project is a local AI application shell for experimenting with chat, generation workflows and developer-owned AI infrastructure.

## Stack

- JavaScript frontend
- FastAPI backend
- Docker Compose
- LM Studio
- ComfyUI

## Architecture

- `frontend/` contains the user interface.
- `backend/` contains the API layer.
- `tools/` contains local integrations and helper workflows.
- `docker-compose.yml` documents the local service layout.

## Setup

```bash
docker compose up --build
```

Configure LM Studio and ComfyUI locally before using provider-dependent features.

## Usage

Run the local stack, open the frontend, and test chat/generation flows against local AI services.

## Project Status

`active` / `portfolio`

This is a portfolio support project for local AI product experiments.

## Roadmap

- Add screenshots.
- Document provider configuration.
- Add smoke tests for backend health checks.
