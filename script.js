// Бегущие строки тем: бесшовный цикл + подстановка темы в поле поиска.
(function () {
    const marquee = document.querySelector('.topic-marquee');
    if (!marquee) return;

    const tracks = Array.prototype.slice.call(
        marquee.querySelectorAll('.topic-track')
    );
    // Исходная разметка строк — чтобы можно было пересобрать под новую ширину.
    const sources = tracks.map(function (track) {
        return track.innerHTML;
    });

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const normalize = function (value) {
        return String(value).trim().toLowerCase().replace(/\s+/g, ' ');
    };

    // Темы, для которых уже есть постоянный чип в разметке.
    const baseTitles = (function () {
        const box = document.createElement('div');
        box.innerHTML = sources.join('');
        return Array.prototype.slice.call(box.querySelectorAll('.topic')).map(function (chip) {
            return normalize(chip.dataset.topic || chip.textContent);
        });
    })();

    const EXTRAS_LIMIT = 10;

    // Собирает бесшовную дорожку. Анимация сдвигает её на -50%, поэтому нужно
    // чётное число копий: половина дорожки = целое число периодов, стыка не видно.
    // Копий достаточно, чтобы дорожка перекрывала строку с запасом ×2.
    function build(track, source) {
        track.innerHTML = source;
        track.style.animationDuration = '';

        const row = track.parentElement;

        // Скрытую строку (например, на телефоне) не размножаем впустую.
        if (!row.getClientRects().length) return;
        if (reducedMotion.matches) return;

        const originals = Array.prototype.slice.call(track.children);

        const period = parseFloat(
            getComputedStyle(row).getPropertyValue('--speed')
        ) || 26;

        const baseWidth = track.getBoundingClientRect().width || 1;
        let copies = Math.ceil((row.clientWidth * 2) / baseWidth) || 2;
        copies = Math.min(Math.max(copies, 2), 30); // запасной потолок
        if (copies % 2) copies += 1; // всегда чётное

        for (let i = 1; i < copies; i++) {
            originals.forEach(function (item) {
                const clone = item.cloneNode(true);
                // Клоны нужны только визуально: прячем их от скринридеров
                // и убираем из Tab-порядка, чтобы темы не дублировались.
                clone.setAttribute('aria-hidden', 'true');
                clone.querySelectorAll('button, a').forEach(function (button) {
                    button.tabIndex = -1;
                });
                track.append(clone);
            });
        }

        // --speed — время прохода одной копии; масштабируем под их число,
        // чтобы скорость не зависела от ширины окна.
        track.style.animationDuration = ((period * copies) / 2) + 's';
    }

    function savedByTitle() {
        const store = window.TopicsStore;
        const map = {};
        if (!store) return map;

        store.list().forEach(function (topic) {
            map[normalize(topic.title)] = topic;
        });

        return map;
    }

    function pageLink(topic, classes) {
        const link = document.createElement('a');
        link.className = classes;
        link.href = 'topic.html?t=' + encodeURIComponent(topic.slug);
        link.dataset.topic = topic.title;
        link.textContent = topic.title;
        return link;
    }

    // Чипы, для которых уже есть страница, становятся активными ссылками
    // и получают подсветку — даже если такой чип был в разметке изначально.
    function upgradeSource(html, saved) {
        const box = document.createElement('div');
        box.innerHTML = html;

        Array.prototype.forEach.call(box.querySelectorAll('.topic[data-topic]:not(a)'), function (chip) {
            const topic = saved[normalize(chip.dataset.topic)];
            if (!topic) return;

            const classes = chip.className.indexOf('topic--new') === -1
                ? chip.className + ' topic--new'
                : chip.className;

            chip.replaceWith(pageLink(topic, classes));
        });

        return box.innerHTML;
    }

    // Темы, которых нет в разметке, добавляем в первую строку.
    function extrasMarkup(saved) {
        return Object.keys(saved)
            .map(function (key) { return saved[key]; })
            .filter(function (topic) {
                return baseTitles.indexOf(normalize(topic.title)) === -1;
            })
            .slice(0, EXTRAS_LIMIT)
            .map(function (topic) {
                const item = document.createElement('li');
                item.append(pageLink(topic, 'topic topic--new'));
                return item.outerHTML;
            })
            .join('');
    }

    function rebuild() {
        const saved = savedByTitle();
        const extra = extrasMarkup(saved);

        tracks.forEach(function (track, index) {
            const source = upgradeSource(sources[index], saved);
            build(track, index === 0 ? source + extra : source);
        });
    }

    rebuild();

    let resizeTimer;
    window.addEventListener('resize', function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            rebuild();
        }, 200);
    });

    const input = document.querySelector('.search-input');

    // Делегирование: один обработчик работает и для клонов.
    marquee.addEventListener('click', function (event) {
        // У тем-ссылок переход выполняет сам браузер — не перехватываем.
        if (event.target.closest('a.topic')) return;

        const chip = event.target.closest('.topic');
        if (!chip || !input) return;

        // Выбранная тема подсвечивается, остальные гаснут.
        Array.prototype.forEach.call(
            marquee.querySelectorAll('.topic.is-active'),
            function (active) { active.classList.remove('is-active'); }
        );
        chip.classList.add('is-active');

        input.value = chip.dataset.topic || chip.textContent.trim();
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);

        // На случай, если появятся слушатели input (подсказки и т.п.).
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // История обучения изменилась — обновляем чипы новых тем.
    document.addEventListener('omnisearch:topics-changed', rebuild);
})();

// Клик по любой области формы (включая отступы) ставит курсор в поле ввода.
(function () {
    const form = document.querySelector('.search-form');
    if (!form) return;

    const input = form.querySelector('.search-input');

    form.addEventListener('click', function (event) {
        if (!input) return;

        // Кнопка, ссылки и само поле обрабатывают клик сами — не мешаем.
        if (event.target.closest('button, a, label, input')) return;

        input.focus();
    });
})();
// ИИ-ассистент вынесен в config.js (ключ и модель) и assistant.js (виджет).

