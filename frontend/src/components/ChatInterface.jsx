import React, { useState, useRef, useEffect } from 'react';
import { Send, CornerDownLeft, Loader2, Sparkles, ChevronDown, ChevronRight, Check, Download, ImagePlus } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import ErrorBoundary from './ErrorBoundary';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

// Elevated to avoid infinite React re-renders when defined inside the parent component's render function
const CodeBlock = ({ node, inline, className, children, ...props }) => {
    const match = /language-(\w+)/.exec(className || '');

    // Safety check: ensure children is converted to string properly even if React passes an array
    const codeString = Array.isArray(children)
        ? children.join('')
        : (typeof children === 'string' ? children : String(children || ''));

    const [copied, setCopied] = useState(false);
    const handleCopy = () => {
        navigator.clipboard.writeText(codeString.replace(/\n$/, ''));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    if (!inline && match) {
        return (
            <div className="rounded-xl overflow-hidden bg-[#1e1e1e] my-4 border border-border">
                <div className="flex items-center justify-between px-4 py-2 bg-[#2d2d2d] text-xs font-medium text-gray-300">
                    <span>{match[1]}</span>
                    <button onClick={handleCopy} className="hover:text-white flex items-center gap-1 transition-colors">
                        {copied ? <Check size={14} className="text-green-400" /> : <span className="flex items-center gap-1"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg> Copy raw text</span>}
                    </button>
                </div>
                <SyntaxHighlighter
                    {...props}
                    style={vscDarkPlus}
                    language={match[1]}
                    PreTag="div"
                    customStyle={{ margin: 0, padding: '1rem', background: 'transparent' }}
                >
                    {codeString.replace(/\n$/, '')}
                </SyntaxHighlighter>
            </div>
        );
    }

    return (
        <code {...props} className="bg-surface px-1.5 py-0.5 rounded-md text-sm font-mono text-primary">
            {children}
        </code>
    );
};

// Componente para renderizar imagens inline no chat (vindas do comando 'imagine')
const InlineImage = ({ imageData }) => {
    const [loaded, setLoaded] = useState(false);

    return (
        <div className="my-4 rounded-xl overflow-hidden border border-border bg-surface max-w-lg">
            <div className="relative group">
                <img
                    src={imageData.base64 || `${API_URL}${imageData.url}`}
                    alt={imageData.prompt || 'Generated image'}
                    className={`w-full object-contain transition-opacity duration-500 ${loaded ? 'opacity-100' : 'opacity-0'}`}
                    onLoad={() => setLoaded(true)}
                />
                {!loaded && (
                    <div className="absolute inset-0 flex items-center justify-center">
                        <Loader2 size={24} className="animate-spin text-secondary" />
                    </div>
                )}
            </div>
            <div className="p-3 flex items-center justify-between border-t border-border">
                <span className="text-xs text-secondary truncate flex-1 mr-2">
                    <ImagePlus size={12} className="inline mr-1" />
                    {imageData.prompt || 'Generated image'}
                </span>
                {(imageData.base64 || imageData.url) && (
                    <a
                        href={imageData.base64 || `${API_URL}${imageData.url}`}
                        download={`imagine_${Date.now()}.png`}
                        className="text-secondary hover:text-primary transition-colors"
                        title="Download"
                    >
                        <Download size={14} />
                    </a>
                )}
            </div>
        </div>
    );
};

// Um componente sub-renderizador para lidar com a tag <think> e imagens inline
const MessageContent = ({ content, isGenerating }) => {
    const [isThinkOpen, setIsThinkOpen] = useState(true);

    // Parse rudimentary para separar <think> do resto do texto
    const thinkMatch = content.match(/<think>([\s\S]*?)(?:<\/think>|$)/);
    const hasThink = !!thinkMatch;
    let thinkContent = hasThink ? thinkMatch[1].trim() : '';
    let mainContent = content.replace(/<think>[\s\S]*?(?:<\/think>|$)/, '').trim();

    const isCurrentlyThinking = hasThink && isGenerating && !content.includes('</think>');

    // Extrai blocos [IMG_DATA]...[/IMG_DATA] do conteúdo
    const imgDataRegex = /\[IMG_DATA\]([\s\S]*?)\[\/IMG_DATA\]/g;
    const imageBlocks = [];
    let textWithoutImages = mainContent;
    let match;

    while ((match = imgDataRegex.exec(mainContent)) !== null) {
        try {
            const imgData = JSON.parse(match[1]);
            imageBlocks.push(imgData);
        } catch {
            // Ignore malformed image data
        }
    }
    textWithoutImages = mainContent.replace(imgDataRegex, '').trim();

    return (
        <div className="flex flex-col gap-2 w-full">
            {hasThink && (
                <div className="mb-2">
                    <button
                        onClick={() => setIsThinkOpen(!isThinkOpen)}
                        className="flex items-center gap-2 text-xs font-semibold text-secondary hover:text-white transition-colors cursor-pointer select-none"
                    >
                        {isThinkOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        {isCurrentlyThinking ? 'Thinking...' : 'Thought process'}
                    </button>

                    {isThinkOpen && (
                        <div className="mt-2 pl-4 border-l-2 border-border text-secondary text-sm font-mono whitespace-pre-wrap opacity-80 max-h-[400px] overflow-y-auto scrollbar-hide">
                            {thinkContent}
                            {isCurrentlyThinking && <span className="animate-pulse ml-1">▋</span>}
                        </div>
                    )}
                </div>
            )}

            {textWithoutImages.length > 0 && (
                <ErrorBoundary>
                    <div className="prose prose-invert max-w-none prose-p:leading-relaxed prose-pre:p-0 prose-pre:bg-transparent">
                        <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={{ code: CodeBlock }}
                        >
                            {textWithoutImages}
                        </ReactMarkdown>
                    </div>
                </ErrorBoundary>
            )}

            {/* Renderiza imagens inline */}
            {imageBlocks.map((imgData, idx) => (
                <InlineImage key={idx} imageData={imgData} />
            ))}

            {/* Show cursor if generating but no main content parsed yet */}
            {!hasThink && !mainContent && isGenerating && (
                <div className="flex space-x-1 items-center h-4 mt-2">
                    <span className="w-2 h-4 bg-primary animate-pulse"></span>
                </div>
            )}

            {/* Support trailing cursor after main content */}
            {mainContent && !isCurrentlyThinking && isGenerating && (
                <span className="inline-block w-2 h-4 bg-primary animate-pulse ml-1 align-middle"></span>
            )}
        </div>
    );
};


const ChatInterface = ({ model, systemPrompt }) => {
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [isGenerating, setIsGenerating] = useState(false);
    const scrollRef = useRef(null);

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [messages]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!input.trim() || isGenerating) return;

        const userMessage = { role: 'user', content: input };
        setMessages(prev => [...prev, userMessage]);
        setInput('');
        setIsGenerating(true);

        setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

        try {
            const payloadMessages = [
                { role: 'system', content: systemPrompt },
                ...messages.filter(m => m.content),
                userMessage
            ];

            const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:8000'}/api/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ model: model, messages: payloadMessages })
            });

            if (!response.ok) throw new Error('Falha na resposta da rede');

            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                const lines = chunk.split('\n\n');

                for (const line of lines) {
                    if (line.startsWith('data: ')) {
                        const data = line.replace('data: ', '');
                        if (data === '[DONE]') break;
                        if (data.startsWith('{"error":')) {
                            console.error("API Error", data);
                            break;
                        }

                        try {
                            const parsedData = JSON.parse(data);
                            // Se content is fully empty or parsing failed in stream, we should skip
                            if (parsedData === undefined || parsedData === null) continue;

                            setMessages(prev => {
                                const newMessages = [...prev];
                                const lastIdx = newMessages.length - 1;
                                newMessages[lastIdx] = {
                                    ...newMessages[lastIdx],
                                    content: newMessages[lastIdx].content + parsedData
                                };
                                return newMessages;
                            });
                        } catch (e) {
                            // Fallback if parsing fails for some reason
                            setMessages(prev => {
                                const newMessages = [...prev];
                                const lastIdx = newMessages.length - 1;
                                newMessages[lastIdx] = {
                                    ...newMessages[lastIdx],
                                    content: newMessages[lastIdx].content + data.replace(/^"|"$/g, '').replace(/\\n/g, '\n')
                                };
                                return newMessages;
                            });
                        }
                    }
                }
            }
        } catch (error) {
            setMessages(prev => {
                const newMessages = [...prev];
                newMessages[newMessages.length - 1] = { role: 'assistant', content: '❌ Error connecting to backend.' };
                return newMessages;
            });
        } finally {
            setIsGenerating(false);
        }
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSubmit(e);
        }
    };

    return (
        <div className="flex flex-col h-full bg-background absolute inset-0 text-primary">
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 md:px-24 pt-8 pb-32 scrollbar-hide scroll-smooth">
                {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center space-y-4">
                        {/* Logo Placeholder like Grok */}
                        <div className="w-16 h-16 rounded-xl border border-border flex items-center justify-center mb-4">
                            <span className="text-3xl font-bold">/</span>
                        </div>
                        <h2 className="text-2xl font-bold tracking-tight">How can I help?</h2>
                    </div>
                ) : (
                    <div className="max-w-3xl mx-auto flex flex-col gap-8 pb-20">
                        {messages.map((m, i) => (
                            <div key={i} className={`flex gap-4 w-full`}>
                                {m.role === 'assistant' ? (
                                    <div className="w-8 h-8 rounded-full border border-border flex items-center justify-center shrink-0 mt-1">
                                        <span className="text-sm font-bold">/</span>
                                    </div>
                                ) : (
                                    <div className="w-8 h-8 rounded-full bg-surface border border-border flex items-center justify-center shrink-0 mt-1">
                                        <span className="text-sm">U</span>
                                    </div>
                                )}

                                <div className={`flex-1 overflow-hidden pt-1.5`}>
                                    {m.role === 'user' ? (
                                        <p className="whitespace-pre-wrap font-sans break-words text-md tracking-wide">
                                            {m.content}
                                        </p>
                                    ) : (
                                        <MessageContent
                                            content={m.content}
                                            isGenerating={isGenerating && i === messages.length - 1}
                                        />
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div className="absolute bottom-0 w-full bg-gradient-to-t from-background via-background/90 to-transparent pt-10 pb-6 px-4 md:px-24 z-20">
                <div className="max-w-3xl mx-auto relative group">
                    <form
                        onSubmit={handleSubmit}
                        className="relative flex flex-col bg-surface border border-border focus-within:border-secondary rounded-2xl transition-all duration-200 overflow-hidden"
                    >
                        <textarea
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={handleKeyDown}
                            placeholder="Ask anything..."
                            className="w-full bg-transparent text-primary px-4 py-4 outline-none resize-none max-h-[40vh] min-h-[56px] placeholder-secondary scrollbar-hide text-md"
                            rows={1}
                        />
                        <div className="px-3 pb-2 self-end flex items-center justify-between w-full">
                            <div className="flex gap-2 text-secondary">
                                {/* Grok has tiny tool buttons here we could mock */}
                                <button type="button" className="p-1.5 hover:bg-border rounded-lg transition-colors"><Sparkles size={16} /></button>
                            </div>
                            <button
                                type="submit"
                                disabled={!input.trim() || isGenerating}
                                className="p-2 bg-primary text-background rounded-full disabled:opacity-30 disabled:bg-border disabled:text-secondary transition-all"
                            >
                                {isGenerating ? (
                                    <Loader2 size={16} className="animate-spin" />
                                ) : (
                                    <Send size={16} className="-ml-0.5 mt-0.5" />
                                )}
                            </button>
                        </div>
                    </form>
                    <div className="text-center mt-3">
                        <span className="text-[11px] text-secondary font-medium">
                            Grok clone running locally. Outputs can be inaccurate.
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ChatInterface;
