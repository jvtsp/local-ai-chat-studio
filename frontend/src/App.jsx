import React, { useState } from 'react';
import ChatInterface from './components/ChatInterface';
import Sidebar from './components/Sidebar';
import ImagineView from './components/ImagineView';
import SystemMonitor from './components/SystemMonitor';
import ErrorBoundary from './components/ErrorBoundary';

function App() {
    const [selectedModel, setSelectedModel] = useState('local-model');
    const [systemPrompt, setSystemPrompt] = useState('You are a helpful AI assistant.');
    const [activeView, setActiveView] = useState('chat'); // 'chat', 'imagine', or 'system'

    const renderView = () => {
        switch (activeView) {
            case 'imagine':
                return <ImagineView />;
            case 'system':
                return <SystemMonitor />;
            case 'chat':
            default:
                return (
                    <ErrorBoundary>
                        <ChatInterface
                            model={selectedModel}
                            systemPrompt={systemPrompt}
                        />
                    </ErrorBoundary>
                );
        }
    };

    return (
        <div className="flex h-screen bg-background text-gray-100 overflow-hidden font-sans">
            <Sidebar
                selectedModel={selectedModel}
                setSelectedModel={setSelectedModel}
                systemPrompt={systemPrompt}
                setSystemPrompt={setSystemPrompt}
                activeView={activeView}
                setActiveView={setActiveView}
            />
            <main className="flex-1 flex flex-col relative w-full h-full">
                <header className="h-14 border-b border-border flex items-center px-4 md:hidden shrink-0 z-10 bg-background/80 backdrop-blur">
                    <h1 className="text-lg font-bold">LocalGrok</h1>
                </header>
                <div className="flex-1 overflow-hidden relative">
                    {renderView()}
                </div>
            </main>
        </div>
    );
}

export default App;

