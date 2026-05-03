"""
LocalGrok Orchestrator API — Backend principal.

Endpoints:
  POST /api/chat           — Streaming de chat via LLM (com interceptação 'imagine')
  POST /api/imagine        — Enfileira geração de imagem, retorna task_id
  GET  /api/imagine/status/{task_id} — SSE com progresso em tempo real
  GET  /api/models         — Lista modelos disponíveis no LM Studio
  GET  /api/images/{filename} — Serve imagens geradas
"""

import asyncio
import json
import os
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Dict, Any

from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware
import httpx
from openai import AsyncOpenAI

from services.image_workflow import ImageWorkflowService, GENERATED_IMAGES_DIR

# ---------------------------------------------------------------------------
# Configurações de Ambiente
# ---------------------------------------------------------------------------
LM_STUDIO_URL = os.getenv("LM_STUDIO_URL", "http://G7:1234/v1")
LM_STUDIO_API_KEY = os.getenv("LM_STUDIO_API_KEY", "sk-lm-61eMFlzo:KrSidK3hC6cSnxlNsusa")
COMFYUI_URL = os.getenv("IMAGE_API_URL", "http://host.docker.internal:8188")
SYSTEM_MONITOR_URL = os.getenv("SYSTEM_MONITOR_URL", "http://G7:8888")

# ---------------------------------------------------------------------------
# Clientes HTTP compartilhados
# ---------------------------------------------------------------------------
http_client = httpx.AsyncClient(timeout=60.0)
openai_client = AsyncOpenAI(base_url=LM_STUDIO_URL, api_key=LM_STUDIO_API_KEY)

# ---------------------------------------------------------------------------
# Estado in-memory para tasks de geração
# ---------------------------------------------------------------------------
# task_id -> { "status": str, "events": asyncio.Queue, "result": dict|None }
image_tasks: Dict[str, Dict[str, Any]] = {}

# Fila de serialização de GPU (1 geração por vez)
image_generation_queue: asyncio.Queue = asyncio.Queue()


# ---------------------------------------------------------------------------
# Lifespan
# ---------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup/Shutdown lifecycle do FastAPI."""
    worker_task = asyncio.create_task(image_queue_worker())
    yield
    await http_client.aclose()
    worker_task.cancel()


app = FastAPI(title="LocalGrok Orchestrator API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Worker de fila (serializa uso de GPU/VRAM)
# ---------------------------------------------------------------------------
async def image_queue_worker():
    """Processa tarefas de geração de imagem sequencialmente."""
    while True:
        task_id, user_prompt, seed, model = await image_generation_queue.get()
        try:
            await process_image_task(task_id, user_prompt, seed, model)
        except Exception as e:
            print(f"[Worker] Erro fatal na task {task_id}: {e}")
            if task_id in image_tasks:
                error_event = {
                    "event": "error",
                    "status": "error",
                    "message": str(e),
                }
                image_tasks[task_id]["status"] = "error"
                image_tasks[task_id]["result"] = error_event
                await image_tasks[task_id]["events"].put(error_event)
                await image_tasks[task_id]["events"].put(None)  # Sentinel
        finally:
            image_generation_queue.task_done()


async def process_image_task(task_id: str, user_prompt: str, seed: int, model: str):
    """Executa o pipeline completo de geração e alimenta a fila de eventos SSE."""
    service = ImageWorkflowService(
        http_client=http_client,
        openai_client=openai_client,
        comfyui_url=COMFYUI_URL,
        model=model,
    )

    task_data = image_tasks[task_id]
    events_queue: asyncio.Queue = task_data["events"]

    async for event in service.run_pipeline(user_prompt, seed):
        task_data["status"] = event.get("status", task_data["status"])

        # Se for o evento final, armazena o resultado
        if event.get("event") == "done":
            task_data["result"] = event

        await events_queue.put(event)

    # Sentinel para encerrar o SSE stream
    await events_queue.put(None)


# ---------------------------------------------------------------------------
# Endpoints — Modelos
# ---------------------------------------------------------------------------
@app.get("/api/models")
async def get_models():
    """Lista modelos carregados no LM Studio."""
    try:
        response = await http_client.get(f"{LM_STUDIO_URL}/models")
        response.raise_for_status()
        return response.json()
    except httpx.RequestError as e:
        return {"error": f"Erro conectando ao LM Studio: {e}"}


# ---------------------------------------------------------------------------
# Endpoints — Imagine (Geração de Imagem)
# ---------------------------------------------------------------------------
@app.post("/api/imagine")
async def create_imagine_task(request: Request):
    """
    Enfileira uma nova tarefa de geração de imagem.
    Retorna imediatamente com o task_id para polling via SSE.
    """
    body = await request.json()
    user_prompt = body.get("prompt", "")
    seed = body.get("seed", 42)
    model = body.get("model", "local-model")

    if not user_prompt.strip():
        raise HTTPException(status_code=400, detail="Prompt vazio.")

    task_id = str(uuid.uuid4())

    # Registra a task no estado in-memory
    image_tasks[task_id] = {
        "status": "queued",
        "events": asyncio.Queue(),
        "result": None,
        "prompt": user_prompt,
    }

    # Enfileira para o worker
    await image_generation_queue.put((task_id, user_prompt, seed, model))

    print(f"[API] Task {task_id} enfileirada: '{user_prompt[:60]}...'")

    return {"task_id": task_id, "status": "queued"}


@app.get("/api/imagine/status/{task_id}")
async def imagine_status_stream(task_id: str):
    """
    SSE (Server-Sent Events) com progresso em tempo real da geração.
    
    Eventos emitidos:
      - refining_prompt, refining_prompt_done
      - injecting_workflow, submitting, submitted
      - queued, generating, sampling (com percent)
      - saving, retrieving_image
      - done (com image_url e base64)
      - error (com message)
    """
    if task_id not in image_tasks:
        raise HTTPException(status_code=404, detail="Task não encontrada.")

    async def event_stream():
        task_data = image_tasks[task_id]
        events_queue: asyncio.Queue = task_data["events"]

        while True:
            try:
                event = await asyncio.wait_for(events_queue.get(), timeout=120.0)
            except asyncio.TimeoutError:
                # Envia heartbeat para manter a conexão
                yield "data: {\"event\": \"heartbeat\"}\n\n"
                continue

            if event is None:
                # Sentinel — stream finalizado
                break

            yield f"data: {json.dumps(event)}\n\n"

            if event.get("event") in ("done", "error"):
                break

    return StreamingResponse(event_stream(), media_type="text/event-stream")


# ---------------------------------------------------------------------------
# Endpoints — Servir imagens geradas
# ---------------------------------------------------------------------------
@app.get("/api/images/{filename}")
async def serve_generated_image(filename: str):
    """Serve uma imagem do diretório de saída."""
    file_path = GENERATED_IMAGES_DIR / filename

    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")

    # Detecta content-type pelo sufixo
    suffix = file_path.suffix.lower()
    media_types = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
    }
    media_type = media_types.get(suffix, "image/png")

    return FileResponse(str(file_path), media_type=media_type)


# ---------------------------------------------------------------------------
# Endpoints — Chat (com interceptação do comando 'imagine')
# ---------------------------------------------------------------------------
@app.post("/api/chat")
async def chat_stream(request: Request):
    """
    Streaming de chat via LLM.
    Se a mensagem do usuário começar com 'imagine', intercepta e
    redireciona para o pipeline de geração de imagem.
    """
    body = await request.json()
    model = body.get("model", "local-model")
    messages = body.get("messages", [])

    # Extrai a última mensagem do usuário para detecção
    user_message = ""
    for msg in reversed(messages):
        if msg.get("role") == "user":
            user_message = msg.get("content", "").strip()
            break

    # --- Interceptação do comando 'imagine' ---
    imagine_prefixes = ["imagine ", "imagine:", "/imagine "]
    is_imagine = any(user_message.lower().startswith(p) for p in imagine_prefixes)

    if is_imagine:
        # Extrai o prompt de imagem (removendo o prefixo)
        for prefix in imagine_prefixes:
            if user_message.lower().startswith(prefix):
                image_prompt = user_message[len(prefix):].strip()
                break

        return await _handle_imagine_in_chat(image_prompt, model)

    # --- Fluxo normal de chat streaming ---
    async def event_generator():
        try:
            stream = await openai_client.chat.completions.create(
                model=model,
                messages=messages,
                stream=True,
            )
            async for chunk in stream:
                content = chunk.choices[0].delta.content
                if content:
                    yield f"data: {json.dumps(content)}\n\n"
            yield "data: [DONE]\n\n"
        except Exception as e:
            yield f'data: {{"error": "{str(e)}"}}\n\n'

    return StreamingResponse(event_generator(), media_type="text/event-stream")


async def _handle_imagine_in_chat(image_prompt: str, model: str):
    """
    Processa o comando 'imagine' detectado no chat.
    Retorna um SSE stream com o progresso e o resultado inline.
    """
    NL = "\n\n"  # Newline separator (can't use backslash in f-string expr in Python <3.12)

    async def imagine_chat_stream():
        # Notifica o frontend que estamos gerando uma imagem
        header_msg = "🎨 **Generating image...** "
        prompt_msg = f"Prompt: _{image_prompt}_"
        yield f"data: {json.dumps(header_msg)}\n\n"
        yield f"data: {json.dumps(prompt_msg)}\n\n"

        service = ImageWorkflowService(
            http_client=http_client,
            openai_client=openai_client,
            comfyui_url=COMFYUI_URL,
            model=model,
        )

        refined_prompt = ""

        try:
            async for event in service.run_pipeline(image_prompt):
                status = event.get("status", "")

                if status == "refining_prompt":
                    msg = f"{NL}⚡ Refining prompt with Grok... "
                    yield f"data: {json.dumps(msg)}\n\n"

                elif status == "refining_prompt_done":
                    refined_prompt = event.get("refined_prompt", image_prompt)
                    msg = f"{NL}📝 **Refined prompt:** _{refined_prompt}_"
                    yield f"data: {json.dumps(msg)}\n\n"

                elif status == "submitting":
                    msg = f"{NL}🚀 Submitting to ComfyUI... "
                    yield f"data: {json.dumps(msg)}\n\n"

                elif status == "generating":
                    msg = f"{NL}⏳ Generating image... "
                    yield f"data: {json.dumps(msg)}\n\n"

                elif status == "sampling":
                    pct = event.get("percent", 0)
                    msg = f"({pct}%) "
                    yield f"data: {json.dumps(msg)}\n\n"

                elif status == "done":
                    image_url = event.get("url", "")
                    base64_data = event.get("base64", "")
                    done_msg = f"{NL}✅ **Image generated!**"
                    yield f"data: {json.dumps(done_msg)}\n\n"
                    # Envia um marcador especial para o frontend renderizar a imagem
                    img_payload = json.dumps({
                        "type": "image",
                        "url": image_url,
                        "base64": base64_data,
                        "prompt": refined_prompt,
                    })
                    img_msg = f"{NL}[IMG_DATA]{img_payload}[/IMG_DATA]"
                    yield f"data: {json.dumps(img_msg)}\n\n"

                elif status == "error":
                    error_msg = event.get("message", "Unknown error")
                    err_msg = f"{NL}❌ **Error:** {error_msg}"
                    yield f"data: {json.dumps(err_msg)}\n\n"

        except Exception as e:
            err_msg = f"{NL}❌ **Pipeline error:** {str(e)}"
            yield f"data: {json.dumps(err_msg)}\n\n"

        yield "data: [DONE]\n\n"

    return StreamingResponse(imagine_chat_stream(), media_type="text/event-stream")


# ---------------------------------------------------------------------------
# Endpoints — System Monitor (proxy para agente no G7)
# ---------------------------------------------------------------------------
@app.get("/api/system-stats")
async def get_system_stats():
    """Faz proxy para o monitor agent rodando na máquina G7."""
    try:
        response = await http_client.get(f"{SYSTEM_MONITOR_URL}/stats", timeout=5.0)
        response.raise_for_status()
        return response.json()
    except httpx.ConnectError:
        raise HTTPException(
            status_code=503,
            detail="Monitor agent no G7 não está acessível. Verifique se system_monitor.py está rodando."
        )
    except httpx.RequestError as e:
        raise HTTPException(status_code=502, detail=f"Erro conectando ao monitor: {e}")


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
