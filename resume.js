// Блок «Продолжить обучение» на главной: незавершённые программы и прогресс.
(function () {
    const box = document.getElementById('resume');
    const list = document.getElementById('resume-list');
    if (!box || !list) return;

    const store = window.TopicsStore;
    if (!store) return;

    const KEY_PREFIX = 'omnisearch:progress:';

    function readProgress(slug) {
        try {
            const raw = localStorage.getItem(KEY_PREFIX + slug);
            const data = raw ? JSON.parse(raw) : [];
            return Array.isArray(data) ? data : [];
        } catch (error) {
            return [];
        }
    }

    function hasProgress(slug) {
        try {
            return localStorage.getItem(KEY_PREFIX + slug) !== null;
        } catch (error) {
            return false;
        }
    }

    // Сколько этапов в программе — по заголовкам её HTML.
    function totalStages(html) {
        try {
            const doc = new DOMParser().parseFromString(
                '<div>' + (html || '') + '</div>',
                'text/html'
            );
            const root = doc.body && doc.body.firstElementChild;
            return root ? root.querySelectorAll('h2, h3').length : 0;
        } catch (error) {
            return 0;
        }
    }

    function nextUnfinished(set, total) {
        for (let i = 0; i < total; i++) {
            if (!set[i]) return i;
        }
        return -1;
    }

    function render() {
        const items = store.list()
            .filter(function (topic) { return hasProgress(topic.slug); })
            .map(function (topic) {
                const total = totalStages(topic.html);
                if (!total) return null;

                const set = {};
                readProgress(topic.slug).forEach(function (index) {
                    const num = Number(index);
                    if (num >= 0 && num < total) set[num] = true;
                });

                const done = Object.keys(set).length;
                return { topic: topic, total: total, done: done, set: set };
            })
            .filter(function (item) {
                return item && item.done > 0 && item.done < item.total;
            })
            .slice(0, 3);

        list.textContent = '';

        if (!items.length) {
            box.hidden = true;
            return;
        }

        items.forEach(function (item) {
            const next = nextUnfinished(item.set, item.total);

            const li = document.createElement('li');
            li.className = 'resume__item';

            const link = document.createElement('a');
            link.className = 'resume__link';
            link.href = 'topic.html?t=' + encodeURIComponent(item.topic.slug) +
                (next >= 0 ? '#stage-' + (next + 1) : '');
            link.textContent = item.topic.title;

            const count = document.createElement('span');
            count.className = 'resume__text';
            count.textContent = item.done + ' из ' + item.total;

            const track = document.createElement('div');
            track.className = 'resume__track';

            const fill = document.createElement('div');
            fill.className = 'resume__fill';
            fill.style.width = (item.done / item.total) * 100 + '%';

            track.append(fill);
            li.append(link, count, track);
            list.append(li);
        });

        box.hidden = false;
    }

    render();

    // История изменилась на этой странице (удаление темы) — пересчитать.
    document.addEventListener('omnisearch:topics-changed', render);

    // Прогресс или история обновились в другой вкладке.
    window.addEventListener('storage', function (event) {
        if (!event.key ||
            event.key.indexOf(KEY_PREFIX) === 0 ||
            event.key === 'omnisearch:topics') {
            render();
        }
    });
})();
