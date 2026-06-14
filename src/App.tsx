import React, { useState, useRef, useEffect, ChangeEvent } from 'react';
import { Settings, PenTool, BookOpen, Layers, Check, Copy, RefreshCw, Loader2, Play, FileUp, FolderPlus, Globe, X, FileText } from 'lucide-react';
import Markdown from 'react-markdown';
import { Chapter, WRITING_STYLES } from './types';
import { cn } from './lib/utils';

export default function App() {
  const [worldBuilding, setWorldBuilding] = useState('');
  const [outline, setOutline] = useState('');
  const [style, setStyle] = useState(WRITING_STYLES[0]);
  const [customStyle, setCustomStyle] = useState('');
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [partialChapter, setPartialChapter] = useState('');
  const [copiedChapter, setCopiedChapter] = useState<number | null>(null);
  
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [enableSearch, setEnableSearch] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  const readFileAsBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        const base64 = result.split(',')[1];
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      setSelectedFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
    }
  };

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const [provider, setProvider] = useState<'gemini' | 'ollama'>('gemini');
  const [ollamaUrl, setOllamaUrl] = useState('http://localhost:11434');
  const [ollamaModel, setOllamaModel] = useState('llama3');
  const [isPulling, setIsPulling] = useState(false);
  const [pullStatus, setPullStatus] = useState('');

  const handlePullModel = async () => {
    if (!ollamaUrl || !ollamaModel) return;
    setIsPulling(true);
    setPullStatus('Initiating pull...');
    try {
      const response = await fetch('/api/pull-model', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ url: ollamaUrl, model: ollamaModel })
      });
      if (!response.body) throw new Error("No response body");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let done = false;
      while(!done) {
        const {value, done: doneReading} = await reader.read();
        done = doneReading;
        if (value) {
           const text = decoder.decode(value);
           const lines = text.split('\n\n');
           for(const line of lines) {
             if (line.startsWith('data: ')) {
               try {
                 const data = JSON.parse(line.substring(6));
                 if (data.status) {
                    if (data.status !== 'success') {
                       setPullStatus(`${data.status} ${data.completed ? `(${Math.round(data.completed/data.total*100)}%)` : ''}`);
                    } else {
                       setPullStatus('Model ready!');
                       done = true;
                       break;
                    }
                 }
                 if (data.error) throw new Error(data.error);
               }catch(e) {}
             }
           }
        }
      }
    } catch(err: any) {
      setPullStatus('Error: ' + err.message);
    } finally {
      setIsPulling(false);
      setTimeout(() => setPullStatus(''), 5000);
    }
  }

  const handleGenerateNext = async () => {
    setIsGenerating(true);
    setPartialChapter('');
    const currentChapterNumber = chapters.length + 1;

    try {
      const filesPayload = await Promise.all(
        selectedFiles.map(async (file) => ({
          mimeType: file.type || 'text/plain',
          data: await readFileAsBase64(file),
        }))
      );

      const response = await fetch('/api/generate-chapter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          worldBuilding,
          outline,
          style,
          customStyle,
          previousChapters: chapters,
          currentChapterNumber,
          files: filesPayload,
          enableSearch,
          provider,
          ollamaUrl,
          ollamaModel,
        }),
      });

      if (!response.body) throw new Error("No response body");

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let done = false;
      let textBuffer = '';

      while (!done) {
        const { value, done: doneReading } = await reader.read();
        done = doneReading;
        const chunkValue = decoder.decode(value, { stream: true });
        
        // Parse SSE
        const lines = chunkValue.split('\\n\\n');
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const dataStr = line.substring(6);
            if (dataStr === '[DONE]') {
              done = true;
              break;
            }
            try {
              const data = JSON.parse(dataStr);
              if (data.error) {
                throw new Error(data.error);
              }
              if (data.text) {
                textBuffer += data.text;
                setPartialChapter(textBuffer);
              }
            } catch (err) {
              console.error("SSE parse error", err);
            }
          }
        }
      }

      setChapters((prev) => [
        ...prev,
        { number: currentChapterNumber, content: textBuffer.trim() },
      ]);
    } catch (error) {
      console.error(error);
      alert('Failed to generate chapter. Check console for details.');
    } finally {
      setIsGenerating(false);
      setPartialChapter('');
    }
  };

  const copyToClipboard = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedChapter(index);
    setTimeout(() => setCopiedChapter(null), 2000);
  };

  useEffect(() => {
    if (isGenerating && bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [partialChapter, isGenerating]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row text-slate-900 font-sans">
      {/* Sidebar - Context Configuration */}
      <aside className="w-full md:w-96 border-r border-slate-200 bg-white shadow-sm shrink-0 flex flex-col h-screen overflow-y-auto">
        <div className="p-6 border-b border-slate-100 flex items-center space-x-3 bg-slate-50 relative z-10">
          <BookOpen className="w-6 h-6 text-slate-700" />
          <div>
            <h1 className="font-semibold text-lg tracking-tight text-slate-800">Novel Builder</h1>
            <p className="text-xs text-slate-500 font-medium">AI-powered Drafting Studio</p>
          </div>
        </div>

        <div className="p-6 space-y-8 pb-32">
          {/* Provider Settings */}
          <div className="space-y-3 bg-slate-100 p-4 rounded-xl border border-slate-200">
            <label className="flex items-center space-x-2 text-sm font-semibold text-slate-800">
              <Settings className="w-4 h-4 text-slate-600" />
              <span>LLM Provider</span>
            </label>
            <div className="flex space-x-2">
              <button
                onClick={() => setProvider('gemini')}
                className={cn('flex-1 py-1.5 px-3 rounded-md text-sm font-medium transition-colors border', provider === 'gemini' ? 'bg-white border-slate-300 shadow-sm text-slate-900' : 'bg-transparent border-transparent text-slate-500 hover:bg-slate-200')}
              >
                Gemini
              </button>
              <button
                onClick={() => setProvider('ollama')}
                className={cn('flex-1 py-1.5 px-3 rounded-md text-sm font-medium transition-colors border', provider === 'ollama' ? 'bg-white border-slate-300 shadow-sm text-slate-900' : 'bg-transparent border-transparent text-slate-500 hover:bg-slate-200')}
              >
                Ollama (Local)
              </button>
            </div>
            {provider === 'ollama' && (
              <div className="space-y-3 mt-3 pt-3 border-t border-slate-200">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Ollama URL</label>
                  <input
                    type="text"
                    value={ollamaUrl}
                    onChange={(e) => setOllamaUrl(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-md text-xs focus:ring-2 focus:ring-slate-400 focus:outline-none"
                    placeholder="http://localhost:11434"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Model Name</label>
                  <input
                    type="text"
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-md text-xs focus:ring-2 focus:ring-slate-400 focus:outline-none"
                    placeholder="llama3"
                  />
                </div>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={handlePullModel}
                    disabled={isPulling}
                    className="flex-1 flex justify-center items-center space-x-1 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:bg-slate-400 text-white rounded-md text-xs font-medium transition-colors"
                  >
                    {isPulling ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                    <span>{isPulling ? 'Pulling...' : 'Link & Pull Model'}</span>
                  </button>
                </div>
                {pullStatus && (
                  <p className="text-xs font-medium text-emerald-600 text-center">{pullStatus}</p>
                )}
              </div>
            )}
          </div>

          {/* World Building Input */}
          <div className="space-y-3">
            <label className="flex items-center justify-between text-sm font-semibold text-slate-700">
              <div className="flex items-center space-x-2">
                <Layers className="w-4 h-4 text-emerald-600" />
                <span>World Building & Setting</span>
              </div>
              <label className="flex items-center space-x-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 cursor-pointer px-2 py-1 rounded transition-colors text-slate-700">
                <Globe className="w-3 h-3 text-blue-500" />
                <span>Internet Search</span>
                <input 
                  type="checkbox" 
                  checked={enableSearch} 
                  onChange={(e) => setEnableSearch(e.target.checked)} 
                  className="ml-1 accent-emerald-600"
                />
              </label>
            </label>
            <p className="text-xs text-slate-500">Describe your universe, lore, rules, and core character backgrounds here. You can paste raw text or attach files.</p>
            <textarea
              className="w-full h-32 px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 resize-none"
              placeholder="e.g. A cyberpunk city in 2142 where memories are traded as currency..."
              value={worldBuilding}
              onChange={(e) => setWorldBuilding(e.target.value)}
            />
            
            {/* File Uploads */}
            <div className="flex items-center space-x-2">
              <label className="flex-1 flex items-center justify-center space-x-2 bg-white border border-slate-200 hover:border-slate-300 text-slate-600 px-3 py-2 rounded-md cursor-pointer transition-colors text-xs font-medium">
                <FileUp className="w-4 h-4" />
                <span>Attach File</span>
                <input type="file" multiple className="hidden" onChange={handleFileChange} />
              </label>
              
              <label className="flex-1 flex items-center justify-center space-x-2 bg-white border border-slate-200 hover:border-slate-300 text-slate-600 px-3 py-2 rounded-md cursor-pointer transition-colors text-xs font-medium">
                <FolderPlus className="w-4 h-4" />
                <span>Attach Folder</span>
                <input type="file" webkitdirectory="" directory="" multiple className="hidden" onChange={handleFileChange} />
              </label>
            </div>
            
            {/* File List */}
            {selectedFiles.length > 0 && (
              <div className="bg-slate-50 rounded border border-slate-200 p-2 max-h-32 overflow-y-auto space-y-1">
                {selectedFiles.map((f, i) => (
                  <div key={i} className="flex items-center justify-between bg-white px-2 py-1.5 rounded border border-slate-100 text-xs">
                    <div className="flex items-center space-x-2 truncate">
                      <FileText className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="truncate text-slate-600">{f.name}</span>
                    </div>
                    <button onClick={() => removeFile(i)} className="p-0.5 text-slate-400 hover:text-red-500 rounded-full hover:bg-red-50 transition-colors">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Outline Input */}
          <div className="space-y-3">
            <label className="flex items-center space-x-2 text-sm font-semibold text-slate-700">
              <RefreshCw className="w-4 h-4 text-blue-600" />
              <span>Chapter Layout / Outline</span>
            </label>
            <p className="text-xs text-slate-500">Provide an optional step-by-step outline for the plot.</p>
            <textarea
              className="w-full h-32 px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-none"
              placeholder="e.g. Chapter 1: The protagonist finds a strange artifact. Chapter 2: They are chased..."
              value={outline}
              onChange={(e) => setOutline(e.target.value)}
            />
          </div>

          {/* Writing Style Input */}
          <div className="space-y-3">
            <label className="flex items-center space-x-2 text-sm font-semibold text-slate-700">
              <PenTool className="w-4 h-4 text-violet-600" />
              <span>Writing Style & Tone</span>
            </label>
            <p className="text-xs text-slate-500">Select how the prose should feel to the reader.</p>
            <select
              className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 appearance-none bg-white font-medium"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
            >
              {WRITING_STYLES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            {style === 'Custom' && (
              <textarea
                className="w-full h-24 px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 resize-none mt-2"
                placeholder="Describe your custom style (e.g., 'Like Hemingway, punchy and direct')."
                value={customStyle}
                onChange={(e) => setCustomStyle(e.target.value)}
              />
            )}
          </div>
        </div>
      </aside>

      {/* Main Content - Workspace */}
      <main className="flex-1 flex flex-col h-screen max-w-4xl mx-auto shadow-xl bg-white border-x border-slate-200 relative">
        <header className="px-8 py-5 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-sm z-10">
          <h2 className="text-xl font-bold text-slate-800 font-serif">Original Draft</h2>
          <span className="text-sm font-medium px-3 py-1 bg-slate-100 text-slate-600 rounded-full">
            {chapters.length} {chapters.length === 1 ? 'Chapter' : 'Chapters'}
          </span>
        </header>
        
        <div className="flex-1 overflow-y-auto px-8 py-10 space-y-12 pb-32">
          {chapters.length === 0 && !isGenerating && (
            <div className="h-full flex flex-col items-center justify-center space-y-6 opacity-60">
              <div className="w-24 h-24 rounded-full bg-slate-50 border-2 border-dashed border-slate-200 flex items-center justify-center">
                <Settings className="w-8 h-8 text-slate-400" />
              </div>
              <p className="text-slate-500 text-center max-w-sm">Configure your world and outline on the left, then generate your first chapter to begin drafting.</p>
            </div>
          )}

          {chapters.map((chapter, i) => (
            <article key={i} className="group relative">
              <div className="flex items-center justify-between mb-8">
                <h3 className="text-2xl font-bold font-serif text-slate-900 border-b-2 border-slate-100 pb-2 inline-block">
                  Chapter {chapter.number}
                </h3>
                <button
                  onClick={() => copyToClipboard(chapter.content, i)}
                  className="p-2 rounded-md hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition"
                  title="Copy Chapter"
                >
                  {copiedChapter === i ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <div className="prose prose-slate prose-lg font-serif max-w-none text-slate-800 leading-relaxed">
                <Markdown>{chapter.content}</Markdown>
              </div>
            </article>
          ))}

          {isGenerating && (
            <article className="relative animate-pulse">
              <div className="flex items-center justify-between mb-8">
                <h3 className="text-2xl font-bold font-serif text-slate-900 border-b-2 border-slate-100 pb-2 inline-block flex items-center space-x-3">
                  <span>Chapter {chapters.length + 1}</span>
                  <Loader2 className="w-5 h-5 animate-spin text-slate-300" />
                </h3>
              </div>
              <div className="prose prose-slate prose-lg font-serif max-w-none text-slate-800 leading-relaxed">
                <Markdown>{partialChapter}</Markdown>
              </div>
            </article>
          )}

          <div ref={bottomRef} className="h-4" />
        </div>

        {/* Action Bottom Bar */}
        <div className="absolute bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-white via-white to-transparent">
          <button
            onClick={handleGenerateNext}
            disabled={isGenerating || (!worldBuilding && !outline && chapters.length === 0 && selectedFiles.length === 0 && !enableSearch)}
            className="w-full py-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white rounded-xl shadow-lg hover:shadow-xl transition-all flex items-center justify-center space-x-2 font-medium"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Writing Chapter {chapters.length + 1}...</span>
              </>
            ) : (
              <>
                <Play className="w-5 h-5" />
                <span>{chapters.length === 0 ? 'Generate First Chapter' : `Generate Chapter ${chapters.length + 1}`}</span>
              </>
            )}
          </button>
        </div>
      </main>
    </div>
  );
}
