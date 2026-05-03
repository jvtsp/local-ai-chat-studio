import React, { useEffect, useState } from 'react';
import { Database, Settings, Image as ImageIcon, MessageSquare, Monitor } from 'lucide-react';

const Sidebar = ({ selectedModel, setSelectedModel, systemPrompt, setSystemPrompt, activeView, setActiveView }) => {
    const [models, setModels] = useState([]);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        // Busca os modelos na inicialização do app
        const fetchModels = async () => {
            setIsLoading(true);
            try {
                const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:8000'}/api/models`);
                if (response.ok) {
                    const data = await response.json();
                    if (data.data) {
                        setModels(data.data.map(m => m.id));
                        if (data.data.length > 0 && selectedModel === 'local-model') {
                            setSelectedModel(data.data[0].id);
                        }
                    }
                }
            } catch (error) {
                console.error("Falha ao buscar modelos do host", error);
            } finally {
                setIsLoading(false);
            }
        };

        fetchModels();
    }, [setSelectedModel]);

    return (
        <aside className="w-64 bg-surface border-r border-border h-full flex flex-col hidden md:flex shrink-0">
            <div className="h-14 flex items-center px-6 border-b border-border">
                <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
                    <span className="text-primary">/</span>
                    LocalGrok
                </h1>
            </div>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-6">
                {/* Navegação/Modos */}
                <div className="space-y-1">
                    <button
                        onClick={() => setActiveView('chat')}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg font-medium transition-colors ${activeView === 'chat' ? 'bg-border/40 text-primary' : 'text-secondary hover:bg-border/30 hover:text-primary'}`}
                    >
                        <MessageSquare size={18} className={activeView === 'chat' ? "text-primary" : ""} />
                        Chat
                    </button>
                    <button
                        onClick={() => setActiveView('imagine')}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg font-medium transition-colors ${activeView === 'imagine' ? 'bg-border/40 text-primary' : 'text-secondary hover:bg-border/30 hover:text-primary'}`}
                    >
                        <ImageIcon size={18} className={activeView === 'imagine' ? "text-primary" : ""} />
                        Imagine (Workflow)
                    </button>
                    <button
                        onClick={() => setActiveView('system')}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg font-medium transition-colors ${activeView === 'system' ? 'bg-border/40 text-primary' : 'text-secondary hover:bg-border/30 hover:text-primary'}`}
                    >
                        <Monitor size={18} className={activeView === 'system' ? "text-primary" : ""} />
                        System (G7)
                    </button>
                </div>

                {/* Configurações do LLM */}
                <div className="space-y-3 pt-4 border-t border-border">
                    <h2 className="text-xs font-semibold text-secondary uppercase tracking-wider flex items-center gap-2">
                        <Database size={14} /> Local Engine
                    </h2>

                    <div className="space-y-1">
                        <label className="text-sm text-secondary block px-1">Active Model</label>
                        <div className="relative">
                            <select
                                value={selectedModel}
                                onChange={(e) => setSelectedModel(e.target.value)}
                                className="w-full appearance-none bg-background border border-border text-sm rounded-lg px-3 py-2.5 outline-none focus:border-secondary focus:ring-1 focus:ring-secondary text-primary transition-all cursor-pointer truncate pr-8"
                                disabled={isLoading}
                            >
                                {isLoading ? (
                                    <option>Loading models...</option>
                                ) : models.length > 0 ? (
                                    models.map(m => (
                                        <option key={m} value={m}>{m}</option>
                                    ))
                                ) : (
                                    <option value="local-model">local-model (fallback)</option>
                                )}
                            </select>
                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-400">
                                <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z" /></svg>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-1 pt-2">
                        <label className="text-sm text-secondary block px-1 flex items-center gap-1">
                            <Settings size={14} /> System Prompt
                        </label>
                        <textarea
                            value={systemPrompt}
                            onChange={(e) => setSystemPrompt(e.target.value)}
                            rows={3}
                            className="w-full bg-background border border-border text-sm rounded-lg px-3 py-2 outline-none focus:border-secondary transition-all resize-none text-primary"
                            placeholder="You are a helpful assistant..."
                        />
                    </div>
                </div>
            </div>

            {/* Footer do sidebar */}
            <div className="p-4 border-t border-border">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-primary to-purple-500 flex items-center justify-center font-bold shadow-lg">
                        LM
                    </div>
                    <div className="text-sm">
                        <p className="font-medium">LM Studio</p>
                        <p className="text-xs text-green-400 flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-green-400"></span> Connected
                        </p>
                    </div>
                </div>
            </div>
        </aside>
    );
};

export default Sidebar;
