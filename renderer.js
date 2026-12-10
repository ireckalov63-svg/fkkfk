const conversation = document.getElementById('conversation');
const welcome = document.getElementById('welcome');
const messagesElement = document.getElementById('messages');
const promptInput = document.getElementById('prompt');
const fileInput = document.getElementById('file-input');
const attachmentList = document.getElementById('attachment-list');
const sendButton = document.getElementById('send-button');
const typing = document.getElementById('typing');
const settingsDialog = document.getElementById('settings-dialog');
const settingsError = document.getElementById('settings-error');
const attachments = [];
const messages = [];
const supportedTextExtensions = new Set([
  '.txt', '.md', '.json', '.csv', '.js', '.ts', '.tsx', '.py', '.html',
  '.css', '.xml', '.yaml', '.yml', '.log', '.sql', '.sh', '.ps1'
]);
let mediaRecorder;
let recordingChunks = [];
let recordingStartedAt = 0;
let recordingTimer;
let toastTimer;

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), 3600);
}

function openSettings() {
  settingsError.classList.add('hidden');
  settingsDialog.showModal();
}

function updateAttachmentList() {
  attachmentList.replaceChildren();
  attachmentList.classList.toggle('hidden', attachments.length === 0);
  attachments.forEach((file, index) => {
    const item = document.createElement('div');
    item.className = 'attachment-item';
    if (file.data) {
      const image = document.createElement('img');
      image.src = file.data;
      image.alt = '';
      item.append(image);
    }
    const name = document.createElement('span');
    name.textContent = file.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'attachment-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Удалить ${file.name}`);
    remove.addEventListener('click', () => {
      attachments.splice(index, 1);
      updateAttachmentList();
    });
    item.append(name, remove);
    attachmentList.append(item);
  });
}

function addMessage(message) {
  const wrapper = document.createElement('article');
  wrapper.className = `message ${message.role}`;
  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = message.role === 'user' ? 'Я' : '✳';
  const body = document.createElement('div');
  body.className = 'message-body';
  const role = document.createElement('div');
  role.className = 'message-role';
  role.textContent = message.role === 'user' ? 'Вы' : 'Ассистент';
  const text = document.createElement('div');
  text.className = 'message-text';
  text.textContent = message.text;
  body.append(role, text);

  if (message.files && message.files.length) {
    const fileRow = document.createElement('div');
    fileRow.className = 'message-attachments';
    message.files.forEach((file) => {
      if (file.data) {
        const image = document.createElement('img');
        image.src = file.data;
        image.alt = file.name;
        fileRow.append(image);
      } else {
        const chip = document.createElement('span');
        chip.className = 'file-chip';
        chip.textContent = file.name;
        fileRow.append(chip);
      }
    });
    body.append(fileRow);
  }

  wrapper.append(avatar, body);
  messagesElement.append(wrapper);
  conversation.scrollTop = conversation.scrollHeight;
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`Не удалось прочитать файл «${file.name}».`));
    reader.readAsDataURL(file);
  });
}

fileInput.addEventListener('change', async () => {
  for (const file of fileInput.files) {
    if (file.size > 2 * 1024 * 1024) {
      showToast(`Файл «${file.name}» больше 2 МБ — пропущен.`);
      continue;
    }
    try {
      if (file.type.startsWith('image/')) {
        if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
          showToast(`Формат изображения «${file.name}» не поддерживается.`);
          continue;
        }
        attachments.push({ name: file.name, type: file.type, data: await readAsDataUrl(file), text: '' });
      } else {
        const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
        if (!supportedTextExtensions.has(extension)) {
          showToast(`Формат файла «${file.name}» не поддерживается.`);
          continue;
        }
        const text = await file.text();
        attachments.push({ name: file.name, type: file.type, text });
      }
    } catch (error) {
      showToast(error.message);
    }
  }
  updateAttachmentList();
  fileInput.value = '';
});

document.getElementById('attach-button').addEventListener('click', () => fileInput.click());
document.getElementById('settings-open').addEventListener('click', openSettings);
document.getElementById('settings-close').addEventListener('click', () => settingsDialog.close());
document.getElementById('new-chat').addEventListener('click', () => {
  messages.splice(0, messages.length);
  messagesElement.replaceChildren();
  welcome.classList.remove('hidden');
  attachments.splice(0, attachments.length);
  updateAttachmentList();
  promptInput.focus();
});

document.getElementById('settings-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  settingsError.classList.add('hidden');
  try {
    await window.clearChat.saveSettings({
      apiKey: document.getElementById('api-key').value,
      model: document.getElementById('model').value.trim()
    });
    document.getElementById('api-key').value = '';
    document.getElementById('model-label').textContent = document.getElementById('model').value.trim();
    settingsDialog.close();
    showToast('Настройки сохранены на этом устройстве.');
  } catch (error) {
    settingsError.textContent = error.message;
    settingsError.classList.remove('hidden');
  }
});

document.querySelectorAll('.suggestion').forEach((button) => {
  button.addEventListener('click', () => {
    promptInput.value = button.dataset.prompt;
    promptInput.focus();
    promptInput.dispatchEvent(new Event('input'));
  });
});

document.getElementById('composer').addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = promptInput.value.trim();
  if ((!text && attachments.length === 0) || sendButton.disabled) return;

  const files = attachments.splice(0, attachments.length);
  const userMessage = {
    role: 'user',
    text: text || 'Проанализируй приложенные файлы.',
    files
  };
  const aiMessage = {
    role: 'user',
    text: [
      userMessage.text,
      ...files.filter((file) => file.text).map((file) => `\n\nСодержимое файла «${file.name}»:\n${file.text}`)
    ].join(''),
    images: files.filter((file) => file.data).map((file) => file.data)
  };

  welcome.classList.add('hidden');
  messages.push(aiMessage);
  addMessage(userMessage);
  promptInput.value = '';
  promptInput.style.height = '34px';
  updateAttachmentList();
  sendButton.disabled = true;
  typing.classList.remove('hidden');
  conversation.scrollTop = conversation.scrollHeight;

  try {
    const answer = await window.clearChat.sendMessages(messages);
    messages.push({ role: 'assistant', text: answer, images: [] });
    addMessage({ role: 'assistant', text: answer });
  } catch (error) {
    messages.pop();
    messages.push(aiMessage);
    addMessage({ role: 'assistant', text: `Не удалось получить ответ: ${error.message}` });
  } finally {
    typing.classList.add('hidden');
    sendButton.disabled = false;
    promptInput.focus();
  }
});

promptInput.addEventListener('input', () => {
  promptInput.style.height = '34px';
  promptInput.style.height = `${Math.min(promptInput.scrollHeight, 140)}px`;
});
promptInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    document.getElementById('composer').requestSubmit();
  }
});

document.getElementById('record-button').addEventListener('click', async () => {
  const button = document.getElementById('record-button');
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop();
    return;
  }
  if (!document.getElementById('consent-check').checked) {
    showToast('Перед записью подтвердите, что участники уведомлены и согласны.');
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast('Доступ к микрофону недоступен.');
    return;
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordingChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.addEventListener('dataavailable', (event) => {
      if (event.data.size) recordingChunks.push(event.data);
    });
    mediaRecorder.addEventListener('stop', () => {
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(recordingChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `clear-chat-recording-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      button.textContent = 'Начать запись';
      button.classList.remove('active');
      document.getElementById('recording-status').classList.add('hidden');
      document.getElementById('consent-check').disabled = false;
      clearInterval(recordingTimer);
      showToast('Запись сохранена в папку загрузок.');
    }, { once: true });
    mediaRecorder.start();
    recordingStartedAt = Date.now();
    document.getElementById('consent-check').disabled = true;
    document.getElementById('recording-status').classList.remove('hidden');
    button.textContent = 'Остановить запись';
    button.classList.add('active');
    recordingTimer = setInterval(() => {
      const seconds = Math.floor((Date.now() - recordingStartedAt) / 1000);
      document.getElementById('recording-time').textContent =
        `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    }, 500);
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    showToast(`Не удалось включить микрофон: ${error.message}`);
  }
});

document.getElementById('record-open').addEventListener('click', () => {
  settingsDialog.close();
  document.querySelector('.recorder').scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('consent-check').focus();
});

window.clearChat.getSettings().then(({ hasApiKey, model }) => {
  document.getElementById('model-label').textContent = hasApiKey ? model : 'Нажмите, чтобы подключить ИИ';
  document.getElementById('model').value = model;
  if (!hasApiKey) setTimeout(openSettings, 250);
}).catch((error) => showToast(`Не удалось загрузить настройки: ${error.message}`));
