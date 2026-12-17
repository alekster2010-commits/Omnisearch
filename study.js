// Прогресс изучения: отмечаем этапы как пройденные, помним в localStorage.
(function () {
    const page = document.querySelector('.page');
    if (!page) return;

    const levels = Array.prototype.slice.call(page.querySelectorAll('.level'));
    if (!levels.length) return;

    const study = page.querySelector('.study') || page;

    // Ключ уникален для каждой программы: слаг из ?t=, data-study или путь.
    function keyOf() {
        const slug = new URLSearchParams(window.location.search).get('t');
        return 'omnisearch:progress:' +
            (document.body.dataset.study || slug || window.location.pathname);
    }

    const KEY = keyOf();

    function read() {
        try {
            const raw = localStorage.getItem(KEY);
            const data = raw ? JSON.parse(raw) : [];
            return Array.isArray(data) ? data : [];
        } catch (error) {
            return [];
        }
    }

    function write(done) {
        try {
            localStorage.setItem(KEY, JSON.stringify(done));
        } catch (error) {
            /* приватный режим — прогресс не сохраняем */
        }
    }

    const done = {};
    read().forEach(function (index) { done[index] = true; });

    // --- Полоса прогресса ---
    const bar = document.createElement('div');
    bar.className = 'study-progress';

    const track = document.createElement('div');
    track.className = 'study-progress__track';

    const fill = document.createElement('div');
    fill.className = 'study-progress__fill';

    const text = document.createElement('span');
    text.className = 'study-progress__text';
    text.setAttribute('aria-live', 'polite');

    track.append(fill);
    bar.append(track, text);
    study.prepend(bar);

    function totals() {
        return { done: Object.keys(done).length, all: levels.length };
    }

    function update() {
        const totalsNow = totals();
        const percent = totalsNow.all ? (totalsNow.done / totalsNow.all) * 100 : 0;
        fill.style.width = percent + '%';
        text.textContent = totalsNow.done + ' из ' + totalsNow.all;
    }

    levels.forEach(function (level, index) {
        const label = document.createElement('label');
        label.className = 'level__toggle';

        const check = document.createElement('input');
        check.type = 'checkbox';
        check.className = 'level__check';
        check.setAttribute('aria-label', 'Отметить этап как изученный');
        check.checked = !!done[index];

        label.append(check);
        level.prepend(label);
        level.classList.toggle('is-done', !!done[index]);

        check.addEventListener('change', function () {
            if (check.checked) done[index] = true;
            else delete done[index];

            level.classList.toggle('is-done', check.checked);
            write(Object.keys(done).map(Number));
            update();
        });
    });

    update();
})();
