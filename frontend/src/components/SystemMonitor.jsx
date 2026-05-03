import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Cpu, MemoryStick, HardDrive, Monitor, Thermometer, Zap, Activity, Wifi, WifiOff } from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';
const POLL_INTERVAL = 2000;

// ---------------------------------------------------------------------------
// Gauge circular animado
// ---------------------------------------------------------------------------
const CircularGauge = ({ percent, size = 120, strokeWidth = 10, label, value, unit, color }) => {
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (percent / 100) * circumference;

    const getColor = (pct) => {
        if (color) return color;
        if (pct < 50) return '#22c55e';
        if (pct < 75) return '#f59e0b';
        if (pct < 90) return '#f97316';
        return '#ef4444';
    };

    return (
        <div className="flex flex-col items-center gap-1">
            <div className="relative" style={{ width: size, height: size }}>
                <svg width={size} height={size} className="transform -rotate-90">
                    {/* Background track */}
                    <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke="#2f3336"
                        strokeWidth={strokeWidth}
                    />
                    {/* Foreground arc */}
                    <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke={getColor(percent)}
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={offset}
                        style={{
                            transition: 'stroke-dashoffset 0.8s cubic-bezier(0.4, 0, 0.2, 1), stroke 0.4s ease',
                            filter: `drop-shadow(0 0 6px ${getColor(percent)}40)`,
                        }}
                    />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-bold text-primary" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {Math.round(percent)}%
                    </span>
                </div>
            </div>
            <span className="text-xs text-secondary font-medium uppercase tracking-wider">{label}</span>
            {value && (
                <span className="text-xs text-secondary" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {value} {unit}
                </span>
            )}
        </div>
    );
};

// ---------------------------------------------------------------------------
// Barra de progresso animada
// ---------------------------------------------------------------------------
const ProgressBar = ({ percent, label, detail, icon: Icon, compact = false }) => {
    const getColor = (pct) => {
        if (pct < 50) return { bar: 'from-emerald-500 to-emerald-400', glow: 'shadow-emerald-500/20' };
        if (pct < 75) return { bar: 'from-amber-500 to-yellow-400', glow: 'shadow-amber-500/20' };
        if (pct < 90) return { bar: 'from-orange-500 to-orange-400', glow: 'shadow-orange-500/20' };
        return { bar: 'from-red-500 to-red-400', glow: 'shadow-red-500/20' };
    };

    const colors = getColor(percent);

    return (
        <div className={compact ? "space-y-1" : "space-y-2"}>
            <div className="flex justify-between items-center">
                <div className="flex items-center gap-2">
                    {Icon && <Icon size={14} className="text-secondary" />}
                    <span className="text-sm font-medium text-primary">{label}</span>
                </div>
                <span className="text-sm text-secondary font-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {detail || `${Math.round(percent)}%`}
                </span>
            </div>
            <div className={`w-full bg-border/50 rounded-full overflow-hidden ${compact ? 'h-1.5' : 'h-2.5'}`}>
                <div
                    className={`h-full rounded-full bg-gradient-to-r ${colors.bar} shadow-lg ${colors.glow}`}
                    style={{
                        width: `${Math.min(percent, 100)}%`,
                        transition: 'width 0.8s cubic-bezier(0.4, 0, 0.2, 1)',
                    }}
                />
            </div>
        </div>
    );
};

// ---------------------------------------------------------------------------
// Card de métrica
// ---------------------------------------------------------------------------
const MetricCard = ({ title, icon: Icon, children, className = '' }) => (
    <div className={`bg-surface border border-border rounded-2xl p-5 ${className}`}
         style={{
             backdropFilter: 'blur(10px)',
             boxShadow: '0 4px 30px rgba(0, 0, 0, 0.3)',
         }}>
        <div className="flex items-center gap-2 mb-4">
            <div className="p-2 rounded-lg bg-border/30">
                <Icon size={18} className="text-primary" />
            </div>
            <h3 className="text-sm font-semibold text-primary uppercase tracking-wider">{title}</h3>
        </div>
        {children}
    </div>
);

// ---------------------------------------------------------------------------
// Stat badge pequeno
// ---------------------------------------------------------------------------
const StatBadge = ({ label, value, unit }) => (
    <div className="bg-background/50 border border-border/50 rounded-lg px-3 py-2 text-center">
        <div className="text-xs text-secondary mb-0.5">{label}</div>
        <div className="text-sm font-bold text-primary" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {value} <span className="text-xs text-secondary font-normal">{unit}</span>
        </div>
    </div>
);

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------
const SystemMonitor = () => {
    const [stats, setStats] = useState(null);
    const [connected, setConnected] = useState(false);
    const [error, setError] = useState(null);
    const [lastUpdate, setLastUpdate] = useState(null);
    const intervalRef = useRef(null);

    const fetchStats = useCallback(async () => {
        try {
            const res = await fetch(`${API_URL}/api/system-stats`);
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.detail || `HTTP ${res.status}`);
            }
            const data = await res.json();
            setStats(data);
            setConnected(true);
            setError(null);
            setLastUpdate(new Date());
        } catch (err) {
            setConnected(false);
            setError(err.message);
        }
    }, []);

    useEffect(() => {
        fetchStats();
        intervalRef.current = setInterval(fetchStats, POLL_INTERVAL);
        return () => clearInterval(intervalRef.current);
    }, [fetchStats]);

    // --- Estado desconectado ---
    if (!stats) {
        return (
            <div className="flex-1 flex items-center justify-center h-full">
                <div className="text-center space-y-4 p-8">
                    <div className="relative inline-block">
                        <div className="w-20 h-20 rounded-2xl bg-surface border border-border flex items-center justify-center mx-auto">
                            {error ? (
                                <WifiOff size={32} className="text-red-400" />
                            ) : (
                                <div className="animate-pulse">
                                    <Monitor size={32} className="text-secondary" />
                                </div>
                            )}
                        </div>
                        {!error && (
                            <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-amber-500 border-2 border-surface flex items-center justify-center">
                                <div className="w-2 h-2 rounded-full bg-white animate-ping" />
                            </div>
                        )}
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-primary">
                            {error ? 'G7 Offline' : 'Conectando ao G7...'}
                        </h2>
                        <p className="text-sm text-secondary mt-1 max-w-xs">
                            {error
                                ? `${error}. Verifique se system_monitor.py está rodando no G7.`
                                : 'Aguardando resposta do monitor agent...'
                            }
                        </p>
                    </div>
                    {error && (
                        <button
                            onClick={fetchStats}
                            className="px-4 py-2 bg-border/50 hover:bg-border text-primary text-sm rounded-lg transition-colors"
                        >
                            Tentar novamente
                        </button>
                    )}
                </div>
            </div>
        );
    }

    const { cpu, ram, gpu, disk, system } = stats;
    const hasGpu = gpu && gpu.length > 0;

    return (
        <div className="flex-1 overflow-y-auto scrollbar-hide">
            <div className="max-w-6xl mx-auto p-6 space-y-6">
                {/* Header */}
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="p-2.5 rounded-xl bg-gradient-to-br from-blue-500/20 to-purple-500/20 border border-blue-500/20">
                            <Monitor size={22} className="text-blue-400" />
                        </div>
                        <div>
                            <h1 className="text-xl font-bold text-primary flex items-center gap-2">
                                {system?.hostname || 'G7'}
                                <span className="text-xs font-normal text-secondary bg-border/40 px-2 py-0.5 rounded-full">
                                    {system?.os || 'Unknown'}
                                </span>
                            </h1>
                            <p className="text-xs text-secondary">
                                Uptime: {system?.uptime_hours || 0}h • {system?.architecture || ''}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium ${connected ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}`}>
                            {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
                            {connected ? 'Conectado' : 'Desconectado'}
                        </div>
                        {lastUpdate && (
                            <span className="text-xs text-secondary">
                                {lastUpdate.toLocaleTimeString()}
                            </span>
                        )}
                    </div>
                </div>

                {/* Gauges principais */}
                <div className={`grid gap-4 ${hasGpu ? 'grid-cols-2 md:grid-cols-4' : 'grid-cols-2 md:grid-cols-3'}`}>
                    <div className="bg-surface border border-border rounded-2xl p-4 flex justify-center"
                         style={{ boxShadow: '0 4px 30px rgba(0,0,0,0.3)' }}>
                        <CircularGauge
                            percent={cpu?.percent || 0}
                            label="CPU"
                            value={cpu?.freq_mhz ? `${cpu.freq_mhz} MHz` : null}
                        />
                    </div>
                    <div className="bg-surface border border-border rounded-2xl p-4 flex justify-center"
                         style={{ boxShadow: '0 4px 30px rgba(0,0,0,0.3)' }}>
                        <CircularGauge
                            percent={ram?.percent || 0}
                            label="RAM"
                            value={`${ram?.used_gb || 0} / ${ram?.total_gb || 0} GB`}
                        />
                    </div>
                    {hasGpu && (
                        <div className="bg-surface border border-border rounded-2xl p-4 flex justify-center"
                             style={{ boxShadow: '0 4px 30px rgba(0,0,0,0.3)' }}>
                            <CircularGauge
                                percent={gpu[0]?.vram_percent || 0}
                                label="VRAM"
                                value={`${gpu[0]?.vram_used_gb || 0} / ${gpu[0]?.vram_total_gb || 0} GB`}
                                color="#8b5cf6"
                            />
                        </div>
                    )}
                    <div className="bg-surface border border-border rounded-2xl p-4 flex justify-center"
                         style={{ boxShadow: '0 4px 30px rgba(0,0,0,0.3)' }}>
                        <CircularGauge
                            percent={disk?.percent || 0}
                            label="Disco"
                            value={`${disk?.used_gb || 0} / ${disk?.total_gb || 0} GB`}
                        />
                    </div>
                </div>

                {/* Detalhes */}
                <div className={`grid gap-4 ${hasGpu ? 'md:grid-cols-2' : 'md:grid-cols-2'}`}>
                    {/* CPU detalhado */}
                    <MetricCard title="Processador" icon={Cpu}>
                        <div className="space-y-3">
                            <div className="grid grid-cols-3 gap-2">
                                <StatBadge label="Cores" value={cpu?.cores_physical || '—'} unit="físicos" />
                                <StatBadge label="Threads" value={cpu?.cores_logical || '—'} unit="lógicos" />
                                <StatBadge label="Freq" value={cpu?.freq_mhz || '—'} unit="MHz" />
                            </div>
                            {cpu?.per_core && (
                                <div className="space-y-1.5 pt-2 border-t border-border/50">
                                    <span className="text-xs text-secondary">Uso por core:</span>
                                    <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                                        {cpu.per_core.map((pct, i) => (
                                            <ProgressBar
                                                key={i}
                                                percent={pct}
                                                label={`Core ${i}`}
                                                detail={`${Math.round(pct)}%`}
                                                compact
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </MetricCard>

                    {/* RAM detalhado */}
                    <MetricCard title="Memória RAM" icon={MemoryStick}>
                        <div className="space-y-4">
                            <ProgressBar
                                percent={ram?.percent || 0}
                                label="Uso total"
                                detail={`${ram?.used_gb || 0} / ${ram?.total_gb || 0} GB`}
                                icon={Activity}
                            />
                            <div className="grid grid-cols-3 gap-2">
                                <StatBadge label="Total" value={ram?.total_gb || '—'} unit="GB" />
                                <StatBadge label="Em uso" value={ram?.used_gb || '—'} unit="GB" />
                                <StatBadge label="Disponível" value={ram?.available_gb || '—'} unit="GB" />
                            </div>
                        </div>
                    </MetricCard>

                    {/* GPU (se disponível) */}
                    {hasGpu && gpu.map((g, i) => (
                        <MetricCard key={i} title={g.name || `GPU ${i}`} icon={Monitor}>
                            <div className="space-y-4">
                                <ProgressBar
                                    percent={g.vram_percent || 0}
                                    label="VRAM"
                                    detail={`${g.vram_used_gb || 0} / ${g.vram_total_gb || 0} GB`}
                                    icon={MemoryStick}
                                />
                                <ProgressBar
                                    percent={g.utilization || 0}
                                    label="GPU Utilization"
                                    icon={Activity}
                                />
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                                    <StatBadge label="Temp" value={g.temperature_c || '—'} unit="°C" />
                                    <StatBadge label="Potência" value={g.power_w || '—'} unit="W" />
                                    <StatBadge label="Limite" value={g.power_limit_w || '—'} unit="W" />
                                    <StatBadge label="Fan" value={g.fan_percent || '—'} unit="%" />
                                </div>
                            </div>
                        </MetricCard>
                    ))}

                    {/* Disco */}
                    <MetricCard title="Armazenamento" icon={HardDrive}>
                        <div className="space-y-4">
                            <ProgressBar
                                percent={disk?.percent || 0}
                                label="Uso do disco"
                                detail={`${disk?.used_gb || 0} / ${disk?.total_gb || 0} GB`}
                                icon={HardDrive}
                            />
                            <div className="grid grid-cols-3 gap-2">
                                <StatBadge label="Total" value={disk?.total_gb || '—'} unit="GB" />
                                <StatBadge label="Em uso" value={disk?.used_gb || '—'} unit="GB" />
                                <StatBadge label="Livre" value={disk?.free_gb || '—'} unit="GB" />
                            </div>
                            {(disk?.read_mb !== undefined) && (
                                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/50">
                                    <StatBadge label="Leitura total" value={disk.read_mb > 1024 ? `${(disk.read_mb / 1024).toFixed(1)}` : disk.read_mb} unit={disk.read_mb > 1024 ? 'GB' : 'MB'} />
                                    <StatBadge label="Escrita total" value={disk.write_mb > 1024 ? `${(disk.write_mb / 1024).toFixed(1)}` : disk.write_mb} unit={disk.write_mb > 1024 ? 'GB' : 'MB'} />
                                </div>
                            )}
                        </div>
                    </MetricCard>
                </div>
            </div>
        </div>
    );
};

export default SystemMonitor;
