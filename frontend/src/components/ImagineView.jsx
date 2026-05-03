import React, { useState, useRef } from 'react';
import { Loader2, ImagePlus, RefreshCcw, Sparkles, Download, ZoomIn } from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

const STATUS_LABELS = {
    queued: '🕐 In queue...',
    refining_prompt: '⚡ Refining prompt with AI...',
    refining_prompt_done: '📝 Prompt refined',
    injecting_workflow: '🔧 Preparing workflow...',
    submitting: '🚀 Submitting to ComfyUI...',
    submitted: '📤 Submitted, waiting...',
    generating: '🎨 Generating image...',
    sampling: '🔄 Sampling...',
    executing_node: '⚙️ Processing node...',
    saving: '💾 Saving output...',
    retrieving_image: '📥 Retrieving image...',
    done: '✅ Generation complete!',
    error: '❌ Error',
};

const ImagineView = () => {
    const [prompt, setPrompt] = useState('');
    const [status, setStatus] = useState(null);
    const [statusLabel, setStatusLabel] = useState('');
    const [samplingPercent, setSamplingPercent] = useState(0);
    const [refinedPrompt, setRefinedPrompt] = useState('');
    const [error, setError] = useState(null);
    const [currentImage, setCurrentImage] = useState(null);
    const [gallery, setGallery] = useState([]);
    const [previewImage, setPreviewImage] = useState(null);
    const abortRef = useRef(null);

    const handleGenerate = async (e) => {
        e.preventDefault();
        if (!prompt.trim() || status === 'generating') return;

        setStatus('queued');
        setStatusLabel(STATUS_LABELS.queued);
        setError(null);
        setCurrentImage(null);
        setRefinedPrompt('');
        setSamplingPercent(0);

        try {
            // Step 1 — Enviar job para o backend
            const response = await fetch(`${API_URL}/api/imagine`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    prompt: prompt,
                    seed: Math.floor(Math.random() * 999999999),
                }),
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                throw new Error(errData.detail || 'Failed to submit job');
            }

            const { task_id } = await response.json();

            // Step 2 — Conectar ao SSE para progresso em tempo real
            await connectToSSE(task_id);
        } catch (err) {
            console.error('[ImagineView]', err);
            setError(err.message);
            setStatus('idle');
            setStatusLabel('');
        }
    };

    const connectToSSE = async (taskId) => {
        try {
            const response = await fetch(`${API_URL}/api/imagine/status/${taskId}`);
            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');

            let buffer = '';

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    if (!line.startsWith('data: ')) continue;
                    const dataStr = line.replace('data: ', '');

                    try {
                        const event = JSON.parse(dataStr);
                        handleSSEEvent(event);
                    } catch {
                        // Ignore malformed events
                    }
                }
            }
        } catch (err) {
            console.error('[ImagineView] SSE error:', err);
            setError(`Connection lost: ${err.message}`);
            setStatus('idle');
        }
    };

    const handleSSEEvent = (event) => {
        const eventStatus = event.status || event.event;
        setStatus(eventStatus);

        // Atualiza label
        if (STATUS_LABELS[eventStatus]) {
            setStatusLabel(STATUS_LABELS[eventStatus]);
        }

        // Percent de sampling
        if (eventStatus === 'sampling' && event.percent !== undefined) {
            setSamplingPercent(event.percent);
            setStatusLabel(`🔄 Sampling... ${event.percent}%`);
        }

        // Prompt refinado
        if (event.refined_prompt) {
            setRefinedPrompt(event.refined_prompt);
        }

        // Imagem finalizada
        if (event.event === 'done') {
            const imageData = {
                url: event.base64 || `${API_URL}${event.image_url}`,
                prompt: prompt,
                refinedPrompt: event.refined_prompt || refinedPrompt,
                timestamp: new Date().toLocaleTimeString(),
            };
            setCurrentImage(imageData);
            setGallery((prev) => [imageData, ...prev]);
            setStatus('done');
            setStatusLabel(STATUS_LABELS.done);
        }

        // Erro
        if (event.event === 'error') {
            setError(event.message || 'Unknown error');
            setStatus('idle');
            setStatusLabel('');
        }
    };

    return (
        <div className="flex flex-col h-full bg-background absolute inset-0 pt-8 px-4 md:px-24 overflow-y-auto scrollbar-hide">
            <div className="max-w-5xl mx-auto w-full space-y-8 pb-12">
                {/* Header */}
                <div>
                    <h2 className="text-2xl font-bold flex items-center gap-2 text-primary">
                        <ImagePlus className="text-secondary" /> Imagine Workflow
                    </h2>
                    <p className="text-secondary mt-2 text-sm">
                        Describe what you want to see. The prompt will be enhanced by the local LLM and injected into the ComfyUI workflow.
                    </p>
                </div>

                {/* Prompt Form */}
                <form onSubmit={handleGenerate} className="bg-surface border border-border rounded-xl p-4 shadow-sm relative">
                    <textarea
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        placeholder="A futuristic city cyberpunk style, highly detailed..."
                        className="w-full bg-transparent text-primary outline-none resize-none min-h-[100px] placeholder-secondary"
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                handleGenerate(e);
                            }
                        }}
                    />

                    <div className="flex justify-between items-center mt-4 border-t border-border pt-4">
                        {/* Status indicators */}
                        <div className="text-sm text-secondary flex items-center gap-2 min-h-[24px]">
                            {status && status !== 'idle' && status !== 'done' && (
                                <>
                                    <Loader2 size={14} className="animate-spin text-secondary" />
                                    <span>{statusLabel}</span>
                                </>
                            )}
                            {status === 'done' && (
                                <span className="text-green-400 flex items-center gap-1">
                                    <Sparkles size={14} /> {statusLabel}
                                </span>
                            )}
                            {error && <span className="text-red-400">❌ {error}</span>}
                        </div>

                        <button
                            type="submit"
                            disabled={!prompt.trim() || (status && status !== 'idle' && status !== 'done' && status !== 'error')}
                            className="bg-primary text-background px-6 py-2 rounded-full font-bold transition-all disabled:opacity-50 hover:scale-105 active:scale-95"
                        >
                            Generate
                        </button>
                    </div>

                    {/* Progress bar for sampling */}
                    {status === 'sampling' && (
                        <div className="mt-3 w-full bg-border rounded-full h-1.5 overflow-hidden">
                            <div
                                className="h-full bg-gradient-to-r from-blue-500 to-purple-500 rounded-full transition-all duration-300"
                                style={{ width: `${samplingPercent}%` }}
                            />
                        </div>
                    )}
                </form>

                {/* Refined Prompt Preview */}
                {refinedPrompt && (
                    <div className="bg-surface/50 border border-border rounded-xl p-4">
                        <h3 className="text-xs font-semibold text-secondary uppercase tracking-wider mb-2 flex items-center gap-1">
                            <Sparkles size={12} /> Refined Prompt
                        </h3>
                        <p className="text-sm text-primary/80 italic leading-relaxed">{refinedPrompt}</p>
                    </div>
                )}

                {/* Current Image */}
                {currentImage && (
                    <div className="bg-surface border border-border rounded-xl overflow-hidden shadow-lg">
                        <div className="relative group">
                            <img
                                src={currentImage.url}
                                alt={currentImage.prompt}
                                className="w-full object-contain max-h-[600px] cursor-pointer"
                                onClick={() => setPreviewImage(currentImage)}
                            />
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-all flex items-center justify-center opacity-0 group-hover:opacity-100">
                                <ZoomIn size={32} className="text-white drop-shadow-lg" />
                            </div>
                        </div>
                        <div className="p-4 flex items-center justify-between">
                            <p className="text-sm text-secondary truncate flex-1 mr-4">{currentImage.prompt}</p>
                            {currentImage.url && (
                                <a
                                    href={currentImage.url}
                                    download={`imagine_${Date.now()}.png`}
                                    className="text-secondary hover:text-primary transition-colors p-2"
                                    title="Download"
                                >
                                    <Download size={16} />
                                </a>
                            )}
                        </div>
                    </div>
                )}

                {/* Gallery History */}
                {gallery.length > 1 && (
                    <div>
                        <h3 className="text-sm font-semibold text-secondary uppercase tracking-wider mb-4">
                            Previous Generations
                        </h3>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                            {gallery.slice(1).map((img, idx) => (
                                <div
                                    key={idx}
                                    className="aspect-square bg-surface border border-border rounded-xl overflow-hidden cursor-pointer hover:border-secondary transition-all group"
                                    onClick={() => setPreviewImage(img)}
                                >
                                    <img
                                        src={img.url}
                                        alt={img.prompt}
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                    />
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Full-screen Preview Modal */}
            {previewImage && (
                <div
                    className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 cursor-pointer"
                    onClick={() => setPreviewImage(null)}
                >
                    <div className="relative max-w-[90vw] max-h-[90vh]">
                        <img
                            src={previewImage.url}
                            alt={previewImage.prompt}
                            className="max-w-full max-h-[85vh] object-contain rounded-xl shadow-2xl"
                        />
                        <p className="text-center text-sm text-white/70 mt-3">{previewImage.prompt}</p>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ImagineView;
