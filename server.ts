import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '100mb' }));

  app.post('/api/pull-model', async (req, res) => {
    const { url, model } = req.body;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    try {
      const response = await fetch(`${url}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: model }),
      });

      if (!response.body) {
        throw new Error('No response from Ollama API');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let doneReading = false;

      while (!doneReading) {
        const { value, done } = await reader.read();
        doneReading = done;
        if (value) {
          const chunkStr = decoder.decode(value, { stream: true });
          const lines = chunkStr.split('\n').filter(l => l.trim() !== '');
          for (const line of lines) {
             res.write(`data: ${line}\n\n`);
          }
        }
      }
      res.write('data: {"status":"success"}\n\n');
      res.end();
    } catch (error: any) {
      console.error('Pull Error:', error);
      res.write(`data: ${JSON.stringify({ error: error?.message || 'Failed to pull' })}\n\n`);
      res.end();
    }
  });

  app.post('/api/generate-chapter', async (req, res) => {
    const { worldBuilding, outline, style, customStyle, previousChapters, currentChapterNumber, files, enableSearch, provider, ollamaUrl, ollamaModel } = req.body;
    
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    try {
      const styleInstruction = style === 'Custom' ? customStyle : style;
      
      let promptText = `You are an expert novelist. Your task is to write Chapter ${currentChapterNumber} of a novel.
      
## WORLD BUILDING SETTING
${worldBuilding || 'None provided.'}
${files && files.length > 0 ? '(Additional setting details provided in attached files).' : ''}

## OVERALL NOVEL OUTLINE
${outline || 'None provided. Please construct the story organically.'}

## WRITING STYLE & TONE
${styleInstruction || 'Standard engaging novelistic prose.'}

## PREVIOUS CHAPTERS CONTEXT
${previousChapters.length > 0 
  ? previousChapters.map((c: any) => `Chapter ${c.number}: ${c.content.substring(0, 1000)}...`).join('\n') 
  : 'This is the very first chapter. Begin the story.'}

Please write Chapter ${currentChapterNumber} now. Focus on rich details, character development, and advancing the plot appropriately. 
Provide ONLY the text of the chapter. Do not include introductory conversational text like "Here is your chapter".`;

      if (provider === 'ollama') {
        if (files && files.length > 0) {
          promptText += '\n\n## ATTACHED DOCUMENTS CONTEXT\n';
          for (const file of files) {
            if (file.mimeType.startsWith('text/') || file.mimeType === 'application/json') {
              const decoded = Buffer.from(file.data, 'base64').toString('utf-8');
              promptText += `\n--- Document ---\n${decoded.substring(0, 10000)}\n`;
            } else {
               // Provide image data to models if supported
            }
          }
        }

        const messages = [
           { role: 'system', content: 'You are an expert, creative prose writer. Provide well-structured, engaging novel chapters.' },
           { role: 'user', content: promptText }
        ];

        const response = await fetch(`${ollamaUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: ollamaModel,
            messages,
            stream: true
          }),
        });

        if (!response.body) throw new Error('No response from Ollama API');

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let doneReading = false;

        while (!doneReading) {
          const { value, done } = await reader.read();
          doneReading = done;
          if (value) {
            const chunkValue = decoder.decode(value, { stream: true });
            const lines = chunkValue.split('\n').filter(l => l.trim() !== '');
            for (const line of lines) {
               try {
                 const data = JSON.parse(line);
                 if (data.message && data.message.content) {
                    res.write(`data: ${JSON.stringify({ text: data.message.content })}\n\n`);
                 }
                 if (data.error) {
                    res.write(`data: ${JSON.stringify({ error: data.error })}\n\n`);
                 }
               } catch(e) {}
            }
          }
        }
        res.write('data: [DONE]\n\n');
        res.end();
      } else {
        const requestParts: any[] = [];
        
        if (files && Array.isArray(files)) {
          for (const file of files) {
            requestParts.push({
              inlineData: {
                data: file.data,
                mimeType: file.mimeType
              }
            });
          }
        }
        
        requestParts.push({ text: promptText });

        const responseStream = await ai.models.generateContentStream({
          model: 'gemini-3.1-pro-preview',
          contents: [{ role: 'user', parts: requestParts }],
          config: {
            systemInstruction: 'You are an expert, creative prose writer. Provide well-structured, engaging novel chapters.',
            tools: enableSearch ? [{ googleSearch: {} }] : undefined,
          }
        });

        for await (const chunk of responseStream) {
          if (chunk.text) {
            res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
          }
        }
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (error: any) {
      console.error('Generation Error:', error);
      res.write(`data: ${JSON.stringify({ error: error?.message || 'Failed to generate chapter' })}\n\n`);
      res.end();
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
