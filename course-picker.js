// Анкета «Подобрать курс»: ИИ собирает программу под интересы и график.
(function () {
    const openBtn = document.getElementById('picker-open');
    const dialog = document.getElementById('picker');
    if (!openBtn || !dialog) return;

    const form = document.getElementById('picker-form');
    const statusEl = document.getElementById('picker-status');
    const submitBtn = document.getElementById('picker-submit');
    const cancelBtn = document.getElementById('picker-cancel');
    const interestsEl = form.querySelector('[name="interests"]');

    let busy = false;

    function setStatus(text) {
        statusEl.textContent = text;
        statusEl.hidden = !text;
    }

    // Последние символы сгенерированной программы без HTML-тегов.
    function preview(html) {
        const text = String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        return text.slice(-160);
    }

    function open() {
        if (typeof dialog.showModal === 'function') {
            if (!dialog.open) dialog.showModal();
        } else {
            // Запасной вариант для старых браузеров без <dialog>.
            dialog.setAttribute('open', '');
        }

        setStatus('');
        setTimeout(function () { interestsEl.focus(); }, 50);
    }

    function close() {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
    }

    function buildPrompt(answers) {
        const hours = Number(answers.hours) || 2;
        const weekly = hours * 7;

        return 'Составь программу самостоятельного изучения по увлечениям пользователя: «' +
            answers.interests + '».\n\n' +
            'Пожелания пользователя:\n' +
            '- Желаемая длительность курса: ' + answers.duration + '.\n' +
            '- Доступное время: ' + hours + ' ч в день (примерно ' + weekly + ' ч в неделю).\n\n' +
            'Требования:\n' +
            '- Начни с одного вводного абзаца <p>: чему человек научится, почему программа ' +
            'подходит под его интересы и график.\n' +
            '- Дальше 5–8 этапов. Каждый этап — <h2> в формате «Этап N: Название (срок)», ' +
            'под ним <ul> с 3–5 конкретными ресурсами и практическими заданиями.\n' +
            '- Сумма сроков этапов должна соответствовать ' + answers.duration +
            ' при нагрузке ' + hours + ' ч в день.\n' +
            '- Если увлечений несколько, собери один связный маршрут, а не список несвязанных курсов.\n' +
            '- Указывай реальные бесплатные ресурсы: курсы, книги, документацию, YouTube-каналы.\n' +
            '- Пиши по-русски, конкретно и без воды.\n' +
            '- Верни только HTML: <p>, <h2>, <ul>, <li>, <strong>, <em>, <code>. ' +
            'Без <html>, <body>, <script>, <style> и без markdown.';
    }

    function courseTitle(interests) {
        const clean = String(interests).replace(/\s+/g, ' ').trim();
        const short = clean.length > 55
            ? clean.slice(0, 52).replace(/[\s,.;:–—-]+$/, '') + '…'
            : clean;

        return 'Курс: ' + short;
    }

    openBtn.addEventListener('click', open);

    cancelBtn.addEventListener('click', function () {
        if (busy) return;
        close();
    });

    // Пока идёт генерация, случайно закрыть окно нельзя.
    dialog.addEventListener('cancel', function (event) {
        if (busy) event.preventDefault();
    });

    dialog.addEventListener('click', function (event) {
        if (event.target === dialog && !busy) close();
    });

    form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (busy) return;

        const interests = interestsEl.value.trim();

        if (!interests) {
            setStatus('Напишите хотя бы одно увлечение.');
            interestsEl.focus();
            return;
        }

        const store = window.TopicsStore;

        if (!store || typeof store.createWithPrompt !== 'function') {
            setStatus('Подбор программы сейчас недоступен.');
            return;
        }

        const duration = form.elements.duration.value;
        const hours = form.elements.hours.value;

        busy = true;
        submitBtn.disabled = true;
        cancelBtn.disabled = true;
        setStatus('ИИ подбирает программу… Это может занять до минуты.');

        store.createWithPrompt(courseTitle(interests), buildPrompt({
            interests: interests,
            duration: duration,
            hours: hours
        }), function (html) {
            const snippet = preview(html);
            setStatus(snippet
                ? 'ИИ пишет программу: …' + snippet
                : 'ИИ подбирает программу… Это может занять до минуты.');
        }, function (text) {
            setStatus(text);
        }).then(function (topic) {
            window.location.href = 'topic.html?t=' + encodeURIComponent(topic.slug);
        }).catch(function (error) {
            console.error('Не удалось подобрать программу:', error);
            busy = false;
            submitBtn.disabled = false;
            cancelBtn.disabled = false;
            setStatus('Не получилось подобрать программу.' +
                (error && error.message ? ' ' + error.message : '') +
                ' Попробуйте ещё раз.');
        });
    });
})();
