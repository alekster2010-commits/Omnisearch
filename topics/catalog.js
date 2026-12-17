// Каталог: список сохранённых программ + экспорт/импорт резервной копии.
(function () {
    const listEl = document.getElementById('catalog-list');
    const savedBox = document.getElementById('catalog-saved');
    const emptyEl = document.getElementById('catalog-empty');
    if (!listEl || !savedBox) return;

    const store = window.TopicsStore;
    if (!store) return;

    const exportBtn = document.getElementById('catalog-export');
    const importBtn = document.getElementById('catalog-import');
    const fileInput = document.getElementById('catalog-file');
    const statusEl = document.getElementById('catalog-status');

    function setStatus(text) {
        if (!statusEl) return;
        statusEl.textContent = text;
        statusEl.hidden = !text;
    }

    function render() {
        const topics = store.list();

        listEl.textContent = '';

        topics.forEach(function (topic) {
            const item = document.createElement('li');

            const link = document.createElement('a');
            link.href = '../topic.html?t=' + encodeURIComponent(topic.slug);
            link.textContent = topic.title;

            const date = document.createElement('span');
            date.className = 'catalog__date';
            date.textContent = store.formatDate(topic.createdAt);

            item.append(link, date);
            listEl.append(item);
        });

        savedBox.hidden = topics.length === 0;
        if (emptyEl) emptyEl.hidden = topics.length > 0;
    }

    function download() {
        const data = store.exportData();
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = url;
        link.download = 'omnisearch-topics-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.append(link);
        link.click();
        link.remove();

        setTimeout(function () { URL.revokeObjectURL(url); }, 0);
        setStatus('Файл с темами сохранён.');
    }

    function onFile(event) {
        const file = event.target.files && event.target.files[0];
        if (!file) return;

        const reader = new FileReader();

        reader.onload = function () {
            try {
                const added = store.importData(String(reader.result));
                render();
                setStatus(added
                    ? 'Импортировано тем: ' + added + '.'
                    : 'Новых тем нет — всё уже есть в истории.');
            } catch (error) {
                setStatus('Не удалось импортировать: ' +
                    (error && error.message ? error.message : 'ошибка файла'));
            }
            event.target.value = '';
        };

        reader.onerror = function () {
            setStatus('Не удалось прочитать файл.');
            event.target.value = '';
        };

        reader.readAsText(file);
    }

    if (exportBtn) exportBtn.addEventListener('click', download);

    if (importBtn && fileInput) {
        importBtn.addEventListener('click', function () { fileInput.click(); });
        fileInput.addEventListener('change', onFile);
    }

    render();
})();
