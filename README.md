# LocalGrok

Uma aplicação web local moderna que atua como clone do Grok, suportando interações ricas e inteligência orquestrada rodando na sua própria máquina (LM Studio / ComfyUI).

## Estrutura de Diretórios da Arquitetura

Conforme desenhado, a arquitetura reflete um padrão Server-Driven Orchestrator:

```text
/grok_local
├── docker-compose.yml           # Orquestração dos microsserviços e persistência
├── README.md                    # Documentação do projeto (este arquivo)
├── generated_images/            # Volume Compartilhado para imagens renderizadas
├── backend/
│   ├── Dockerfile               # Build da imagem Python/FastAPI
│   ├── requirements.txt         # Dependências (FastAPI, OpenAI SDK, HTTPX...)
│   ├── main.py                  # Entrypoint. Contém o event hub, SSE endpoints e o worker Queue.
│   ├── services/
│   │   └── image_workflow.py    # Abstração de negócios: injeção de prompt e integração ComfyUI
│   ├── models/                  # (Por fazer) Modelos base Pydantic
│   └── workflows/
│       └── default_comfy.json   # (Por fazer) Seu payload JSON exportado do ComfyUI
└── frontend/
    ├── Dockerfile               # (Por fazer) Build React/Next
    ├── package.json
    ├── tailwind.config.js       # (Por fazer) Tema com "Dark Mode" estilo Grok
    ├── src/
    │   ├── components/          # Fragmentos de UI
    │   ├── hooks/               # useAPI, useStream, useImagine
    │   └── App.jsx
    └── public/
```

## Setup & Explicação Tática
1. **Model Discovery**: O backend varre `/v1/models` do **LM Studio** rodando no host através de `host.docker.internal:1234`.
2. **Gerenciamento de VRAM**: Para que o LLM (text-generation) e o ComfyUI/Automatic1111 (image-generation) coexistam na mesma máquina sem estourar o buffer ou dar Crash, o FastAPI foi dotado de um `asyncio.Queue` no `main.py`! As imagens submetidas pra fila só disparam 1 por vez.
3. **Workflow Pattern ("Imagine")**: O plugin Grok não é apenas uma request rasa; o `image_workflow.py` refina o texto enviando de volta pro LLM local antes de mandar pro ComfyUI gerar e rodar polling!
