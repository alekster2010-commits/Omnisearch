// Отрисовка программы обучения: из адреса ?t=<slug> или из ссылки #course=<данные>.
(function () {
    const titleEl = document.getElementById('topic-title');
    const metaEl = document.getElementById('topic-meta');
    const contentEl = document.getElementById('topic-content');
    const removeBtn = document.getElementById('topic-remove');
    const shareBtn = document.getElementById('topic-share');
    const saveBtn = document.getElementById('topic-save');

    const store = window.TopicsStore;
    const slug = new URLSearchParams(window.location.search).get('t');

    let currentTopic = null;
    let currentShared = false;

    const HEADINGS = { H2: true, H3: true };
    // Слова, по которым узнаём срок этапа («2 недели», «3 месяца», «постоянно»).
    const DURATION = /(недел|месяц|год|лет|дн|час|семестр|постоянн)/i;
    const MAX_BYTES = 2 * 1024 * 1024;

    function prettifyStep(value) {
        const text = String(value).trim();
        if (!text) return '';
        if (/^\d+$/.test(text)) return 'Этап ' + text;
        return text.charAt(0).toUpperCase() + text.slice(1);
    }

    // «Этап 2: Основы (3 месяца)» → чип «Этап 2 · 3 месяца», заголовок «Основы».
    function splitHeading(value, index) {
        const clean = String(value).replace(/\s+/g, ' ').trim();
        const match = clean.match(/^(этап\s*\d+|\d+)\s*[.):\-–—]?\s+(.+)$/i);

        let stage = '';
        let headline = clean;

        if (match && match[2]) {
            stage = prettifyStep(match[1]);
            headline = match[2].trim();
        }

        let duration = '';

        // Срок в скобках в конце заголовка: «Основы шахмат (2–4 недели)».
        const paren = headline.match(/\s*\(([^()]{1,30})\)\s*$/);
        if (paren && DURATION.test(paren[1])) {
            duration = paren[1].trim();
            headline = headline.slice(0, paren.index).trim();
        }

        // Срок отдельной частью через точку: «Основы · 3 месяца».
        const parts = headline.split(/\s*[·•]\s*/).filter(Boolean);
        if (!duration && parts.length > 1) {
            const last = parts[parts.length - 1];
            if (last.length <= 24 && DURATION.test(last)) {
                duration = last;
                headline = parts.slice(0, -1).join(' · ');
            }
        }

        const title = headline.trim() || clean;
        if (!stage) stage = prettifyStep(index + 1);

        return {
            step: duration ? stage + ' · ' + duration : stage,
            title: title
        };
    }

    // Приводим ответ ИИ к разметке готовых страниц:
    // .study со вложенными карточками .level.
    function toStudyLayout(fragment) {
        const holder = document.createElement('div');
        holder.append(fragment);

        const intro = [];
        const groups = [];
        let current = null;

        Array.prototype.forEach.call(holder.childNodes, function (node) {
            if (node.nodeType === Node.ELEMENT_NODE && HEADINGS[node.tagName]) {
                current = { heading: node, nodes: [] };
                groups.push(current);
                return;
            }

            if (current) current.nodes.push(node);
            else intro.push(node);
        });

        const out = document.createDocumentFragment();

        // Первый абзац вступления — как .lead.
        for (let i = 0; i < intro.length; i++) {
            const node = intro[i];
            if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'P') {
                node.className = 'lead';
                break;
            }
        }

        intro.forEach(function (node) { out.append(node); });

        if (!groups.length) return out;

        const study = document.createElement('section');
        study.className = 'study';

        groups.forEach(function (group, index) {
            const level = document.createElement('div');
            level.className = 'level';
            level.id = 'stage-' + (index + 1);

            const info = splitHeading(group.heading.textContent, index);

            if (info.step) {
                const chip = document.createElement('span');
                chip.className = 'step';
                chip.textContent = info.step;
                level.append(chip);
            }

            const heading = document.createElement('h2');
            heading.textContent = info.title;
            level.append(heading);

            group.nodes.forEach(function (node) { level.append(node); });

            study.append(level);
        });

        out.append(study);
        return out;
    }

    function formatDate(timestamp) {
        if (store && typeof store.formatDate === 'function') return store.formatDate(timestamp);
        return new Date(timestamp).toLocaleDateString('ru-RU');
    }

    // ─── Кодирование курса в ссылку ───

    function bytesToBase64Url(bytes) {
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function base64UrlToBytes(value) {
        const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
        const padded = base64 + '==='.slice((base64.length + 3) % 4);
        const binary = atob(padded);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes;
    }

    async function deflateBytes(bytes) {
        if (typeof CompressionStream !== 'function') return null;
        try {
            const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
            const buffer = await new Response(stream).arrayBuffer();
            return new Uint8Array(buffer);
        } catch (error) {
            return null;
        }
    }

    async function inflateBytes(bytes) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
        const buffer = await new Response(stream).arrayBuffer();
        return new Uint8Array(buffer);
    }

    async function buildShareLink(topic) {
        const json = JSON.stringify({
            v: 1,
            slug: topic.slug,
            title: topic.title,
            createdAt: topic.createdAt,
            html: topic.html,
            quizzes: topic.quizzes || null
        });

        const raw = new TextEncoder().encode(json);
        const packed = await deflateBytes(raw);
        const usePacked = packed && packed.length < raw.length;
        const bytes = usePacked ? packed : raw;
        const payload = (usePacked ? 'z' : 'r') + bytesToBase64Url(bytes);

        return window.location.href.split('#')[0] + '#course=' + payload;
    }

    function normalizeShared(data) {
        if (!data || typeof data !== 'object') return null;

        const title = String(data.title || '').trim();
        const html = typeof data.html === 'string' ? data.html : '';
        if (!title || !html) return null;

        return {
            slug: String(data.slug || '').trim() || 'shared',
            title: title,
            createdAt: Number(data.createdAt) || Date.now(),
            html: html,
            quizzes: Array.isArray(data.quizzes) ? data.quizzes : null
        };
    }

    async function decodeShare(value) {
        if (!value) return null;

        const flag = value.charAt(0);
        if (flag !== 'z' && flag !== 'r') return null;

        const bytes = base64UrlToBytes(value.slice(1));
        if (bytes.length > MAX_BYTES) return null;

        const raw = flag === 'z' ? await inflateBytes(bytes) : bytes;
        if (raw.length > MAX_BYTES) return null;

        return normalizeShared(JSON.parse(new TextDecoder().decode(raw)));
    }

    function copyText(text) {
        if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text);
        }
        return Promise.reject(new Error('clipboard unavailable'));
    }

    function legacyCopy(text) {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '-1000px';
        area.style.opacity = '0';
        document.body.append(area);
        area.select();

        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch (error) {
            ok = false;
        }

        area.remove();
        return ok;
    }

    // ─── Отрисовка ───

    function renderTopic(topic, shared) {
        currentTopic = topic;
        currentShared = shared;

        document.title = topic.title + ' — OmniSearch';
        titleEl.textContent = /^курс/i.test(topic.title)
            ? topic.title
            : topic.title + ': программа обучения';

        metaEl.hidden = false;
        metaEl.textContent = shared
            ? 'Общий доступ · создано ' + formatDate(topic.createdAt)
            : 'Программа создана ' + formatDate(topic.createdAt);

        shareBtn.hidden = false;
        saveBtn.hidden = !shared;
        removeBtn.hidden = shared;

        contentEl.textContent = '';

        if (window.safeHTML) {
            contentEl.append(toStudyLayout(window.safeHTML(topic.html)));
        } else {
            // Страховка, если assistant.js не загрузился.
            contentEl.textContent = topic.html;
        }

        // Прямая ссылка на этап: topic.html?t=slug#stage-3
        if (/^#stage-\d+$/.test(window.location.hash)) {
            const target = document.getElementById(window.location.hash.slice(1));
            if (target) target.scrollIntoView({ block: 'start' });
        }

        // quiz.js слушает это событие и добавляет викторины к этапам.
        window.TOPIC_QUIZZES = Array.isArray(topic.quizzes) ? topic.quizzes : null;
        document.dispatchEvent(new CustomEvent('omnisearch:topic-rendered'));
    }

    function notFound(message) {
        document.title = 'Тема не найдена — OmniSearch';
        titleEl.textContent = 'Тема не найдена';
        metaEl.hidden = true;
        shareBtn.hidden = true;
        saveBtn.hidden = true;
        removeBtn.hidden = true;
        contentEl.textContent = '';

        const text = document.createElement('p');
        text.append(message || 'Эта программа обучения не сохранилась в браузере. ');

        if (!message) {
            const link = document.createElement('a');
            link.href = 'index.html';
            link.textContent = 'Вернуться на главную';
            text.append(link, ' и создать новую.');
        }

        contentEl.append(text);
    }

    // ─── Кнопки ───

    shareBtn.addEventListener('click', function () {
        if (!currentTopic) return;

        const original = shareBtn.textContent;
        shareBtn.disabled = true;

        buildShareLink(currentTopic)
            .then(function (url) {
                return copyText(url).catch(function () {
                    return legacyCopy(url) ? null : url;
                });
            })
            .then(function (fallback) {
                if (typeof fallback === 'string') {
                    window.prompt('Скопируйте ссылку на курс:', fallback);
                    return;
                }
                shareBtn.textContent = 'Ссылка скопирована';
                setTimeout(function () { shareBtn.textContent = original; }, 2000);
            })
            .catch(function (error) {
                console.error('Не удалось поделиться курсом:', error);
                shareBtn.textContent = 'Не удалось';
                setTimeout(function () { shareBtn.textContent = original; }, 2000);
            })
            .then(function () {
                shareBtn.disabled = false;
            });
    });

    saveBtn.addEventListener('click', function () {
        if (!currentTopic || !store || typeof store.saveShared !== 'function') return;

        const original = saveBtn.textContent;
        saveBtn.disabled = true;

        try {
            const saved = store.saveShared(currentTopic);
            window.location.href = 'topic.html?t=' + encodeURIComponent(saved.slug);
        } catch (error) {
            console.error('Не удалось сохранить курс:', error);
            saveBtn.textContent = 'Не удалось сохранить';
            saveBtn.disabled = false;
            setTimeout(function () { saveBtn.textContent = original; }, 2000);
        }
    });

    removeBtn.addEventListener('click', function () {
        if (!currentTopic) return;
        if (!window.confirm('Удалить тему «' + currentTopic.title + '» из истории обучения?')) return;
        store.remove(currentTopic.slug);
        window.location.href = 'index.html';
    });

    // ─── Запуск ───

    const hash = window.location.hash || '';

    if (hash.indexOf('#course=') === 0) {
        decodeShare(hash.slice('#course='.length))
            .then(function (topic) {
                if (!topic) {
                    notFound('Ссылка повреждена или устарела. Попросите отправителя скопировать её заново.');
                    return;
                }
                renderTopic(topic, true);
            })
            .catch(function (error) {
                console.error('Не удалось открыть курс:', error);
                notFound('Не удалось открыть курс по ссылке.');
            });
        return;
    }

    if (!store || !slug) {
        notFound();
        return;
    }

    const topic = store.get(slug);
    if (!topic) {
        notFound();
        return;
    }

    renderTopic(topic, false);
})();
