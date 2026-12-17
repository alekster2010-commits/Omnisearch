// ИИ-ассистент: плавающая кнопка в правом нижнем углу + окно чата.
(function () {
    if (document.querySelector('.assistant')) return;

    const config = window.AI_CONFIG || {};
    const ENDPOINT = config.endpoint || 'https://openrouter.ai/api/v1/chat/completions';
    const MODEL = config.model || 'openrouter/free';
    const API_KEY = config.apiKey || '';
    const topic = (document.body.dataset.topic || '').trim();

    const SYSTEM_PROMPT_BASE =
        'Ты — ИИ-ассистент сайта OmniSearch' + (topic ? ', раздел «' + topic + '»' : '') + '. ' +
        'Отвечай по делу, понятным языком, со структурой и примерами. ' +
        'Оформляй ответ простым HTML: <p>, <ul>, <ol>, <li>, <strong>, <em>, <code>, <h3>. ' +
        'Не используй <html>, <body>, <script> и внешние стили. ' +
        'Если ниже есть контекст открытой страницы — опирайся на него: ' +
        'ссылайся на конкретные этапы программы и не предлагай то, что человек уже прошёл.';

    // Что сейчас открыто у пользователя: раздел, заголовок, этапы, текст.
    function pageContext() {
        const parts = [];
        const page = document.querySelector('.page');

        if (topic) parts.push('Раздел: ' + topic);

        if (page) {
            const title = page.querySelector('h1');
            if (title && title.textContent.trim()) {
                parts.push('Заголовок страницы: ' + title.textContent.trim());
            }

            const stages = Array.prototype.slice.call(page.querySelectorAll('.level h2'))
                .map(function (heading) { return heading.textContent.trim(); })
                .filter(Boolean);

            if (stages.length) {
                parts.push('Этапы программы:\n- ' + stages.join('\n- '));
            }
        }

        const content = document.getElementById('topic-content');
        if (content) {
            const text = content.textContent.replace(/\s+/g, ' ').trim();
            if (text) {
                parts.push('Содержание страницы (фрагмент):\n' + text.slice(0, 1400));
            }
        }

        return parts.join('\n\n');
    }

    function systemPrompt() {
        const context = pageContext();
        return SYSTEM_PROMPT_BASE +
            (context ? '\n\nКонтекст открытой страницы:\n' + context : '');
    }

    const ALLOWED = new Set([
        'P', 'BR', 'UL', 'OL', 'LI', 'H2', 'H3', 'H4',
        'STRONG', 'B', 'EM', 'I', 'CODE', 'PRE', 'BLOCKQUOTE', 'A', 'HR'
    ]);

    const ICON_CHAT = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
    const ICON_CLOSE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    const ICON_SEND = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';

    // --- Разметка виджета ---
    const root = document.createElement('div');
    root.className = 'assistant';
    root.dataset.open = 'false';
    root.innerHTML =
        '<div class="assistant__panel" id="assistant-panel" role="dialog" aria-label="ИИ-ассистент">' +
            '<div class="assistant__head">' +
                '<span class="assistant__title"></span>' +
                '<button type="button" class="assistant__close" aria-label="Закрыть">' + ICON_CLOSE + '</button>' +
            '</div>' +
            '<div class="assistant__messages" role="log" aria-live="polite"></div>' +
            '<form class="assistant__form">' +
                '<textarea class="assistant__input" rows="1" placeholder="Спросите что-нибудь…" aria-label="Ваш вопрос"></textarea>' +
                '<button type="submit" class="assistant__send" aria-label="Отправить">' + ICON_SEND + '</button>' +
            '</form>' +
        '</div>' +
        '<button type="button" class="assistant__toggle" aria-expanded="false" aria-controls="assistant-panel" aria-label="Открыть ИИ-ассистента">' +
            '<span class="assistant__ico assistant__ico--chat">' + ICON_CHAT + '</span>' +
            '<span class="assistant__ico assistant__ico--close">' + ICON_CLOSE + '</span>' +
        '</button>';
    document.body.append(root);

    root.querySelector('.assistant__title').textContent =
        'ИИ-ассистент' + (topic ? ' · ' + topic : '');

    const messagesEl = root.querySelector('.assistant__messages');
    const form = root.querySelector('.assistant__form');
    const field = root.querySelector('.assistant__input');
    const toggle = root.querySelector('.assistant__toggle');

    // --- Безопасный разбор HTML-ответа модели ---
    function safeFragment(html) {
        const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
        const source = doc.body.firstElementChild;
        const out = document.createDocumentFragment();

        (function walk(node, target) {
            node.childNodes.forEach(function (child) {
                if (child.nodeType === Node.TEXT_NODE) {
                    target.appendChild(document.createTextNode(child.nodeValue));
                    return;
                }
                if (child.nodeType !== Node.ELEMENT_NODE) return;

                const tag = child.tagName;
                if (!ALLOWED.has(tag)) {
                    walk(child, target); // неизвестный тег снимаем, текст оставляем
                    return;
                }

                const el = document.createElement(tag.toLowerCase());
                if (tag === 'A') {
                    const href = child.getAttribute('href') || '';
                    if (/^https?:\/\//i.test(href)) {
                        el.setAttribute('href', href);
                        el.setAttribute('target', '_blank');
                        el.setAttribute('rel', 'noopener noreferrer');
                    }
                }
                walk(child, el);
                target.appendChild(el);
            });
        })(source, out);

        return out;
    }

    // content бывает строкой, массивом частей или пустым (reasoning-модели).
    function extractText(message) {
        if (!message) return '';

        const content = message.content;

        if (typeof content === 'string') return content;

        if (Array.isArray(content)) {
            return content.map(function (part) {
                if (typeof part === 'string') return part;
                if (part && typeof part.text === 'string') return part.text;
                return '';
            }).join('');
        }

        if (content && typeof content.text === 'string') return content.text;
        if (typeof message.text === 'string') return message.text;

        return '';
    }

    function addMessage(role, content) {
        const el = document.createElement('div');
        el.className = 'assistant__msg assistant__msg--' + role;
        if (role === 'bot') el.append(safeFragment(content));
        else el.textContent = content;
        messagesEl.append(el);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        return el;
    }

    const history = [];

    async function send(text) {
        if (!text || !text.trim()) return;

        addMessage('user', text);
        history.push({ role: 'user', content: text });

        const bubble = addMessage('bot', '…');
        bubble.classList.add('is-typing');

        try {
            if (!API_KEY) throw new Error('API-ключ не настроен');

            const response = await fetch(ENDPOINT, {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + API_KEY,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: MODEL,
                    messages: [{ role: 'system', content: systemPrompt() }].concat(history.slice(-10)),
                    temperature: 0.7,
                    max_tokens: 1500,
                    reasoning: { enabled: false, exclude: true }
                })
            });

            if (!response.ok) {
                const error = new Error('HTTP ' + response.status);
                error.status = response.status;
                throw error;
            }

            const data = await response.json();
            const choice = data.choices && data.choices[0];
            const answer = extractText(choice && choice.message).trim();

            if (!answer) throw new Error('Пустой ответ');

            bubble.classList.remove('is-typing');
            bubble.replaceChildren(safeFragment(answer));
            history.push({ role: 'assistant', content: answer });
        } catch (error) {
            console.error('Ошибка ассистента:', error);
            bubble.classList.remove('is-typing');
            bubble.textContent = error && (error.status === 401 || error.status === 403)
                ? 'Ключ ИИ недействителен или отозван. Обновите ключ в config.js.'
                : 'Не удалось получить ответ. Попробуйте ещё раз через минуту.';
        }

        messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function open() {
        root.dataset.open = 'true';
        toggle.setAttribute('aria-expanded', 'true');
        toggle.setAttribute('aria-label', 'Закрыть ИИ-ассистента');
        setTimeout(function () { field.focus(); }, 150);
    }

    function close() {
        root.dataset.open = 'false';
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Открыть ИИ-ассистента');
    }

    toggle.addEventListener('click', function () {
        if (root.dataset.open === 'true') close();
        else open();
    });

    root.querySelector('.assistant__close').addEventListener('click', close);

    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && root.dataset.open === 'true') close();
    });

    form.addEventListener('submit', function (event) {
        event.preventDefault();
        const text = field.value;
        field.value = '';
        field.style.height = '';
        send(text);
    });

    field.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            if (form.requestSubmit) form.requestSubmit();
            else form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
    });

    field.addEventListener('input', function () {
        field.style.height = 'auto';
        field.style.height = Math.min(field.scrollHeight, 96) + 'px';
    });

    // Публичный интерфейс для других скриптов (поиск, подсказки).
    window.OpenAssistant = {
        open: open,
        close: close,
        send: send,
        ask: function (question) {
            open();
            send(question);
        }
    };

    // Безопасный HTML нужен и страницам, которые рисуют ответы модели.
    window.safeHTML = safeFragment;

    addMessage(
        'bot',
        '<p>Здравствуйте! Я помогу разобраться в теме' +
            (topic ? ' «' + topic + '»' : '') +
            '. Спросите что-нибудь.</p>'
    );
})();
