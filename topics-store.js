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
            body: JSON.stringify(payload),
            signal: options.signal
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
            let message;
            if (response.status === 401 || response.status === 403) {
                message = 'Ключ ИИ недействителен или отозван. Обновите ключ в config.js.';
            } else if (reason) {
                message = 'ИИ ответил ошибкой: ' + reason;
            } else {
                message = 'HTTP ' + response.status;
            }

            const error = new Error(message);
            error.status = response.status;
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

    async function create(title, onProgress, onStatus) {
        const clean = String(title).trim().replace(/\s+/g, ' ');
        if (!clean) throw new Error('Пустая тема');

        const pretty = clean.charAt(0).toUpperCase() + clean.slice(1);

        const existing = findByTitle(clean);
        if (existing) return existing;

        return generate(pretty, buildPrompt(clean), onProgress, onStatus);
    }

    // Программа по произвольному запросу (анкета «Подобрать курс»).
    async function createWithPrompt(title, prompt, onProgress, onStatus) {
        const clean = String(title).trim().replace(/\s+/g, ' ');
        if (!clean) throw new Error('Пустая тема');
        if (!prompt) throw new Error('Пустой запрос');

        const pretty = clean.charAt(0).toUpperCase() + clean.slice(1);
        return generate(pretty, prompt, onProgress, onStatus);
    }

    function programMessages(userPrompt) {
        return [
            { role: 'system', content: 'Ты методист, который составляет учебные программы. Отвечай только HTML-разметкой.' },
            { role: 'user', content: userPrompt }
        ];
    }

    // ─── Банк вопросов по материалу ───

    const QUIZ_PER_STAGE = 4;
    const QUIZ_BATCH = 5;

    // Уровни викторины — должны совпадать с DIFFICULTY_LEVELS в quiz.js.
    const QUIZ_TIERS = [
        {
            label: 'Разминка',
            hint: 'простые вопросы на узнавание, определения и базовые факты из материала'
        },
        {
            label: 'Основной',
            hint: 'вопросы на понимание и применение: как это работает, что делать в такой ситуации, какой подход выбрать'
        },
        {
            label: 'Испытание',
            hint: 'сложные вопросы: анализ, сравнение подходов, типичные ошибки, нестандартные случаи и последовательность шагов'
        }
    ];

    function cleanText(value) {
        return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    }

    // Этапы программы: заголовки h2/h3 и текст под ними (как в toStudyLayout).
    function stageList(html) {
        const doc = new DOMParser().parseFromString(String(html), 'text/html');
        const groups = [];
        let current = null;

        Array.prototype.forEach.call(doc.body.children, function (node) {
            if (node.tagName === 'H2' || node.tagName === 'H3') {
                current = { title: cleanText(node.textContent), parts: [] };
                groups.push(current);
                return;
            }

            if (!current) return;

            const text = cleanText(node.textContent);
            if (text) current.parts.push(text);
        });

        return groups.map(function (group) {
            return {
                title: group.title,
                material: group.parts.join(' ').slice(0, 1800)
            };
        });
    }

    // Убирает пунктуацию и регистр, чтобы сравнивать текст ответа с вариантом.
    function normalizeForMatch(value) {
        return cleanText(value)
            .toLowerCase()
            .replace(/[\u00AB\u00BB"'`.,:;!?\[\]()\u2013\u2014]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function optionList(value) {
        if (Array.isArray(value)) {
            return value.map(function (option) {
                if (typeof option === 'string') return cleanText(option);
                if (option && typeof option.text === 'string') return cleanText(option.text);
                return '';
            });
        }

        // Варианты иногда приходят объектом {"A": "...", "B": "..."}.
        if (value && typeof value === 'object') {
            return Object.keys(value).sort().map(function (key) {
                const option = value[key];
                return typeof option === 'string' ? cleanText(option) : '';
            });
        }

        return [];
    }

    // answer бывает индексом (0–3 или 1–4), буквой (A–D, А–Г) или текстом варианта.
    function answerIndex(answer, options) {
        if (answer === undefined || answer === null || typeof answer === 'boolean') return -1;

        if (typeof answer === 'number') {
            if (answer >= 0 && answer < options.length) return answer;
            if (answer >= 1 && answer <= options.length) return answer - 1;
            return -1;
        }

        const text = cleanText(answer);
        if (!text) return -1;

        if (/^\d+$/.test(text)) {
            const number = Number(text);
            if (number >= 0 && number < options.length) return number;
            if (number >= 1 && number <= options.length) return number - 1;
            return -1;
        }

        if (/^[a-f]$/i.test(text)) return text.toUpperCase().charCodeAt(0) - 65;

        if (text.length === 1) {
            const position = 'АБВГДЕ'.indexOf(text.toUpperCase());
            if (position !== -1) return position;
        }

        const needle = normalizeForMatch(text);
        if (!needle) return -1;

        for (let i = 0; i < options.length; i++) {
            if (normalizeForMatch(options[i]) === needle) return i;
        }

        for (let i = 0; i < options.length; i++) {
            const option = normalizeForMatch(options[i]);
            if (option && (option.indexOf(needle) !== -1 || needle.indexOf(option) !== -1)) return i;
        }

        return -1;
    }

    function normalizeQuestions(list) {
        if (!Array.isArray(list)) return [];

        const out = [];

        list.forEach(function (item) {
            if (!item || typeof item !== 'object') return;

            const question = cleanText(item.question || item.q || item.text || item.prompt);
            const options = optionList(item.options || item.answers || item.choices || item.variants)
                .filter(Boolean);

            if (!question || options.length < 2 || options.length > 6) return;

            // Отбрасываем вопросы-«названия», даже если модель их всё-таки составила.
            if (/отно(сится|сятся) к этапу|входит в программу этапа|какой пункт (не )?(относится|входит)|в материале этапа/i.test(question)) return;

            let raw = item.answer;
            if (raw === undefined || raw === null) raw = item.correct;
            if (raw === undefined || raw === null) raw = item.correctIndex;
            if (raw === undefined || raw === null) raw = item.correct_answer;
            if (raw === undefined || raw === null) raw = item.right;

            const index = answerIndex(raw, options);
            if (index < 0 || index >= options.length) return;

            out.push({ question: question, options: options, answer: index });
        });

        return out;
    }

    function parseQuizJSON(value) {
        let text = String(value || '').trim();
        if (!text) return null;

        text = text.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim();

        try {
            return JSON.parse(text);
        } catch (error) {
            // Модель добавила пояснения вокруг JSON — вырезаем объект или массив.
        }

        const objectStart = text.indexOf('{');
        const arrayStart = text.indexOf('[');
        if (objectStart === -1 && arrayStart === -1) return null;

        let start;
        let close;

        if (arrayStart !== -1 && (objectStart === -1 || arrayStart < objectStart)) {
            start = arrayStart;
            close = ']';
        } else {
            start = objectStart;
            close = '}';
        }

        const end = text.lastIndexOf(close);
        if (end <= start) return null;

        try {
            return JSON.parse(text.slice(start, end + 1));
        } catch (error) {
            return null;
        }
    }

    // Разбирает ответ в список банков. Понимает массив вопросов (один этап),
    // массив банков, {quizzes:[…]}, {questions:[…]} и один вопрос.
    function quizEntries(value) {
        const data = parseQuizJSON(value);
        if (!data) return [];

        let list = null;

        if (Array.isArray(data)) {
            list = data;
        } else {
            const keys = ['quizzes', 'stages', 'items', 'data', 'questions', 'quiz'];
            for (let i = 0; i < keys.length; i++) {
                if (Array.isArray(data[keys[i]])) {
                    list = data[keys[i]];
                    break;
                }
            }
            if (!list && (data.question || data.q)) list = [data];
        }

        if (!Array.isArray(list) || !list.length) return [];

        // Если пришёл массив самих вопросов (а не банков) — считаем его одним банком.
        const first = list[0];
        const isBank = Array.isArray(first) ||
            (first && typeof first === 'object' &&
                Array.isArray(first.questions || first.items || first.quiz));

        return isBank ? list : [list];
    }

    function quizPrompt(stages, tier) {
        const blocks = stages.map(function (stage, index) {
            return 'Этап ' + (index + 1) + '. ' + stage.title +
                '\nМатериал: ' + (stage.material || 'нет описания');
        }).join('\n\n');

        const tierLine = tier
            ? 'Уровень сложности «' + tier.label + '»: ' + tier.hint + '.\n\n'
            : '';

        return 'Составь проверочные вопросы по материалу учебной программы.\n\n' +
            tierLine +
            blocks + '\n\n' +
            'Требования:\n' +
            '- Соблюдай заявленный уровень сложности: вопросы должны ему соответствовать.\n' +
            '- По ' + QUIZ_PER_STAGE + ' вопроса на каждый этап.\n' +
            '- Опирайся на содержание упомянутых источников (книг, курсов, документации, каналов): что в них объясняется, какие темы и главы разбираются, какие понятия вводятся, какие навыки тренируются.\n' +
            '- Вопрос должен требовать понимания материала: определение, применение («что делать, если…»), различение («какой подход подходит для…»), последовательность («что осваивают раньше…»), типичная ошибка.\n' +
            '- В тексте вопроса можно назвать источник («В курсе CS50…», «В главах 1–2 книги Таненбаума…»), но спрашивай о содержании, а не о названии.\n' +
            '- Запрещены вопросы вида «что относится к этапу», «какой пункт входит в программу», а также вопросы, где правильный ответ — просто название ресурса, книги или канала.\n' +
            '- На вопрос нельзя ответить, зная только название темы: правильный вариант должен опираться на факт из материала источников.\n' +
            '- У каждого вопроса 4 варианта ответа, ровно один правильный; неверные — правдоподобные, но однозначно неверные.\n' +
            '- Пиши по-русски, кратко: вопрос — до 170 символов, вариант — до 80 символов.\n' +
            '- Перед ответом мысленно сверь каждый вопрос с материалом: правильный вариант подтверждается, остальные — исключаются.\n' +
            '- Верни строго JSON без пояснений и markdown:\n' +
            '{"quizzes":[{"questions":[{"question":"...","options":["...","...","...","..."],"answer":0}]}]}\n' +
            'где answer — индекс правильного варианта. Порядок quizzes — как у этапов, в каждом ровно ' +
            QUIZ_PER_STAGE + ' вопроса.';
    }

    // Сколько ждём ответ с вопросами, чтобы не задерживать создание курса.
    const QUIZ_TIMEOUT = 25000;

    async function requestQuizzes(stages, tier) {
        const messages = [
            {
                role: 'system',
                content: 'Ты методист, который составляет проверочные викторины. Отвечай только JSON.'
            },
            { role: 'user', content: quizPrompt(stages, tier) }
        ];

        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller
            ? setTimeout(function () { controller.abort(); }, QUIZ_TIMEOUT)
            : null;

        let result;

        try {
            result = await requestProgram(messages, {
                temperature: 0.3,
                maxTokens: 4000,
                disableReasoning: true,
                stream: false,
                signal: controller ? controller.signal : undefined
            });
        } finally {
            if (timer) clearTimeout(timer);
        }

        const entries = quizEntries(result.html);

        if (!entries.length) {
            console.warn('Не удалось разобрать вопросы ИИ. Ответ модели:', String(result.html || '').slice(0, 400));
            return [];
        }

        return entries.map(function (entry) {
            const questions = entry && Array.isArray(entry.questions)
                ? normalizeQuestions(entry.questions)
                : normalizeQuestions(entry);

            return questions.length ? { questions: questions } : null;
        });
    }

    // Возвращает массив банков по числу этапов (или null, если не вышло).
    // Каждый банк хранит вопросы всех уровней сложности: { tiers: [ {questions}, … ] }.
    async function buildQuizBank(html, onStatus) {
        const stages = stageList(html);
        if (!stages.length) return null;

        const banks = stages.map(function () { return { tiers: [] }; });

        for (let ti = 0; ti < QUIZ_TIERS.length; ti++) {
            const tier = QUIZ_TIERS[ti];

            for (let start = 0; start < stages.length; start += QUIZ_BATCH) {
                const part = stages.slice(start, start + QUIZ_BATCH);
                const to = start + part.length;

                if (onStatus) {
                    onStatus('Составляю вопросы (' + tier.label.toLowerCase() + '): ' +
                        (start + 1) + '–' + to + ' из ' + stages.length + '…');
                }

                let result = [];

                try {
                    result = await requestQuizzes(part, tier);
                } catch (error) {
                    console.warn('Не удалось создать вопросы (' + tier.label + '):', error);
                    result = [];
                }

                part.forEach(function (stage, index) {
                    banks[start + index].tiers[ti] = result[index] || null;
                });
            }
        }

        const hasAny = banks.some(function (bank) {
            return bank.tiers.some(Boolean);
        });

        return hasAny ? banks : null;
    }

    async function generate(pretty, userPrompt, onProgress, onStatus) {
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

        const finalHtml = dropBrokenTail(html);

        // Вопросы к этапам создаём вместе с программой — по её материалу.
        let quizzes = null;

        if (onStatus) onStatus('Составляю вопросы по материалу…');

        try {
            quizzes = await buildQuizBank(finalHtml, onStatus);
        } catch (error) {
            console.warn('Банк вопросов не создан:', error);
        }

        const topics = read();
        const record = {
            slug: uniqueSlug(slugify(pretty), topics),
            title: pretty,
            createdAt: Date.now(),
            html: finalHtml,
            quizzes: quizzes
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
            html: html,
            quizzes: Array.isArray(item.quizzes) ? item.quizzes : null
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
