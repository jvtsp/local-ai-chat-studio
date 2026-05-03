"""
LocalGrok System Monitor Agent — Roda na máquina G7.

Expõe métricas de sistema via REST API (porta 8888):
  GET /stats — Retorna CPU, RAM, GPU/VRAM, Disco em JSON
  GET /health — Health check simples

Requisitos:
  pip install psutil flask nvidia-ml-py3

Uso:
  python system_monitor.py
"""

import json
import platform
import time
from http.server import HTTPServer, BaseHTTPRequestHandler
from threading import Lock

import psutil

# ---------------------------------------------------------------------------
# GPU detection (NVIDIA via pynvml)
# ---------------------------------------------------------------------------
GPU_AVAILABLE = False
try:
    import pynvml
    pynvml.nvmlInit()
    GPU_AVAILABLE = True
    print(f"[Monitor] NVIDIA GPU detectada. Driver: {pynvml.nvmlSystemGetDriverVersion()}")
except Exception:
    print("[Monitor] pynvml não disponível — métricas de GPU desabilitadas.")


# ---------------------------------------------------------------------------
# Coleta de métricas
# ---------------------------------------------------------------------------
_cache_lock = Lock()
_cached_stats = {}
_cache_time = 0
CACHE_TTL = 1.0  # Cache por 1 segundo


def get_gpu_stats() -> list:
    """Coleta métricas de todas as GPUs NVIDIA."""
    if not GPU_AVAILABLE:
        return []

    gpus = []
    try:
        device_count = pynvml.nvmlDeviceGetCount()
        for i in range(device_count):
            handle = pynvml.nvmlDeviceGetHandleByIndex(i)
            name = pynvml.nvmlDeviceGetName(handle)
            if isinstance(name, bytes):
                name = name.decode("utf-8")

            mem_info = pynvml.nvmlDeviceGetMemoryInfo(handle)

            try:
                util = pynvml.nvmlDeviceGetUtilizationRates(handle)
                gpu_util = util.gpu
            except Exception:
                gpu_util = 0

            try:
                temp = pynvml.nvmlDeviceGetTemperature(handle, pynvml.NVML_TEMPERATURE_GPU)
            except Exception:
                temp = 0

            try:
                power = pynvml.nvmlDeviceGetPowerUsage(handle) / 1000.0  # mW -> W
            except Exception:
                power = 0

            try:
                power_limit = pynvml.nvmlDeviceGetPowerManagementLimit(handle) / 1000.0
            except Exception:
                power_limit = 0

            try:
                fan = pynvml.nvmlDeviceGetFanSpeed(handle)
            except Exception:
                fan = 0

            gpus.append({
                "name": name,
                "vram_total_gb": round(mem_info.total / (1024 ** 3), 2),
                "vram_used_gb": round(mem_info.used / (1024 ** 3), 2),
                "vram_free_gb": round(mem_info.free / (1024 ** 3), 2),
                "vram_percent": round((mem_info.used / mem_info.total) * 100, 1),
                "utilization": gpu_util,
                "temperature_c": temp,
                "power_w": round(power, 1),
                "power_limit_w": round(power_limit, 1),
                "fan_percent": fan,
            })
    except Exception as e:
        print(f"[Monitor] Erro coletando GPU stats: {e}")

    return gpus


def get_disk_stats() -> dict:
    """Coleta métricas do disco principal."""
    try:
        # Usa a partição raiz
        if platform.system() == "Windows":
            disk = psutil.disk_usage("C:\\")
        else:
            disk = psutil.disk_usage("/")

        io = psutil.disk_io_counters()

        return {
            "total_gb": round(disk.total / (1024 ** 3), 2),
            "used_gb": round(disk.used / (1024 ** 3), 2),
            "free_gb": round(disk.free / (1024 ** 3), 2),
            "percent": disk.percent,
            "read_mb": round(io.read_bytes / (1024 ** 2), 1) if io else 0,
            "write_mb": round(io.write_bytes / (1024 ** 2), 1) if io else 0,
        }
    except Exception as e:
        print(f"[Monitor] Erro coletando disk stats: {e}")
        return {}


def collect_stats() -> dict:
    """Coleta todas as métricas do sistema."""
    global _cached_stats, _cache_time

    now = time.time()
    with _cache_lock:
        if now - _cache_time < CACHE_TTL and _cached_stats:
            return _cached_stats

    # CPU
    cpu_freq = psutil.cpu_freq()
    cpu_stats = {
        "percent": psutil.cpu_percent(interval=0.5),
        "per_core": psutil.cpu_percent(percpu=True),
        "cores_physical": psutil.cpu_count(logical=False),
        "cores_logical": psutil.cpu_count(logical=True),
        "freq_mhz": round(cpu_freq.current, 0) if cpu_freq else 0,
        "freq_max_mhz": round(cpu_freq.max, 0) if cpu_freq else 0,
    }

    # RAM
    mem = psutil.virtual_memory()
    ram_stats = {
        "total_gb": round(mem.total / (1024 ** 3), 2),
        "used_gb": round(mem.used / (1024 ** 3), 2),
        "available_gb": round(mem.available / (1024 ** 3), 2),
        "percent": mem.percent,
    }

    # GPU
    gpu_stats = get_gpu_stats()

    # Disco
    disk_stats = get_disk_stats()

    # System info
    system_info = {
        "hostname": platform.node(),
        "os": f"{platform.system()} {platform.release()}",
        "architecture": platform.machine(),
        "uptime_hours": round((time.time() - psutil.boot_time()) / 3600, 1),
    }

    stats = {
        "system": system_info,
        "cpu": cpu_stats,
        "ram": ram_stats,
        "gpu": gpu_stats,
        "disk": disk_stats,
        "timestamp": time.time(),
    }

    with _cache_lock:
        _cached_stats = stats
        _cache_time = now

    return stats


# ---------------------------------------------------------------------------
# HTTP Server (sem dependências externas além da stdlib)
# ---------------------------------------------------------------------------
class MonitorHandler(BaseHTTPRequestHandler):
    """Handler HTTP simples para expor métricas."""

    def do_GET(self):
        # CORS headers
        cors_headers = {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, OPTIONS",
            "Access-Control-Allow-Headers": "*",
        }

        if self.path == "/stats":
            stats = collect_stats()
            self._json_response(200, stats, cors_headers)

        elif self.path == "/health":
            self._json_response(200, {"status": "ok", "hostname": platform.node()}, cors_headers)

        else:
            self._json_response(404, {"error": "Not found"}, cors_headers)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()

    def _json_response(self, status: int, data: dict, extra_headers: dict = None):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(json.dumps(data).encode("utf-8"))

    def log_message(self, format, *args):
        """Silencia logs de request para não poluir o console."""
        pass


def main():
    host = "0.0.0.0"
    port = 8888
    server = HTTPServer((host, port), MonitorHandler)
    print(f"╔══════════════════════════════════════════════╗")
    print(f"║  LocalGrok System Monitor                   ║")
    print(f"║  Host: {platform.node():<37} ║")
    print(f"║  Listening on: {host}:{port:<23} ║")
    print(f"║  GPU: {'Enabled' if GPU_AVAILABLE else 'Disabled':<37} ║")
    print(f"╚══════════════════════════════════════════════╝")
    print(f"\nEndpoints:")
    print(f"  GET http://{host}:{port}/stats  — Métricas do sistema")
    print(f"  GET http://{host}:{port}/health — Health check")
    print(f"\nPressione Ctrl+C para parar.\n")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[Monitor] Encerrando...")
        server.server_close()
        if GPU_AVAILABLE:
            pynvml.nvmlShutdown()


if __name__ == "__main__":
    main()
