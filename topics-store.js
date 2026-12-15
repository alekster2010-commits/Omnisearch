// Учебные страницы, созданные ИИ, и история обучения (localStorage).
(function () {
    const KEY = 'omnisearch:topics';
    const LIMIT = 30; // сколько тем хранить

    let lastWriteError = '';

    function isQuotaError(error) {
        return !!error && (
            error.name === 'QuotaExceededError' ||
            error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
            error.code === 22 ||
            error.code === 1014
        );
    }

    const TRANSLIT = {
        'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e',
        'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
        'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
        'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch',
        'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
    };

    function slugify(title) {
        const latin = String(title).toLowerCase().split('').map(function (ch) {
            if (TRANSLIT[ch] !== undefined) return TRANSLIT[ch];
            if (/[a-z0-9]/.test(ch)) return ch;
            return ' ';
        }).join('');

        return latin.trim().replace(/\s+/g, '-').replace(/^-+|-+$/g, '') || 'tema';
    }

    function uniqueSlug(base, topics) {
        let slug = base;
        let index = 2;
        while (topics.some(function (item) { return item.slug === slug; })) {
            slug = base + '-' + index;
            index += 1;
        }
        return slug;
    }

    function read() {
        try {
            const raw = localStorage.getItem(KEY);
            const data = raw ? JSON.parse(raw) : [];
            return Array.isArray(data) ? data : [];
        } catch (error) {
            console.error('Не удалось прочитать историю обучения:', error);
            return [];
        }
    }

    function write(topics) {
        try {
            localStorage.setItem(KEY, JSON.stringify(topics));
            // Бегущая строка на главной перерисовывает чипы новых тем.
            document.dispatchEvent(new CustomEvent('omnisearch:topics-changed'));
            lastWriteError = '';
            return true;
        } catch (error) {
            console.error('Не удалось сохранить историю обучения:', error);
            // setItem либо записывает всё, либо не трогает старое значение,
            // поэтому при переполнении уже сохранённые темы не теряются.
            lastWriteError = isQuotaError(error)
                ? 'Хранилище браузера заполнено. Удалите старые темы или сделайте экспорт в каталоге.'
                : 'Не удалось сохранить данные в браузере.';
            return false;
        }
    }

    function normalize(value) {
        return String(value).trim().toLowerCase().replace(/\s+/g, ' ');
    }

    function list() {
        return read();
    }

    function get(slug) {
        return read().find(function (item) { return item.slug === slug; }) || null;
    }

    function findByTitle(title) {
        const key = normalize(title);
        return read().find(function (item) {
            return normalize(item.title) === key;
        }) || null;
    }

    function remove(slug) {
        const topics = read().filter(function (item) {
            return item.slug !== slug;
        });
        write(topics);

        // Убираем и прогресс темы, иначе он всплывёт у новой одноимённой темы.
        try {
            localStorage.removeItem('omnisearch:progress:' + slug);
        } catch (error) {
            /* приватный режим — нечего чистить */
        }

        renderHistory();
    }

    function formatDate(timestamp) {
        try {
            return new Date(timestamp).toLocaleDateString('ru-RU', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric'
            });
        } catch (error) {
            return '';
        }
    }

    function buildPrompt(title) {
        return 'Составь подробную программу самостоятельного изучения темы «' + title + '» ' +
            'с нуля до профессионального уровня.\n\n' +
            'Требования:\n' +
            '- Начни с одного вводного абзаца <p>.\n' +
            '- Дальше 6–9 этапов: каждый — <h2> с названием и примерным сроком, ' +
            'под ним <ul> с 3–5 конкретными ресурсами и практическими заданиями.\n' +
            '- Указывай реальные бесплатные ресурсы: курсы, книги, документацию, YouTube-каналы.\n' +
            '- Пиши по-русски, конкретно и без воды.\n' +
            '- Верни только HTML: <p>, <h2>, <ul>, <li>, <strong>, <em>, <code>. ' +
            'Без <html>, <body>, <script>, <style> и без markdown.';
    }

    // Текст ответа модели: content бывает строкой, массивом частей или пустым.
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

    // Модель иногда оборачивает HTML в markdown-заборы.
    function stripFence(value) {
        return String(value)
            .replace(/^\uFEFF/, '')
            .trim()
            .replace(/^```[a-z]*\s*\n?/i, '')
            .replace(/\n?```\s*$/, '')
            .trim();
    }

    // Обрывает незакрытый тег, если модель уткнулась в лимит токенов.
    function dropBrokenTail(html) {
        if (html.lastIndexOf('<') > html.lastIndexOf('>')) {
            return html.slice(0, html.lastIndexOf('<')).trim();
        }
        return html;
    }

    async function requestProgram(messages, options) {
        const config = window.AI_CONFIG || {};
        const endpoint = config.endpoint || 'https://openrouter.ai/api/v1/chat/completions';
        const model = config.model || 'openrouter/free';
        const apiKey = config.apiKey || '';

        if (!apiKey) {
            const error = new Error('API-ключ не настроен');
            error.fatal = true;
            throw error;
        }

        const origin = location.origin && location.origin !== 'null'
            ? location.origin
            : 'https://omnisearch.local';

        const payload = {
            model: model,
            messages: messages,
            temperature: options.temperature,
            max_tokens: options.maxTokens
        };

        // Рассуждающие модели тратят лимит на reasoning и отдают пустой content.
        if (options.disableReasoning) {
            payload.reasoning = { enabled: false, exclude: true };
        }

        // Режим потока: сервер присылает HTML по частям.
        if (options.stream) payload.stream = true;

        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Authorization': 'Bearer ' + apiKey,
                'Content-Type': 'application/json',
                'HTTP-Referer': origin,
                'X-Title': 'OmniSearch'
            },
            body: JSON.stringify(payload)
        });

        // Ошибки даже в режиме потока приходят обычным JSON.
        if (!response.ok) {
            const raw = await response.text();
            let data = null;
            try {
                data = raw ? JSON.parse(raw) : null;
            } catch (error) {
                data = null;
            }
            const reason = data && data.error && data.error.message;
            const error = new Error(reason ? 'ИИ ответил ошибкой: ' + reason : 'HTTP ' + response.status);
            error.fatal = response.status === 401 || response.status === 402 ||
                response.status === 403 || response.status === 404;
            throw error;
        }

        // Поток: печатаем программу по мере генерации.
        if (options.stream && response.body && typeof response.body.getReader === 'function') {
            return readStream(response, options.onProgress);
        }

        const raw = await response.text();
        let data = null;

        try {
            data = raw ? JSON.parse(raw) : null;
        } catch (error) {
            data = null;
        }

        if (!data) throw new Error('ИИ вернул не JSON: ' + raw.slice(0, 120));

        if (data.error) {
            throw new Error('ИИ ответил ошибкой: ' +
                (data.error.message || data.error.code || 'неизвестная ошибка'));
        }

        const choice = (data.choices && data.choices[0]) || null;
        const html = stripFence(extractText(choice && choice.message));
        const finish = (choice && choice.finish_reason) || '';

        if (!html) {
            console.warn('Пустой ответ ИИ:', data);
        }

        return { html: html, finish: finish };
    }

    // Разбор SSE-потока OpenRouter: строки «data: {...}» с кусочками ответа.
    async function readStream(response, onProgress) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let html = '';
        let finish = '';
        let lastTick = 0;

        function handleLine(line) {
            const trimmed = line.replace(/\r$/, '').trim();
            if (!trimmed || trimmed.indexOf('data:') !== 0) return;

            const data = trimmed.slice(5).trim();
            if (!data || data === '[DONE]') return;

            let json;
            try {
                json = JSON.parse(data);
            } catch (error) {
                return;
            }

            if (json.error) {
                throw new Error('ИИ ответил ошибкой: ' +
                    (json.error.message || json.error.code || 'неизвестная ошибка'));
            }

            const choice = json.choices && json.choices[0];
            if (!choice) return;

            if (choice.finish_reason) finish = choice.finish_reason;

            const piece = extractText(choice.delta || choice.message);
            if (!piece) return;

            html += piece;

            const now = Date.now();
            if (onProgress && now - lastTick > 150) {
                lastTick = now;
                onProgress(html);
            }
        }

        while (true) {
            const step = await reader.read();
            if (step.done) break;

            buffer += decoder.decode(step.value, { stream: true });

            let index;
            while ((index = buffer.indexOf('\n')) !== -1) {
                const line = buffer.slice(0, index);
                buffer = buffer.slice(index + 1);
                handleLine(line);
            }
        }

        if (buffer) handleLine(buffer);
        if (onProgress) onProgress(html);

        return { html: stripFence(html), finish: finish };
    }

    async function create(title, onProgress) {
        const clean = String(title).trim().replace(/\s+/g, ' ');
        if (!clean) throw new Error('Пустая тема');

        const pretty = clean.charAt(0).toUpperCase() + clean.slice(1);

        const existing = findByTitle(clean);
        if (existing) return existing;

        return generate(pretty, buildPrompt(clean), onProgress);
    }

    // Программа по произвольному запросу (анкета «Подобрать курс»).
    async function createWithPrompt(title, prompt, onProgress) {
        const clean = String(title).trim().replace(/\s+/g, ' ');
        if (!clean) throw new Error('Пустая тема');
        if (!prompt) throw new Error('Пустой запрос');

        const pretty = clean.charAt(0).toUpperCase() + clean.slice(1);
        return generate(pretty, prompt, onProgress);
    }

    function programMessages(userPrompt) {
        return [
            { role: 'system', content: 'Ты методист, который составляет учебные программы. Отвечай только HTML-разметкой.' },
            { role: 'user', content: userPrompt }
        ];
    }

    async function generate(pretty, userPrompt, onProgress) {
        // Первая попытка — поток с отключённым reasoning (быстрый отклик),
        // затем обычные запросы: с отключённым reasoning и без этого параметра.
        const attempts = [
            { temperature: 0.4, maxTokens: 8000, disableReasoning: true, stream: true },
            { temperature: 0.4, maxTokens: 8000, disableReasoning: true, stream: false },
            { temperature: 0.25, maxTokens: 8000, disableReasoning: false, stream: false }
        ];

        let html = '';
        let incomplete = '';
        let lastError = null;
        let lastFinish = '';

        for (let i = 0; i < attempts.length; i++) {
            const options = attempts[i];
            options.onProgress = onProgress;

            // Новый запрос — начинаем предпросмотр заново.
            if (onProgress) onProgress('');

            let result;

            try {
                result = await requestProgram(programMessages(userPrompt), options);
            } catch (error) {
                lastError = error;
                if (error.fatal) break;
                continue;
            }

            lastFinish = result.finish;

            if (!result.html) {
                lastError = new Error('модель вернула пустой текст');
                continue;
            }

            // Ответ обрезан по лимиту токенов: держим как запасной вариант.
            if (result.finish === 'length') {
                incomplete = result.html;
                continue;
            }

            html = result.html;
            break;
        }

        if (!html && incomplete) html = dropBrokenTail(incomplete);

        if (!html) {
            const reason = lastError && lastError.message
                ? lastError.message
                : 'пустой ответ';
            throw new Error(reason + (lastFinish ? ' (' + lastFinish + ')' : ''));
        }

        const topics = read();
        const record = {
            slug: uniqueSlug(slugify(pretty), topics),
            title: pretty,
            createdAt: Date.now(),
            html: dropBrokenTail(html)
        };

        topics.unshift(record);

        if (!write(topics.slice(0, LIMIT))) {
            throw new Error(lastWriteError || 'Не удалось сохранить тему');
        }

        renderHistory();
        return record;
    }

    function renderHistory() {
        const box = document.getElementById('history');
        const listEl = document.getElementById('history-list');
        if (!box || !listEl) return;

        const topics = read();

        listEl.textContent = '';
        box.hidden = topics.length === 0;

        topics.forEach(function (topic) {
            const item = document.createElement('li');
            item.className = 'history__item';

            const link = document.createElement('a');
            link.className = 'history__link';
            link.href = 'topic.html?t=' + encodeURIComponent(topic.slug);
            link.textContent = topic.title;

            const date = document.createElement('span');
            date.className = 'history__date';
            date.textContent = formatDate(topic.createdAt);

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'history__remove';
            removeBtn.setAttribute('aria-label', 'Удалить тему «' + topic.title + '»');
            removeBtn.textContent = '×';
            removeBtn.addEventListener('click', function () {
                remove(topic.slug);
            });

            item.append(link, date, removeBtn);
            listEl.append(item);
        });
    }

    // Резервная копия всех тем одним JSON-файлом.
    function exportData() {
        return JSON.stringify({
            app: 'OmniSearch',
            version: 1,
            exportedAt: Date.now(),
            topics: read()
        }, null, 2);
    }

    function sanitizeRecord(item) {
        if (!item || typeof item !== 'object') return null;

        const title = String(item.title || '').trim();
        const html = typeof item.html === 'string' ? item.html : '';
        if (!title || !html) return null;

        return {
            slug: String(item.slug || '').trim() || slugify(title),
            title: title,
            createdAt: Number(item.createdAt) || Date.now(),
            html: html
        };
    }

    // Импорт: принимает и {topics:[…]}, и просто массив. Дубли пропускает.
    function importData(text) {
        let data;
        try {
            data = JSON.parse(text);
        } catch (error) {
            throw new Error('файл повреждён — это не JSON');
        }

        const incoming = Array.isArray(data)
            ? data
            : (data && Array.isArray(data.topics) ? data.topics : null);

        if (!incoming) throw new Error('в файле нет списка тем OmniSearch');

        const topics = read();
        const bySlug = {};
        const byTitle = {};

        topics.forEach(function (item) {
            bySlug[item.slug] = true;
            byTitle[normalize(item.title)] = true;
        });

        let added = 0;

        incoming.forEach(function (item) {
            // Не выталкиваем старые темы: импортируем, пока есть место.
            if (topics.length >= LIMIT) return;

            const record = sanitizeRecord(item);
            if (!record) return;

            const titleKey = normalize(record.title);
            if (bySlug[record.slug] || byTitle[titleKey]) return;

            record.slug = uniqueSlug(record.slug, topics);
            bySlug[record.slug] = true;
            byTitle[titleKey] = true;
            topics.unshift(record);
            added += 1;
        });

        if (added) {
            if (!write(topics)) {
                throw new Error(lastWriteError || 'не удалось сохранить импортированные темы');
            }
            renderHistory();
        }

        return added;
    }

    // Сохраняем курс, открытый по ссылке. Дубли (по slug или названию) не плодим.
    function saveShared(item) {
        const clean = sanitizeRecord(item);
        if (!clean) throw new Error('Некорректный курс');

        const topics = read();
        const existing = topics.find(function (topic) {
            return topic.slug === clean.slug || normalize(topic.title) === normalize(clean.title);
        });
        if (existing) return existing;

        clean.slug = uniqueSlug(clean.slug, topics);
        topics.unshift(clean);

        if (!write(topics.slice(0, LIMIT))) {
            throw new Error(lastWriteError || 'Не удалось сохранить курс');
        }
        renderHistory();
        return clean;
    }

    window.TopicsStore = {
        list: list,
        get: get,
        create: create,
        createWithPrompt: createWithPrompt,
        remove: remove,
        formatDate: formatDate,
        renderHistory: renderHistory,
        exportData: exportData,
        importData: importData,
        saveShared: saveShared,
        slugify: slugify
    };

    renderHistory();
})();
