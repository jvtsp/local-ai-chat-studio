"""
ImageWorkflowService — Orquestrador completo do pipeline Imagine.

Fluxo:
  1. Refine prompt via Grok LLM (tradução + enriquecimento)
  2. Carrega workflow_api.json e injeta prompt + seed
  3. POST /prompt no ComfyUI
  4. Monitora execução via WebSocket
  5. Recupera imagem gerada e entrega ao frontend
"""

import json
import uuid
import base64
import asyncio
import os
from pathlib import Path
from typing import Dict, Any, AsyncGenerator, Optional

import httpx
import websockets

# ---------------------------------------------------------------------------
# Constantes
# ---------------------------------------------------------------------------
WORKFLOW_TEMPLATE_PATH = Path(__file__).resolve().parent.parent / "workflow_api.json"
GENERATED_IMAGES_DIR = Path(__file__).resolve().parent.parent / "generated_images"

REFINE_SYSTEM_PROMPT = (
    "You are an expert Stable Diffusion prompt engineer. "
    "Your ONLY job is to take the user's description and return a single, "
    "optimized English prompt string for image generation.\n\n"
    "Rules:\n"
    "1. If the input is NOT in English, translate it to English first.\n"
    "2. Enrich the prompt with quality and style tags such as: "
    "masterpiece, best quality, highly detailed, 8k, cinematic lighting, "
    "photorealistic, sharp focus, intricate details, volumetric lighting.\n"
    "3. Add relevant artistic style descriptors based on the subject.\n"
    "4. Keep the prompt under 200 words.\n"
    "5. Return ONLY the prompt string — no explanations, no quotes, no markdown.\n"
    "6. Do NOT use <think> tags or any reasoning blocks. Output the prompt directly.\n"
    "7. Do NOT wrap your answer in any XML, HTML, or special tags."
)


class ImageWorkflowService:
    """Abstrai toda a comunicação com o ComfyUI e o LLM para geração de imagens."""

    def __init__(
        self,
        http_client: httpx.AsyncClient,
        openai_client: Any,
        comfyui_url: str = "http://127.0.0.1:8188",
        model: str = "local-model",
    ):
        self.http_client = http_client
        self.openai_client = openai_client
        self.comfyui_url = comfyui_url.rstrip("/")
        self.model = model
        self.client_id = str(uuid.uuid4())

        # Garante que o diretório de imagens existe
        GENERATED_IMAGES_DIR.mkdir(parents=True, exist_ok=True)

    # ------------------------------------------------------------------
    # Step 1 — Refinamento do prompt via Grok
    # ------------------------------------------------------------------
    async def refine_prompt(self, user_input: str) -> str:
        """Envia o prompt cru para o Grok local para tradução e enriquecimento."""
        import re

        try:
            response = await self.openai_client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": REFINE_SYSTEM_PROMPT},
                    {"role": "user", "content": user_input},
                ],
                max_tokens=500,
                temperature=0.7,
            )
            refined = response.choices[0].message.content.strip()
            # Remove <think>...</think> blocks de modelos de raciocínio (ex: DeepSeek-R1)
            refined = re.sub(r"<think>[\s\S]*?</think>\s*", "", refined).strip()
            # Handle unclosed <think> tags (model truncated mid-reasoning)
            if "<think>" in refined:
                # Tenta extrair conteúdo após a tag não fechada
                parts = refined.split("</think>")
                if len(parts) > 1:
                    refined = parts[-1].strip()
                else:
                    # Se não há </think>, descarta tudo após <think>
                    refined = refined.split("<think>")[0].strip()
            # Se ficou vazio após limpar think tags, usa fallback
            if not refined:
                refined = user_input
            # Remove aspas que o LLM às vezes adiciona
            refined = refined.strip('"').strip("'")
            return refined
        except Exception as e:
            print(f"[ImageWorkflow] Erro no refinamento do prompt: {e}")
            print(f"[ImageWorkflow] Usando prompt original como fallback.")
            return user_input

    # ------------------------------------------------------------------
    # Step 2 — Carregar workflow e injetar parâmetros
    # ------------------------------------------------------------------
    def load_workflow(self, template_path: Optional[str] = None) -> Dict[str, Any]:
        """Carrega o template JSON do workflow do ComfyUI."""
        path = Path(template_path) if template_path else WORKFLOW_TEMPLATE_PATH
        if not path.exists():
            raise FileNotFoundError(
                f"Workflow template não encontrado: {path}. "
                "Exporte seu workflow via 'Save (API Format)' no ComfyUI."
            )
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)

    def _find_node_by_class(
        self, workflow: Dict[str, Any], class_type: str, meta_hint: Optional[str] = None
    ) -> Optional[str]:
        """
        Busca dinâmica de um nó pelo class_type.
        Se meta_hint for fornecido, prioriza nós cujo _meta.title contenha o hint.
        """
        candidates = []
        for node_id, node_data in workflow.items():
            if node_data.get("class_type") == class_type:
                meta_title = node_data.get("_meta", {}).get("title", "")
                if meta_hint and meta_hint.lower() in meta_title.lower():
                    return node_id  # Match exato por meta
                candidates.append(node_id)
        return candidates[0] if candidates else None

    def inject_prompt(
        self, workflow: Dict[str, Any], prompt: str, seed: int
    ) -> Dict[str, Any]:
        """
        Injeta o prompt refinado no nó CLIPTextEncode (Positivo) e o seed no KSampler.
        Usa detecção dinâmica de nós com fallback para IDs padrão.
        """
        # --- Injeção do Prompt Positivo ---
        positive_node_id = self._find_node_by_class(
            workflow, "CLIPTextEncode", meta_hint="Positive"
        )
        if positive_node_id and "inputs" in workflow[positive_node_id]:
            workflow[positive_node_id]["inputs"]["text"] = prompt
            print(f"[ImageWorkflow] Prompt injetado no nó {positive_node_id}")
        else:
            # Fallback: tenta nó '6' diretamente
            if "6" in workflow and "inputs" in workflow["6"]:
                workflow["6"]["inputs"]["text"] = prompt
                print("[ImageWorkflow] Prompt injetado no nó 6 (fallback)")
            else:
                print("[ImageWorkflow] AVISO: Nó CLIPTextEncode não encontrado!")

        # --- Injeção do Seed ---
        sampler_node_id = self._find_node_by_class(workflow, "KSampler")
        if sampler_node_id and "inputs" in workflow[sampler_node_id]:
            workflow[sampler_node_id]["inputs"]["seed"] = seed
            print(f"[ImageWorkflow] Seed {seed} injetado no nó {sampler_node_id}")
        else:
            if "3" in workflow and "inputs" in workflow["3"]:
                workflow["3"]["inputs"]["seed"] = seed
                print("[ImageWorkflow] Seed injetado no nó 3 (fallback)")

        return workflow

    # ------------------------------------------------------------------
    # Step 3 — Submissão do workflow para o ComfyUI
    # ------------------------------------------------------------------
    async def submit_workflow(self, workflow: Dict[str, Any]) -> str:
        """Envia o workflow para o ComfyUI e retorna o prompt_id."""
        payload = {"prompt": workflow, "client_id": self.client_id}

        response = await self.http_client.post(
            f"{self.comfyui_url}/prompt",
            json=payload,
            timeout=30.0,
        )
        response.raise_for_status()

        data = response.json()
        prompt_id = data.get("prompt_id")
        if not prompt_id:
            raise RuntimeError(f"ComfyUI não retornou prompt_id: {data}")

        print(f"[ImageWorkflow] Workflow submetido. prompt_id={prompt_id}")
        return prompt_id

    # ------------------------------------------------------------------
    # Step 4 — Monitoramento via WebSocket
    # ------------------------------------------------------------------
    async def monitor_via_websocket(
        self, prompt_id: str
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """
        Conecta ao WebSocket do ComfyUI e monitora a execução do prompt.
        Yields dicts com status updates para streaming via SSE.
        """
        ws_url = f"ws://{self.comfyui_url.replace('http://', '').replace('https://', '')}/ws?clientId={self.client_id}"

        # Encontra o nó SaveImage para saber quando terminou
        save_node_id = None

        try:
            async with websockets.connect(ws_url, ping_interval=20) as ws:
                print(f"[ImageWorkflow] WebSocket conectado: {ws_url}")

                async for raw_message in ws:
                    try:
                        message = json.loads(raw_message)
                    except (json.JSONDecodeError, TypeError):
                        continue

                    msg_type = message.get("type")
                    msg_data = message.get("data", {})

                    if msg_type == "status":
                        queue_remaining = (
                            msg_data.get("status", {})
                            .get("exec_info", {})
                            .get("queue_remaining", -1)
                        )
                        yield {
                            "event": "progress",
                            "status": "queued",
                            "queue_remaining": queue_remaining,
                        }

                    elif msg_type == "execution_start":
                        if msg_data.get("prompt_id") == prompt_id:
                            yield {"event": "progress", "status": "generating"}

                    elif msg_type == "executing":
                        current_node = msg_data.get("node")
                        if msg_data.get("prompt_id") != prompt_id:
                            continue

                        if current_node is None:
                            # Execução finalizada (node=None)
                            yield {"event": "progress", "status": "saving"}
                            return
                        else:
                            yield {
                                "event": "progress",
                                "status": "executing_node",
                                "node": current_node,
                            }

                    elif msg_type == "progress":
                        value = msg_data.get("value", 0)
                        max_val = msg_data.get("max", 1)
                        pct = round((value / max_val) * 100) if max_val > 0 else 0
                        yield {
                            "event": "progress",
                            "status": "sampling",
                            "percent": pct,
                        }

                    elif msg_type == "execution_error":
                        error_msg = msg_data.get("exception_message", "Unknown error")
                        yield {
                            "event": "error",
                            "status": "error",
                            "message": error_msg,
                        }
                        return

        except websockets.exceptions.ConnectionClosedError as e:
            print(f"[ImageWorkflow] WebSocket fechado inesperadamente: {e}")
            yield {"event": "error", "status": "error", "message": str(e)}
        except Exception as e:
            print(f"[ImageWorkflow] Erro no WebSocket: {e}")
            yield {"event": "error", "status": "error", "message": str(e)}

    # ------------------------------------------------------------------
    # Step 5 — Recuperação da imagem gerada
    # ------------------------------------------------------------------
    async def retrieve_image(self, prompt_id: str) -> Dict[str, Any]:
        """
        Busca a imagem gerada no histórico do ComfyUI, faz download,
        salva localmente e retorna metadados.
        """
        # Aguarda um momento para o ComfyUI finalizar a escrita
        await asyncio.sleep(0.5)

        # Busca no history
        history_res = await self.http_client.get(
            f"{self.comfyui_url}/history/{prompt_id}",
            timeout=15.0,
        )
        history_res.raise_for_status()
        history_data = history_res.json()

        if prompt_id not in history_data:
            raise RuntimeError(f"prompt_id {prompt_id} não encontrado no histórico")

        outputs = history_data[prompt_id].get("outputs", {})

        # Procura pelo nó SaveImage
        for node_id, output in outputs.items():
            if "images" in output and len(output["images"]) > 0:
                image_info = output["images"][0]
                filename = image_info.get("filename")
                subfolder = image_info.get("subfolder", "")
                img_type = image_info.get("type", "output")

                # Download da imagem
                params = {
                    "filename": filename,
                    "subfolder": subfolder,
                    "type": img_type,
                }
                img_response = await self.http_client.get(
                    f"{self.comfyui_url}/view",
                    params=params,
                    timeout=30.0,
                )
                img_response.raise_for_status()

                # Salva localmente
                local_filename = f"{prompt_id}_{filename}"
                save_path = GENERATED_IMAGES_DIR / local_filename
                with open(save_path, "wb") as f:
                    f.write(img_response.content)

                # Gera base64 para envio direto ao frontend
                b64_data = base64.b64encode(img_response.content).decode("utf-8")

                # Detecta o content-type
                content_type = img_response.headers.get("content-type", "image/png")

                print(f"[ImageWorkflow] Imagem salva: {save_path}")

                return {
                    "filename": local_filename,
                    "original_filename": filename,
                    "save_path": str(save_path),
                    "base64": f"data:{content_type};base64,{b64_data}",
                    "url": f"/api/images/{local_filename}",
                }

        raise RuntimeError("Nenhuma imagem encontrada nos outputs do ComfyUI")

    # ------------------------------------------------------------------
    # Pipeline completo — Orquestrador
    # ------------------------------------------------------------------
    async def run_pipeline(
        self,
        user_prompt: str,
        seed: int = 42,
        workflow_path: Optional[str] = None,
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """
        Executa o pipeline completo de geração, emitindo eventos SSE em cada etapa.
        
        Yields:
          {"event": "progress", "status": "refining_prompt"}
          {"event": "progress", "status": "refining_prompt_done", "refined_prompt": "..."}
          {"event": "progress", "status": "injecting_workflow"}
          {"event": "progress", "status": "submitting"}
          ... (eventos do WebSocket monitor) ...
          {"event": "done", "status": "done", "image_url": "...", "base64": "..."}
        """
        # Step 1 — Refinamento do prompt
        yield {"event": "progress", "status": "refining_prompt"}
        refined_prompt = await self.refine_prompt(user_prompt)
        yield {
            "event": "progress",
            "status": "refining_prompt_done",
            "refined_prompt": refined_prompt,
        }
        print(f"[ImageWorkflow] Prompt refinado: {refined_prompt[:100]}...")

        # Step 2 — Carregar e injetar workflow
        yield {"event": "progress", "status": "injecting_workflow"}
        workflow = self.load_workflow(workflow_path)
        workflow = self.inject_prompt(workflow, refined_prompt, seed)

        # Step 3 — Submeter ao ComfyUI
        yield {"event": "progress", "status": "submitting"}
        prompt_id = await self.submit_workflow(workflow)
        yield {
            "event": "progress",
            "status": "submitted",
            "prompt_id": prompt_id,
        }

        # Step 4 — Monitorar via WebSocket
        async for ws_event in self.monitor_via_websocket(prompt_id):
            yield ws_event
            if ws_event.get("status") == "error":
                return

        # Step 5 — Recuperar imagem
        yield {"event": "progress", "status": "retrieving_image"}
        try:
            image_data = await self.retrieve_image(prompt_id)
            yield {
                "event": "done",
                "status": "done",
                "image_url": image_data["url"],
                "base64": image_data["base64"],
                "filename": image_data["filename"],
                "refined_prompt": refined_prompt,
            }
        except Exception as e:
            print(f"[ImageWorkflow] Erro ao recuperar imagem: {e}")
            yield {
                "event": "error",
                "status": "error",
                "message": f"Falha ao recuperar imagem: {str(e)}",
            }
