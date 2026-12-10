const { app, BrowserWindow, ipcMain, session, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const keyPath = () => path.join(app.getPath('userData'), 'api-key.bin');
const modelPath = () => path.join(app.getPath('userData'), 'model.txt');

function readApiKey() {
  if (!safeStorage.isEncryptionAvailable() || !fs.existsSync(keyPath())) {
    return '';
  }

  return safeStorage.decryptString(fs.readFileSync(keyPath()));
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 720,
    minHeight: 560,
    backgroundColor: '#11131a',
    title: 'Clear Chat',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== pathToFileURL(path.join(__dirname, 'index.html')).href) {
      event.preventDefault();
    }
  });
  window.loadFile('index.html');
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const mediaTypes = details?.mediaTypes || [];
    const audioOnly = permission === 'media' &&
      mediaTypes.includes('audio') &&
      !mediaTypes.includes('video');
    callback(audioOnly);
  });

  ipcMain.handle('settings:status', () => ({
    hasApiKey: Boolean(readApiKey()),
    model: fs.existsSync(modelPath())
      ? fs.readFileSync(modelPath(), 'utf8').trim()
      : 'gpt-4.1-mini'
  }));

  ipcMain.handle('settings:save', (_event, { apiKey, model }) => {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Безопасное хранилище недоступно в этой системе.');
    }
    if (typeof apiKey !== 'string' || apiKey.length > 512) {
      throw new Error('Введите корректный API-ключ.');
    }
    if (typeof model !== 'string' || !/^[A-Za-z0-9._:-]{1,80}$/.test(model)) {
      throw new Error('Укажите допустимое имя модели.');
    }

    if (apiKey.trim()) {
      fs.writeFileSync(keyPath(), safeStorage.encryptString(apiKey.trim()));
    } else if (!readApiKey()) {
      throw new Error('Введите API-ключ для первого подключения.');
    }
    fs.writeFileSync(modelPath(), model);
    return { saved: true };
  });

  ipcMain.handle('chat:send', async (_event, messages) => {
    const apiKey = readApiKey();
    if (!apiKey) {
      throw new Error('Сначала укажите API-ключ в настройках.');
    }
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 40) {
      throw new Error('Не удалось подготовить историю чата.');
    }

    const model = fs.existsSync(modelPath())
      ? fs.readFileSync(modelPath(), 'utf8').trim()
      : 'gpt-4.1-mini';

    const input = messages.map((message) => {
      if (!message || !['user', 'assistant'].includes(message.role)) {
        throw new Error('В истории чата обнаружено некорректное сообщение.');
      }

      if (message.role === 'assistant') {
        return { role: 'assistant', content: String(message.text || '').slice(0, 20000) };
      }

      const content = [{ type: 'input_text', text: String(message.text || '').slice(0, 30000) }];
      for (const image of (Array.isArray(message.images) ? message.images : []).slice(0, 6)) {
        if (
          typeof image !== 'string' ||
          image.length > 8_000_000 ||
          !/^data:image\/(png|jpeg|webp|gif);base64,/.test(image)
        ) {
          throw new Error('Изображение не поддерживается или слишком большое.');
        }
        content.push({ type: 'input_image', image_url: image });
      }
      return { role: 'user', content };
    });

    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        instructions: 'Отвечай ясно и точно на языке пользователя. Если не уверен, обозначь неопределённость.',
        input
      })
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result.error?.message || `Ошибка ИИ-сервиса (${response.status}).`);
    }

    const answer = result.output_text;
    if (typeof answer !== 'string' || answer.trim().length === 0) {
      throw new Error('ИИ-сервис вернул пустой ответ.');
    }
    return answer;
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
