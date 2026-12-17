// Викторина после каждого этапа.
// У курсов, созданных ИИ, банк вопросов по содержанию источников приходит
// вместе со страницей. Если банка нет — вопросы генерируются по материалу
// этапа и кэшируются. На каждое прохождение вопросы и порядок вариантов
// выбираются случайно.
(function () {
    const QUESTION_COUNT = 3;
    const AI_BANK_SIZE = 6;
    const AI_TIMEOUT = 20000;
    const BANK_PREFIX = 'omnisearch:quiz-bank:v2:';
    const LEGACY_BANK_PREFIX = 'omnisearch:quiz-bank:v1:';

    // Этапы викторины: каждый следующий — сложнее.
    const DIFFICULTY_LEVELS = [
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

    function clean(value) {
        return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    }

    function makeEl(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function readJSON(key) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch (error) {
            return null;
        }
    }

    function writeJSON(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (error) {
            return false;
        }
    }

    function hashString(value) {
        let hash = 5381;
        const text = String(value);
        for (let i = 0; i < text.length; i++) {
            hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
        }
        return (hash >>> 0).toString(36);
    }

    function shuffle(list) {
        const copy = list.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = copy[i];
            copy[i] = copy[j];
            copy[j] = tmp;
        }
        return copy;
    }

    // Ключ страницы: data-study у готовых страниц, слаг у сохранённых курсов,
    // хеш заголовка у курсов, открытых по ссылке «Поделиться».
    function currentPageKey() {
        const slug = new URLSearchParams(window.location.search).get('t');
        if (document.body.dataset.study) return document.body.dataset.study;
        if (slug) return slug;

        const heading = document.getElementById('topic-title') || document.querySelector('main h1');
        return hashString(heading ? heading.textContent : window.location.pathname);
    }

    function stageTitle(level) {
        const heading = level.querySelector('h2, h3');
        return heading ? clean(heading.textContent) : 'этап';
    }

    function stageText(level) {
        const clone = level.cloneNode(true);
        Array.prototype.forEach.call(
            clone.querySelectorAll('.level__toggle, .quiz'),
            function (node) { node.remove(); }
        );
        return clean(clone.textContent).slice(0, 1800);
    }

    // Случайная выборка на одно прохождение: без повторов формулировок,
    // варианты ответа перемешиваются заново.
    function pickQuestions(pool, count) {
        const chosen = [];
        const used = {};

        shuffle(pool).forEach(function (item) {
            if (chosen.length >= count) return;
            if (used[item.question]) return;

            used[item.question] = true;
            chosen.push(item);
        });

        if (chosen.length < count) {
            shuffle(pool).forEach(function (item) {
                if (chosen.length >= count) return;
                if (chosen.indexOf(item) !== -1) return;
                chosen.push(item);
            });
        }

        return chosen.map(function (item) {
            const correctText = item.options[item.answer];
            const options = shuffle(item.options);

            return {
                question: item.question,
                options: options,
                answer: options.indexOf(correctText)
            };
        });
    }

    function normalizeForMatch(value) {
        return clean(value)
            .toLowerCase()
            .replace(/[«»"'`.,:;!?\[\]()–—]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function optionList(value) {
        if (Array.isArray(value)) {
            return value.map(function (option) {
                if (typeof option === 'string') return clean(option);
                if (option && typeof option.text === 'string') return clean(option.text);
                return '';
            });
        }

        // Варианты иногда приходят объектом {"A": "...", "B": "..."}.
        if (value && typeof value === 'object') {
            return Object.keys(value).sort().map(function (key) {
                const option = value[key];
                return typeof option === 'string' ? clean(option) : '';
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

        const text = clean(answer);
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

            const question = clean(item.question || item.q || item.text || item.prompt);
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

    function normalizeBank(bank) {
        if (!bank) return null;

        const questions = normalizeQuestions(bank.questions);
        return questions.length ? questions : null;
    }

    // Банк курса хранит вопросы всех уровней: { tiers: [ {questions}, … ] }.
    // Старый формат { questions } считаем первым уровнем.
    function bankTiers(bank) {
        if (!bank || typeof bank !== 'object') return [];

        if (Array.isArray(bank.tiers)) {
            return bank.tiers.map(function (entry) {
                return normalizeBank(entry);
            });
        }

        return [normalizeBank(bank)];
    }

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

    function parseJSON(value) {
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

    // Понимает и массив вопросов, и {questions:[…]}, и {quiz:[…]}, и один вопрос.
    function parseQuestions(value) {
        const data = parseJSON(value);
        if (!data) return [];

        if (Array.isArray(data)) return normalizeQuestions(data);

        const keys = ['questions', 'quiz', 'items', 'data', 'quizzes'];
        for (let i = 0; i < keys.length; i++) {
            if (Array.isArray(data[keys[i]])) return normalizeQuestions(data[keys[i]]);
        }

        if (data.question || data.q) return normalizeQuestions([data]);

        return [];
    }

    // Вопросы по содержанию источников этапа, когда готового банка нет.
    async function requestAI(material, difficulty, signal) {
        const config = window.AI_CONFIG || {};
        const endpoint = config.endpoint || 'https://openrouter.ai/api/v1/chat/completions';
        const model = config.model || 'openrouter/free';
        const apiKey = config.apiKey || '';

        if (!apiKey) {
            const error = new Error('Ключ ИИ не настроен');
            error.status = 401;
            throw error;
        }

        const levelLine = difficulty
            ? 'Уровень сложности: ' + difficulty.label + ' — ' + difficulty.hint + '.\n\n'
            : '';

        const prompt = 'Составь ' + AI_BANK_SIZE + ' проверочных вопросов по материалу главы учебной программы.\n\n' +
            levelLine +
            'Материал (источники и задания):\n' + material + '\n\n' +
            'Требования:\n' +
            '- Соблюдай заявленный уровень сложности: каждый новый заход должен быть не проще предыдущего.\n' +
            '- Опирайся на содержание упомянутых источников: что в них объясняется, какие темы и главы разбираются, какие понятия вводятся, какие навыки тренируются.\n' +
            '- Вопрос должен проверять понимание: определение, применение («что делать, если…»), различение («какой подход подходит для…»), последовательность («что осваивают раньше…»), типичная ошибка.\n' +
            '- В тексте вопроса можно назвать источник («В курсе CS50…», «В главах 1–2 книги Таненбаума…»), но спрашивай о содержании, а не о названии.\n' +
            '- Запрещены вопросы вида «что относится к этапу», «какой пункт входит в программу», а также вопросы, где правильный ответ — просто название ресурса, книги или канала.\n' +
            '- У каждого вопроса 4 варианта ответа, ровно один правильный; неверные — правдоподобные, но однозначно неверные.\n' +
            '- Пиши по-русски, кратко: вопрос — до 170 символов, вариант — до 80 символов.\n' +
            '- Верни строго JSON без пояснений и markdown:\n' +
            '{"questions":[{"question":"...","options":["...","...","...","..."],"answer":0}]}\n' +
            'где answer — индекс правильного варианта (0–3).';

        async function attempt(temperature) {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + apiKey,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: model,
                    messages: [
                        {
                            role: 'system',
                            content: 'Ты методист, который составляет проверочные викторины. Отвечай только JSON.'
                        },
                        { role: 'user', content: prompt }
                    ],
                    temperature: temperature,
                    max_tokens: 2600,
                    // Рассуждающие модели тратят лимит на reasoning и отдают пустой content.
                    reasoning: { enabled: false, exclude: true }
                }),
                signal: signal
            });

            if (!response.ok) {
                let reason = '';

                try {
                    const raw = await response.text();
                    const data = raw ? JSON.parse(raw) : null;
                    reason = data && data.error && data.error.message ? data.error.message : '';
                } catch (error) {
                    reason = '';
                }

                const apiError = new Error(reason || ('HTTP ' + response.status));
                apiError.status = response.status;
                throw apiError;
            }

            const data = await response.json();
            const choice = data.choices && data.choices[0];
            const rawText = extractText(choice && choice.message);

            return { questions: parseQuestions(rawText), rawText: rawText };
        }

        let result = await attempt(0.3);

        // Один повтор с temperature 0, если модель ответила не-JSON.
        if (!result.questions.length) {
            result = await attempt(0);
        }

        if (!result.questions.length) {
            console.warn('Не удалось разобрать вопросы ИИ. Ответ модели:', result.rawText.slice(0, 400) || '(пусто)');
            throw new Error('Не удалось разобрать вопросы');
        }

        return result.questions;
    }

    function aiProblem(error) {
        if (error && (error.status === 401 || error.status === 403)) {
            return 'Не удалось получить вопросы: ключ ИИ недействителен. Обновите ключ в config.js.';
        }
        if (error && error.name === 'AbortError') {
            return 'ИИ не ответил вовремя. Попробуйте ещё раз.';
        }
        return 'Не удалось получить вопросы по материалу. Попробуйте ещё раз.';
    }

    function setup(level, index, pageKey, bank) {
        const title = stageTitle(level);
        const stageMaterial = stageText(level);
        const tiers = DIFFICULTY_LEVELS.length;

        // Банки вопросов по уровням сложности, готовые при создании курса.
        const pools = {};
        const preloaded = bankTiers(bank);
        DIFFICULTY_LEVELS.forEach(function (_, t) {
            if (preloaded[t]) pools[t] = preloaded[t];
        });

        let tier = 0;
        let problem = '';

        function resultKeyFor(t) {
            return 'omnisearch:quiz-result:v2:' + pageKey + ':' + index + ':' + t;
        }

        const box = makeEl('section', 'quiz');
        box.setAttribute('data-quiz-stage', String(index));

        const head = makeEl('div', 'quiz__head');
        head.append(makeEl('h3', 'quiz__title', 'Викторина'));
        box.append(head);

        const body = makeEl('div', 'quiz__body');
        box.append(body);

        level.parentNode.insertBefore(box, level.nextSibling);
        level.setAttribute('data-quiz', 'ready');

        function readChannel(key, expected) {
            const data = readJSON(key);
            if (!data || data.hash !== expected) return null;

            const questions = normalizeQuestions(data.questions);
            return questions.length ? questions : null;
        }

        async function ensurePool(t) {
            if (pools[t]) return true;

            const tierInfo = DIFFICULTY_LEVELS[t];
            const tierHash = hashString(
                t + '\n' + tierInfo.hint + '\n' + title + '\n' + stageMaterial
            );
            const cacheKey = BANK_PREFIX + pageKey + ':' + index + ':' + t;

            let cached = readChannel(cacheKey, tierHash);

            // Старый кэш без этапов считаем первым этапом.
            if (!cached && t === 0) {
                cached = readChannel(
                    LEGACY_BANK_PREFIX + pageKey + ':' + index,
                    hashString(title + '\n' + stageMaterial)
                );
            }

            if (cached) {
                pools[t] = cached;
                return true;
            }

            body.textContent = '';
            body.append(makeEl(
                'p',
                'quiz__note',
                'ИИ составляет вопросы (' + tierInfo.label.toLowerCase() + ') по содержанию источников…'
            ));

            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = controller
                ? setTimeout(function () { controller.abort(); }, AI_TIMEOUT)
                : null;

            try {
                const questions = await requestAI(
                    stageMaterial,
                    tierInfo,
                    controller ? controller.signal : undefined
                );

                if (timer) clearTimeout(timer);
                pools[t] = questions;
                writeJSON(cacheKey, { hash: tierHash, questions: questions });
                return true;
            } catch (error) {
                if (timer) clearTimeout(timer);
                console.warn('ИИ-викторина недоступна:', error);

                problem = aiProblem(error);
                return false;
            }
        }

        function showStart() {
            body.textContent = '';

            const tierInfo = DIFFICULTY_LEVELS[tier];

            body.append(makeEl(
                'p',
                'quiz__intro',
                'Этап «' + title + '» · уровень ' + (tier + 1) + ' из ' + tiers +
                    ' — ' + tierInfo.label
            ));

            body.append(makeEl(
                'p',
                'quiz__note',
                'Уровень сложности: ' + tierInfo.hint + '.'
            ));

            const best = readJSON(resultKeyFor(tier));
            if (best && typeof best.score === 'number' && typeof best.total === 'number') {
                body.append(makeEl('p', 'quiz__best', 'Лучший результат: ' + best.score + ' из ' + best.total));
            }

            if (pools[tier]) {
                body.append(makeEl(
                    'p',
                    'quiz__note',
                    pools[tier].length > QUESTION_COUNT
                        ? 'Вопросов в банке: ' + pools[tier].length + '. Набор и порядок вариантов выбираются случайно.'
                        : 'Вопросы по содержанию источников этапа, порядок вариантов перемешивается.'
                ));
            } else {
                body.append(makeEl('p', 'quiz__note', 'Вопросы составит ИИ по содержанию источников этапа.'));
            }

            const button = makeEl('button', 'quiz__button', tier === 0 ? 'Пройти викторину' : 'Пройти этап');
            button.type = 'button';
            button.addEventListener('click', startAttempt);
            body.append(button);
        }

        async function startAttempt() {
            const ready = await ensurePool(tier);

            if (!ready) {
                showError(problem);
                return;
            }

            renderQuestions(pickQuestions(pools[tier], QUESTION_COUNT));
        }

        function showError(message) {
            body.textContent = '';
            body.append(makeEl(
                'p',
                'quiz__error',
                message || 'Не удалось подготовить вопросы. Попробуйте ещё раз.'
            ));

            const button = makeEl('button', 'quiz__button', 'Повторить');
            button.type = 'button';
            button.addEventListener('click', startAttempt);
            body.append(button);
        }

        function renderQuestions(questions) {
            body.textContent = '';
            let restart = false;

            body.append(makeEl(
                'p',
                'quiz__tier',
                'Уровень ' + (tier + 1) + ' из ' + tiers + ' — ' + DIFFICULTY_LEVELS[tier].label
            ));

            const form = makeEl('form', 'quiz__form');
            const feedback = makeEl('p', 'quiz__feedback');
            feedback.setAttribute('aria-live', 'polite');

            const groups = [];

            questions.forEach(function (item, qIndex) {
                const field = makeEl('fieldset', 'quiz__question');
                field.append(makeEl('legend', 'quiz__legend', (qIndex + 1) + '. ' + item.question));

                const name = 'quiz-' + index + '-' + qIndex;

                item.options.forEach(function (option, oIndex) {
                    const label = makeEl('label', 'quiz__option');
                    const input = document.createElement('input');
                    input.type = 'radio';
                    input.name = name;
                    input.value = String(oIndex);
                    label.append(input, document.createTextNode(' ' + option));
                    field.append(label);
                });

                groups.push({ field: field, name: name });
                form.append(field);
            });

            const actions = makeEl('div', 'quiz__actions');
            const check = makeEl('button', 'quiz__button', 'Проверить');
            check.type = 'submit';

            const again = makeEl('button', 'quiz__button quiz__button--ghost', 'Другие вопросы');
            again.type = 'button';
            again.hidden = true;

            const next = makeEl('button', 'quiz__button', 'Следующий этап (сложнее)');
            next.type = 'button';
            next.hidden = true;

            actions.append(check, again, next);
            form.append(actions, feedback);

            form.addEventListener('submit', function (event) {
                event.preventDefault();

                const selected = groups.map(function (group) {
                    return form.querySelector('input[name="' + group.name + '"]:checked');
                });

                const answered = selected.filter(Boolean).length;

                if (answered < groups.length) {
                    feedback.className = 'quiz__feedback';
                    feedback.textContent = 'Ответьте на все вопросы: ' + answered + ' из ' + groups.length + '.';
                    return;
                }

                let score = 0;

                groups.forEach(function (group, qIndex) {
                    const choice = selected[qIndex];
                    const correct = questions[qIndex].answer;

                    Array.prototype.forEach.call(
                        group.field.querySelectorAll('.quiz__option'),
                        function (label, oIndex) {
                            label.classList.remove('is-correct', 'is-wrong');

                            if (oIndex === correct) label.classList.add('is-correct');

                            if (choice && Number(choice.value) === oIndex && oIndex !== correct) {
                                label.classList.add('is-wrong');
                            }
                        }
                    );

                    if (choice && Number(choice.value) === correct) score += 1;
                });

                const total = questions.length;

                feedback.className = 'quiz__feedback ' + (score === total ? 'is-good' : 'is-bad');
                feedback.textContent = 'Результат: ' + score + ' из ' + total + '.';

                const previous = readJSON(resultKeyFor(tier));
                if (!previous || score > previous.score) {
                    writeJSON(resultKeyFor(tier), { score: score, total: total });
                }

                Array.prototype.forEach.call(
                    form.querySelectorAll('input[type="radio"]'),
                    function (input) { input.disabled = true; }
                );

                check.hidden = true;

                if (tier < tiers - 1) {
                    again.hidden = false;
                    next.hidden = false;
                    next.focus();
                } else {
                    restart = true;
                    again.textContent = 'Пройти с начала';
                    again.hidden = false;
                    again.focus();
                }
            });

            next.addEventListener('click', function () {
                if (tier < tiers - 1) tier += 1;
                startAttempt();
            });

            again.addEventListener('click', function () {
                if (restart) tier = 0;
                startAttempt();
            });

            body.append(form);
        }

        showStart();
    }

    // Чистим кэш вопросов старой версии.
    function cleanupOldCaches() {
        try {
            const stale = [];

            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && key.indexOf('omnisearch:quiz:v1:') === 0) stale.push(key);
            }

            stale.forEach(function (key) { localStorage.removeItem(key); });
        } catch (error) {
            // Хранилище недоступно — чистить нечего.
        }
    }

    function init() {
        const levels = Array.prototype.slice.call(
            document.querySelectorAll('.level:not([data-quiz])')
        );

        if (!levels.length) return;

        const pageKey = currentPageKey();
        const banks = window.TOPIC_QUIZZES;

        levels.forEach(function (level, index) {
            setup(level, index, pageKey, Array.isArray(banks) ? banks[index] : null);
        });
    }

    cleanupOldCaches();
    init();

    // Страница курса по ссылке #course= рисуется асинхронно — ждём её.
    document.addEventListener('omnisearch:topic-rendered', init);
})();
