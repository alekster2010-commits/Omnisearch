// Подсказки под полем поиска: фильтр по названиям тем + переход на страницу.
(function () {
    const form = document.querySelector('.search-form');
    if (!form) return;

    const input = form.querySelector('.search-input');
    if (!input) return;

    // Темы, для которых есть отдельная страница.
    // Чтобы добавить новую — допишите объект в массив.
    const TOPICS = [
        { title: 'Технологии', url: 'topics/technology.html' },
        { title: 'Финансы', url: 'topics/finance.html' },
        { title: 'Игры', url: 'topics/games.html' },
        { title: 'Наука', url: 'topics/science.html' },
        { title: 'Космос', url: 'topics/space.html' },
        { title: 'Медицина', url: 'topics/medicine.html' },
        { title: 'Природа', url: 'topics/nature.html' }
    ];

    const normalize = function (value) {
        return String(value).trim().toLowerCase().replace(/\s+/g, ' ');
    };

    // --- Разметка выпадающего списка ---
    const list = document.createElement('ul');
    list.className = 'search-suggest';
    list.id = 'search-suggest';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    form.append(list);

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', list.id);
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('autocomplete', 'off');

    let matches = [];
    let active = -1;
    let busy = false;

    // Заголовки этапов сохранённых программ — чтобы искать по содержимому,
    // а не только по названию темы. Разбор HTML мемоизируем.
    const stageCache = { key: '', value: [] };

    function stageTopics() {
        const store = window.TopicsStore;
        if (!store) return [];

        const topics = store.list();
        const key = topics.map(function (topic) {
            return topic.slug + ':' + (topic.html || '').length;
        }).join('|');

        if (key === stageCache.key) return stageCache.value;

        const out = [];

        topics.forEach(function (topic) {
            let doc;
            try {
                doc = new DOMParser().parseFromString(
                    '<div>' + (topic.html || '') + '</div>',
                    'text/html'
                );
            } catch (error) {
                return;
            }

            const box = doc.body && doc.body.firstElementChild;
            if (!box) return;

            const headings = box.querySelectorAll('h2, h3');
            Array.prototype.forEach.call(headings, function (heading, index) {
                const title = heading.textContent.replace(/\s+/g, ' ').trim();
                if (!title) return;
                out.push({
                    title: title,
                    url: 'topic.html?t=' + encodeURIComponent(topic.slug) + '#stage-' + (index + 1)
                });
            });
        });

        stageCache.key = key;
        stageCache.value = out;
        return out;
    }

    // Темы из бегущей строки + всё, что сохранил ИИ (с названиями и этапами).
    function allTopics() {
        const store = window.TopicsStore;
        const saved = store
            ? store.list().map(function (topic) {
                return {
                    title: topic.title,
                    url: 'topic.html?t=' + encodeURIComponent(topic.slug)
                };
            })
            : [];

        const seen = {};

        return TOPICS.concat(saved, stageTopics()).filter(function (topic) {
            const key = topic.url || normalize(topic.title);
            if (seen[key]) return false;
            seen[key] = true;
            return true;
        });
    }

    function highlight(title) {
        const frag = document.createDocumentFragment();
        const query = normalize(input.value);
        const position = query ? title.toLowerCase().indexOf(query) : -1;

        if (position === -1) {
            frag.append(title);
            return frag;
        }

        frag.append(title.slice(0, position));

        const mark = document.createElement('mark');
        mark.textContent = title.slice(position, position + query.length);
        frag.append(mark);

        frag.append(title.slice(position + query.length));
        return frag;
    }

    function setActive(index) {
        const items = list.children;

        for (let i = 0; i < items.length; i++) {
            const isActive = i === index;
            items[i].classList.toggle('is-active', isActive);
            items[i].setAttribute('aria-selected', isActive ? 'true' : 'false');
        }

        active = index;

        if (index >= 0 && items[index]) {
            input.setAttribute('aria-activedescendant', items[index].id);
            items[index].scrollIntoView({ block: 'nearest' });
        } else {
            input.removeAttribute('aria-activedescendant');
        }
    }

    function close() {
        list.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        matches = [];
        active = -1;
    }

    function render() {
        if (busy) return;

        const query = normalize(input.value);

        list.textContent = '';
        matches = [];
        active = -1;

        if (!query) {
            close();
            return;
        }

        matches = allTopics().filter(function (topic) {
            return normalize(topic.title).indexOf(query) !== -1;
        });

        if (!matches.length) {
            close();
            return;
        }

        matches.forEach(function (topic, index) {
            const item = document.createElement('li');
            item.className = 'search-suggest__item';
            item.id = 'search-suggest-' + index;
            item.setAttribute('role', 'option');
            item.setAttribute('aria-selected', 'false');
            item.append(highlight(topic.title));

            // mousedown, а не click: не даём полю потерять фокус раньше времени.
            item.addEventListener('mousedown', function (event) {
                event.preventDefault();
                go(index);
            });

            list.append(item);
        });

        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        setActive(0);
    }

    function go(index) {
        const topic = matches[index];
        if (!topic) return;
        window.location.href = topic.url;
    }

    function showStatus(text) {
        list.textContent = '';
        matches = [];
        active = -1;

        const item = document.createElement('li');
        item.className = 'search-suggest__status';
        item.setAttribute('role', 'status');
        item.textContent = text;

        list.append(item);
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        return item;
    }

    // Последние символы сгенерированной программы без HTML-тегов.
    function preview(html) {
        const text = String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        return text.slice(-160);
    }

    async function submit() {
        if (busy) return;

        if (matches.length) {
            go(active >= 0 ? active : 0);
            return;
        }

        const title = input.value.trim();
        if (!title) return;

        const store = window.TopicsStore;

        // Хранилища нет — прежнее поведение: вопрос уходит ассистенту.
        if (!store) {
            if (window.OpenAssistant) {
                close();
                input.value = '';
                window.OpenAssistant.ask(title);
            }
            return;
        }

        // Тема уже есть в истории — открываем без обращения к ИИ.
        const existed = store.list().find(function (topic) {
            return normalize(topic.title) === normalize(title);
        });

        if (existed) {
            window.location.href = 'topic.html?t=' + encodeURIComponent(existed.slug);
            return;
        }

        busy = true;
        const button = form.querySelector('.search-button');
        if (button) button.disabled = true;

        const statusItem = showStatus('Создаю программу обучения…');

        try {
            const topic = await store.create(title, function (html) {
                const snippet = preview(html);
                statusItem.textContent = snippet
                    ? 'ИИ пишет программу: …' + snippet
                    : 'Создаю программу обучения…';
            }, function (text) {
                statusItem.textContent = text;
            });
            window.location.href = 'topic.html?t=' + encodeURIComponent(topic.slug);
        } catch (error) {
            console.error('Не удалось создать программу:', error);
            const reason = error && error.message ? ' ' + error.message : '';
            showStatus('Не получилось создать программу.' + reason + ' Попробуйте ещё раз.');
            busy = false;
            if (button) button.disabled = false;
        }
    }

    input.addEventListener('input', render);
    input.addEventListener('focus', render);

    input.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowDown' && matches.length) {
            event.preventDefault();
            setActive((active + 1) % matches.length);
        } else if (event.key === 'ArrowUp' && matches.length) {
            event.preventDefault();
            setActive((active - 1 + matches.length) % matches.length);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            submit();
        } else if (event.key === 'Escape') {
            close();
        }
    });

    form.addEventListener('submit', function (event) {
        event.preventDefault();
        submit();
    });

    const button = form.querySelector('.search-button');
    if (button) {
        button.addEventListener('click', function (event) {
            event.preventDefault();
            submit();
        });
    }

    // Клик мимо формы закрывает список.
    document.addEventListener('click', function (event) {
        if (!form.contains(event.target)) close();
    });
})();
