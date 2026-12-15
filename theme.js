// Переключатель темы: ручной выбор в localStorage + следование теме браузера.
(function () {
    const KEY = 'omnisearch:theme';
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    function stored() {
        try {
            const value = localStorage.getItem(KEY);
            return value === 'light' || value === 'dark' ? value : '';
        } catch (error) {
            return '';
        }
    }

    function save(value) {
        try {
            localStorage.setItem(KEY, value);
        } catch (error) {
            /* приватный режим — просто живём без сохранения */
        }
    }

    // Тема по умолчанию: сохранённый выбор, иначе системная.
    function current() {
        return stored() || (media.matches ? 'dark' : 'light');
    }

    // Логотип подбирается так же, как цвета: <source> с тёмным вариантом
    // включается через media, поэтому ручную тему дублируем в его media.
    function applyLogo(theme) {
        const sources = document.querySelectorAll('.site-logo picture source');
        Array.prototype.forEach.call(sources, function (source) {
            source.setAttribute('media', theme === 'dark' ? 'all' : 'not all');
        });
    }

    function apply(theme) {
        root.dataset.theme = theme;
        applyLogo(theme);
    }

    // Ставим тему сразу, ещё до отрисовки, чтобы не мигало белым.
    apply(current());

    function syncButton(button) {
        const theme = root.dataset.theme === 'dark' ? 'dark' : 'light';
        const next = theme === 'dark' ? 'светлую' : 'тёмную';
        button.setAttribute('aria-label', 'Включить ' + next + ' тему');
        button.setAttribute('title', 'Включить ' + next + ' тему');
    }

    document.addEventListener('DOMContentLoaded', function () {
        const button = document.getElementById('theme-toggle');

        // Логотипы к этому моменту уже в DOM — синхронизируем вариант.
        applyLogo(root.dataset.theme === 'dark' ? 'dark' : 'light');

        if (button) {
            syncButton(button);
            button.addEventListener('click', function () {
                const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
                save(next);
                apply(next);
                syncButton(button);
            });
        }
    });

    // Если пользователь ещё не выбирал тему вручную — следуем за системой.
    const onSystemChange = function (event) {
        if (stored()) return;
        apply(event.matches ? 'dark' : 'light');
    };

    if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', onSystemChange);
    } else if (typeof media.addListener === 'function') {
        media.addListener(onSystemChange);
    }
})();
