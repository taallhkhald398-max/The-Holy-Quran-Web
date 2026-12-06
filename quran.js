(() => {
    "use strict";

    const apiRoot = "https://api.alquran.cloud/v1";
    const surahList = document.getElementById("surah-list");
    const surahSearch = document.getElementById("surah-search");
    const verseSearch = document.getElementById("verse-search");
    const versesElement = document.getElementById("verses");
    const statusMessage = document.getElementById("status-message");
    const surahHeading = document.getElementById("surah-heading");
    const reciterSelect = document.getElementById("reciter-select");
    const recitationAudio = document.getElementById("recitation-audio");
    const audioStatus = document.getElementById("audio-status");
    const tafsirSelect = document.getElementById("tafsir-select");
    const basmala = document.getElementById("basmala");
    const verseTools = document.getElementById("verse-tools");
    const chapterNavigation = document.getElementById("chapter-navigation");
    const savedToggle = document.getElementById("saved-toggle");
    const savedCount = document.getElementById("saved-count");
    const readingPosition = document.getElementById("reading-position");
    const formatter = new Intl.NumberFormat("ar-EG");
    const storageKeys = {
        bookmarks: "wird-quran-bookmarks",
        lastRead: "wird-quran-last-read",
        fontSize: "wird-quran-font-size",
        reciter: "wird-quran-reciter",
        tafsir: "wird-quran-tafsir"
    };

    let surahs = [];
    let currentSurah = null;
    let currentAyahs = [];
    let isShowingBookmarks = false;
    let fontSize = readFontSize();
    let loadSequence = 0;
    let audioSequence = 0;
    const tafsirCache = new Map();
    const tafsirLoadPromises = new Map();
    const offlineTafsirEditions = new Set(["ar.muyassar"]);

    function readStorage(key, fallback) {
        try {
            const value = localStorage.getItem(key);
            return value === null ? fallback : value;
        } catch (error) {
            console.error("تعذر قراءة بيانات الحفظ المحلية.", error);
            return fallback;
        }
    }

    function writeStorage(key, value) {
        try {
            localStorage.setItem(key, value);
            if (key === storageKeys.lastRead) {
                localStorage.setItem("wird-quran-last-read-changed", String(Date.now()));
            }
            if (key === storageKeys.lastRead || key === storageKeys.bookmarks) {
                window.dispatchEvent(new CustomEvent("wird:progress-changed"));
            }
        } catch (error) {
            console.error("تعذر حفظ البيانات على هذا الجهاز.", error);
            showStatus("تعذر حفظ البيانات على هذا الجهاز. يمكنك متابعة القراءة دون الحفظ.", true);
        }
    }

    function readFontSize() {
        const stored = Number(readStorage(storageKeys.fontSize, "32"));
        return Number.isFinite(stored) ? Math.min(44, Math.max(22, stored)) : 32;
    }

    function readBookmarks() {
        try {
            const parsed = JSON.parse(readStorage(storageKeys.bookmarks, "[]"));
            return Array.isArray(parsed) ? parsed : [];
        } catch (error) {
            console.error("بيانات الآيات المحفوظة غير صالحة.", error);
            return [];
        }
    }

    function showStatus(message, isError = false) {
        statusMessage.textContent = message;
        statusMessage.classList.toggle("is-error", isError);
        statusMessage.hidden = false;
    }

    function hideStatus() {
        statusMessage.hidden = true;
        statusMessage.classList.remove("is-error");
    }

    async function requestJson(url, description = "البيانات") {
        let response;
        try {
            response = await fetch(url, { headers: { Accept: "application/json" } });
        } catch (error) {
            throw new Error("تعذر الاتصال بالإنترنت. تحقق من الاتصال ثم أعد المحاولة.");
        }
        if (!response.ok) {
            throw new Error(`تعذر تحميل ${description} (رمز الاستجابة ${response.status}).`);
        }
        const result = await response.json();
        if (result.code !== 200 || !result.data) {
            throw new Error(`استجاب مصدر ${description} ببيانات غير متوقعة.`);
        }
        return result.data;
    }

    function renderSurahList(filter = "") {
        const normalizedFilter = normalizeArabic(filter);
        const matches = surahs.filter((surah) =>
            normalizeArabic(`${surah.name} ${surah.number}`).includes(normalizedFilter)
        );
        surahList.replaceChildren();
        if (matches.length === 0) {
            const empty = document.createElement("p");
            empty.className = "muted-message";
            empty.textContent = "لم يتم العثور على سورة بهذا الاسم أو الرقم.";
            surahList.append(empty);
            return;
        }

        const fragment = document.createDocumentFragment();
        for (const surah of matches) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "surah-option";
            button.setAttribute("role", "option");
            button.setAttribute(
                "aria-selected",
                String(Boolean(currentSurah && currentSurah.number === surah.number))
            );
            button.addEventListener("click", () => {
                isShowingBookmarks = false;
                loadSurah(surah.number);
            });
            tafsirSelect.addEventListener("change", () => {
                writeStorage(storageKeys.tafsir, tafsirSelect.value);
                if (!isShowingBookmarks && currentSurah) {
                    renderVerses(currentAyahs, currentSurah, verseSearch.value);
                }
            });
            reciterSelect.addEventListener("change", () => {
                writeStorage(storageKeys.reciter, reciterSelect.value);
                if (currentSurah) loadRecitation(currentSurah.number);
            });
            recitationAudio.addEventListener("error", () => {
                if (!recitationAudio.hidden && recitationAudio.currentSrc) {
                    audioStatus.textContent = "تعذر تشغيل ملف التلاوة. تحقق من الاتصال ثم اختر القارئ أو السورة مجددًا.";
                }
            });

            const number = document.createElement("span");
            number.className = "surah-number";
            const numberText = document.createElement("span");
            numberText.textContent = formatter.format(surah.number);
            number.append(numberText);

            const name = document.createElement("span");
            name.className = "surah-option-name";
            name.textContent = surah.name.replace(/^سُورَةُ\s*/u, "");

            const count = document.createElement("span");
            count.className = "surah-option-count";
            count.textContent = `${formatter.format(surah.numberOfAyahs)} آية`;

            button.append(number, name, count);
            fragment.append(button);
        }
        surahList.append(fragment);
    }

    function renderSurahHeading(surah) {
        document.getElementById("current-surah-name").textContent = surah.name.replace(/^سُورَةُ\s*/u, "");
        const revelation = surah.revelationType === "Meccan" ? "مكية" : "مدنية";
        document.getElementById("current-surah-details").textContent =
            `${formatter.format(surah.number)} · ${revelation} · ${formatter.format(surah.numberOfAyahs)} آية`;
        surahHeading.hidden = false;
        basmala.hidden = surah.number === 1 || surah.number === 9;
        chapterNavigation.hidden = false;
        document.getElementById("previous-surah").disabled = surah.number === 1;
        document.getElementById("next-surah").disabled = surah.number === 114;
        verseTools.hidden = false;
        verseSearch.value = "";
        audioStatus.textContent = "";
        recitationAudio.hidden = false;
    }

    function bookmarkKey(surahNumber, ayahNumber) {
        return `${surahNumber}:${ayahNumber}`;
    }

    function renderAyah(surah, ayah, text = ayah.text) {
        const article = document.createElement("article");
        article.className = "verse-card";
        article.id = `آية-${surah.number}-${ayah.numberInSurah}`;

        const paragraph = document.createElement("p");
        paragraph.className = "verse-text";
        paragraph.textContent = text;

        const footer = document.createElement("div");
        footer.className = "verse-footer";
        const number = document.createElement("span");
        number.className = "verse-number";
        number.textContent = formatter.format(ayah.numberInSurah);

        const button = document.createElement("button");
        button.type = "button";
        button.className = "bookmark-button";
        button.dataset.surahNumber = String(surah.number);
        button.dataset.ayahNumber = String(ayah.numberInSurah);
        button.setAttribute(
            "aria-pressed",
            String(readBookmarks().some(
                (item) => bookmarkKey(item.surahNumber, item.ayahNumber) ===
                    bookmarkKey(surah.number, ayah.numberInSurah)
            ))
        );
        button.textContent = button.getAttribute("aria-pressed") === "true"
            ? "★ محفوظة"
            : "☆ احفظ الآية";
        const tafsirButton = document.createElement("button");
        tafsirButton.type = "button";
        tafsirButton.className = "tafsir-button";
        tafsirButton.dataset.surahNumber = String(surah.number);
        tafsirButton.dataset.ayahNumber = String(ayah.numberInSurah);
        tafsirButton.textContent = "المعنى والتفسير";
        tafsirButton.setAttribute("aria-expanded", "false");
        const actions = document.createElement("div");
        actions.className = "verse-actions";
        actions.append(tafsirButton, button);
        const tafsirPanel = document.createElement("div");
        tafsirPanel.className = "tafsir-panel";
        tafsirPanel.hidden = true;
        tafsirPanel.setAttribute("role", "status");
        footer.append(number, actions);
        article.append(paragraph, footer, tafsirPanel);
        versesElement.append(article);
    }

    function renderVerses(ayahs, surah = currentSurah, query = "") {
        versesElement.replaceChildren();
        const normalizedQuery = normalizeArabic(query);
        const numericQuery = /^\d+$/u.test(normalizedQuery) ? Number(normalizedQuery) : null;
        const filtered = normalizedQuery
            ? ayahs.filter((ayah) => numericQuery !== null
                ? ayah.numberInSurah === numericQuery
                : normalizeArabic(ayah.text).includes(normalizedQuery))
            : ayahs;
        if (filtered.length === 0) {
            const empty = document.createElement("p");
            empty.className = "message-inline";
            empty.textContent = normalizedQuery
                ? "لا توجد آية مطابقة في هذه السورة."
                : "لا توجد آيات محفوظة بعد. اضغط «احفظ الآية» لإضافتها هنا.";
            versesElement.append(empty);
            return;
        }
        for (const ayah of filtered) {
            renderAyah(surah, ayah);
        }
        if (normalizedQuery && filtered.length === 1 && surah) {
            const card = document.getElementById(`آية-${surah.number}-${filtered[0].numberInSurah}`);
            const panel = card?.querySelector(".tafsir-panel");
            if (panel) {
                panel.hidden = false;
                card.querySelector(".tafsir-button")?.setAttribute("aria-expanded", "true");
                loadTafsir(surah.number, filtered[0].numberInSurah, panel);
            }
        }
    }

    function selectedTafsirName() {
        return tafsirSelect.selectedOptions[0]?.textContent || "التفسير";
    }

    function loadTafsirEdition(edition) {
        const cachedEdition = window.WIRD_TAFSIR_DATA?.[edition];
        if (cachedEdition) return Promise.resolve(cachedEdition);

        let pending = tafsirLoadPromises.get(edition);
        if (pending) return pending;

        pending = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = `data/tafsir-${edition}.js`;
            script.onload = () => {
                const data = window.WIRD_TAFSIR_DATA?.[edition];
                if (!Array.isArray(data) || data.length !== 114) {
                    reject(new Error("ملف التفسير المحلي غير مكتمل."));
                    return;
                }
                resolve(data);
            };
            script.onerror = () => {
                reject(new Error("تعذر تحميل ملف التفسير المحلي."));
            };
            document.head.append(script);
        });
        tafsirLoadPromises.set(edition, pending);
        pending.catch(() => tafsirLoadPromises.delete(edition));
        return pending;
    }

    async function loadTafsir(surahNumber, ayahNumber, panel) {
        const edition = tafsirSelect.value;
        const cacheKey = `${edition}:${surahNumber}:${ayahNumber}`;
        panel.replaceChildren();
        const loading = document.createElement("p");
        loading.className = "tafsir-loading";
        loading.textContent = "جارٍ تحميل التفسير…";
        panel.append(loading);

        try {
            let text = tafsirCache.get(cacheKey);
            if (!text) {
                if (offlineTafsirEditions.has(edition)) {
                    const data = await loadTafsirEdition(edition);
                    text = data[surahNumber - 1]?.[ayahNumber - 1];
                } else {
                    const data = await requestJson(
                        `${apiRoot}/ayah/${surahNumber}:${ayahNumber}/${encodeURIComponent(edition)}`,
                        "التفسير"
                    );
                    text = data.text;
                }
                if (typeof text !== "string" || !text.trim()) {
                    throw new Error("لم يتوفر نص التفسير لهذه الآية.");
                }
                tafsirCache.set(cacheKey, text);
            }
            if (!panel.isConnected) return;
            const heading = document.createElement("strong");
            heading.textContent = selectedTafsirName();
            const textElement = document.createElement("p");
            textElement.textContent = text;
            panel.replaceChildren(heading, textElement);
        } catch (error) {
            if (!panel.isConnected) return;
            const message = document.createElement("p");
            message.className = "tafsir-error";
            message.textContent = error.message || "تعذر تحميل التفسير. أعد المحاولة.";
            panel.replaceChildren(message);
            console.error("فشل تحميل تفسير الآية.", error);
        }
    }

    async function loadRecitation(surahNumber) {
        const sequence = ++audioSequence;
        recitationAudio.pause();
        recitationAudio.removeAttribute("src");
        recitationAudio.load();
        audioStatus.textContent = "جارٍ تجهيز التلاوة…";
        try {
            const data = await requestJson(
                `${apiRoot}/surah/${surahNumber}/${encodeURIComponent(reciterSelect.value)}`,
                "التلاوة"
            );
            if (sequence !== audioSequence) return;
            if (typeof data.audio !== "string" || !data.audio) {
                throw new Error("لا يتوفر ملف للسورة كاملة مع هذا القارئ.");
            }
            recitationAudio.src = data.audio;
            recitationAudio.load();
            const surahName = currentSurah?.name.replace(/^سُورَةُ\s*/u, "") || "";
            audioStatus.textContent = `ملف سورة ${surahName} كاملة بصوت ${reciterSelect.selectedOptions[0].textContent}. اضغط تشغيل للاستماع.`;
        } catch (error) {
            if (sequence !== audioSequence) return;
            audioStatus.textContent = error.message || "تعذر تجهيز التلاوة.";
            console.error("فشل تجهيز تلاوة السورة.", error);
        }
    }

    function updateSavedCount() {
        savedCount.textContent = formatter.format(readBookmarks().length);
    }

    async function loadSurah(number, restoreScroll = false, preloadedData = null) {
        const surah = surahs.find((item) => item.number === number);
        if (!surah) return;

        const savedPosition = restoreScroll ? parseLastRead() : null;
        const sequence = ++loadSequence;
        audioSequence += 1;
        recitationAudio.pause();
        recitationAudio.removeAttribute("src");
        recitationAudio.load();
        audioStatus.textContent = "جارٍ فتح السورة وتجهيز التلاوة…";
        isShowingBookmarks = false;
        currentSurah = surah;
        readingPosition.textContent = `موضع القراءة: سورة ${surah.name.replace(/^سُورَةُ\s*/u, "")}`;
        renderSurahList(surahSearch.value);
        renderSurahHeading(surah);
        versesElement.replaceChildren();
        showStatus(`جارٍ تحميل سورة ${surah.name.replace(/^سُورَةُ\s*/u, "")}…`);

        try {
            const data = preloadedData || window.WIRD_QURAN_DATA?.surahs[number - 1];
            if (!data) {
                throw new Error("لم يتم العثور على بيانات السورة في النسخة المحلية.");
            }
            if (sequence !== loadSequence) return;
            if (!Array.isArray(data.ayahs) || data.ayahs.length !== surah.numberOfAyahs) {
                throw new Error(`عدد آيات سورة ${surah.name} لا يطابق بيانات الفهرس.`);
            }
            currentAyahs = data.ayahs;
            renderVerses(currentAyahs);
            hideStatus();
            loadRecitation(number);
            const position = {
                surahNumber: surah.number,
                surahName: surah.name,
                ayahNumber: 1
            };
            writeStorage(storageKeys.lastRead, JSON.stringify(position));
            if (savedPosition && savedPosition.surahNumber === surah.number) {
                const ayahNumber = Math.min(surah.numberOfAyahs, savedPosition.ayahNumber);
                if (ayahNumber > 0) {
                    const target = document.getElementById(`آية-${surah.number}-${ayahNumber}`);
                    target?.scrollIntoView({ block: "center" });
                    position.ayahNumber = ayahNumber;
                    writeStorage(storageKeys.lastRead, JSON.stringify(position));
                }
            }
        } catch (error) {
            if (sequence !== loadSequence) return;
            console.error("فشل تحميل السورة.", error);
            showStatus(error.message || "حدث خطأ أثناء تحميل السورة.", true);
        }
    }

    function parseLastRead() {
        try {
            const value = JSON.parse(readStorage(storageKeys.lastRead, "null"));
            return value && Number.isInteger(value.surahNumber) &&
                Number.isInteger(value.ayahNumber) ? value : null;
        } catch (error) {
            console.error("موضع القراءة المحفوظ غير صالح.", error);
            return null;
        }
    }

    function normalizeArabic(value) {
        return value
            .normalize("NFKD")
            .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu, "")
            .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660))
            .replace(/[۰-۹]/gu, (digit) => String(digit.charCodeAt(0) - 0x06f0))
            .replace(/[ٱأإآ]/gu, "ا")
            .replace(/ى/gu, "ي")
            .toLocaleLowerCase("ar")
            .trim();
    }

    function showBookmarks() {
        audioSequence += 1;
        recitationAudio.pause();
        recitationAudio.removeAttribute("src");
        recitationAudio.load();
        audioStatus.textContent = "";
        const bookmarks = readBookmarks();
        if (bookmarks.length === 0) {
            isShowingBookmarks = true;
            currentSurah = null;
            renderSurahList(surahSearch.value);
            surahHeading.hidden = true;
            basmala.hidden = true;
            verseTools.hidden = true;
            chapterNavigation.hidden = true;
            readingPosition.textContent = "الآيات المحفوظة";
            hideStatus();
            renderVerses([], null);
            return;
        }

        isShowingBookmarks = true;
        currentSurah = null;
        renderSurahList(surahSearch.value);
        surahHeading.hidden = true;
        basmala.hidden = true;
        verseTools.hidden = true;
        chapterNavigation.hidden = true;
        readingPosition.textContent = "الآيات المحفوظة";
        hideStatus();
        versesElement.replaceChildren();
        for (const item of bookmarks) {
            const surah = {
                number: item.surahNumber,
                name: item.surahName
            };
            const ayah = {
                text: item.text,
                numberInSurah: item.ayahNumber
            };
            renderAyah(surah, ayah);
        }
    }

    function toggleBookmark(surahNumber, ayahNumber) {
        const existing = readBookmarks();
        const key = bookmarkKey(surahNumber, ayahNumber);
        const isSaved = existing.some(
            (item) => bookmarkKey(item.surahNumber, item.ayahNumber) === key
        );
        const updated = isSaved
            ? existing.filter(
                (item) => bookmarkKey(item.surahNumber, item.ayahNumber) !== key
            )
            : (() => {
                const surah = surahs.find((item) => item.number === surahNumber);
                const ayah = currentAyahs.find((item) => item.numberInSurah === ayahNumber);
                if (!surah || !ayah) {
                    showStatus("تعذر العثور على الآية لحفظها.", true);
                    return existing;
                }
                return [...existing, {
                    surahNumber,
                    surahName: surah.name,
                    ayahNumber,
                    text: ayah.text
                }];
            })();
        writeStorage(storageKeys.bookmarks, JSON.stringify(updated));
        updateSavedCount();
        if (isShowingBookmarks) {
            showBookmarks();
        } else {
            renderVerses(currentAyahs, currentSurah, verseSearch.value);
        }
    }

    function setFontSize(nextSize) {
        fontSize = Math.min(44, Math.max(22, nextSize));
        document.documentElement.style.setProperty("--quran-size", `${fontSize}px`);
        writeStorage(storageKeys.fontSize, String(fontSize));
    }

    async function initialize() {
        setFontSize(fontSize);
        updateSavedCount();
        const savedReciter = readStorage(storageKeys.reciter, reciterSelect.value);
        if ([...reciterSelect.options].some((option) => option.value === savedReciter)) {
            reciterSelect.value = savedReciter;
        }
        const savedTafsir = readStorage(storageKeys.tafsir, tafsirSelect.value);
        if ([...tafsirSelect.options].some((option) => option.value === savedTafsir)) {
            tafsirSelect.value = savedTafsir;
        }
        const lastRead = parseLastRead();
        try {
            const offlineData = window.WIRD_QURAN_DATA;
            if (!Array.isArray(offlineData?.surahs) || offlineData.surahs.length !== 114) {
                throw new Error("ملف القرآن المحلي غير موجود أو غير مكتمل.");
            }
            surahs = offlineData.surahs.map((surah) => ({
                number: surah.number,
                name: surah.name,
                englishName: surah.englishName,
                revelationType: surah.revelationType,
                numberOfAyahs: surah.ayahs.length
            }));
            document.getElementById("surah-total").textContent =
                `${formatter.format(surahs.length)} سورة`;
            renderSurahList();
            const savedSurahNumber = lastRead?.surahNumber || 1;
            const surahNumber = savedSurahNumber >= 1 && savedSurahNumber <= 114
                ? savedSurahNumber
                : 1;
            const initialSurah = offlineData.surahs[surahNumber - 1];
            if (!Array.isArray(initialSurah?.ayahs) ||
                initialSurah.ayahs.length !== surahs[surahNumber - 1]?.numberOfAyahs) {
                throw new Error("بيانات السورة المحلية غير مكتملة.");
            }
            await loadSurah(surahNumber, Boolean(lastRead), initialSurah);
        } catch (error) {
            console.error("فشل تحميل فهرس القرآن الكريم.", error);
            showStatus(error.message || "تعذر تحميل فهرس القرآن الكريم.", true);
            surahList.replaceChildren();
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "surah-option";
            retry.textContent = "إعادة المحاولة";
            retry.addEventListener("click", initialize);
            surahList.append(retry);
        }
    }

    surahSearch.addEventListener("input", () => renderSurahList(surahSearch.value));
    verseSearch.addEventListener("input", () => {
        if (!isShowingBookmarks) {
            renderVerses(currentAyahs, currentSurah, verseSearch.value);
            document.getElementById("clear-search").hidden = !verseSearch.value;
        }
    });
    document.getElementById("clear-search").addEventListener("click", () => {
        verseSearch.value = "";
        renderVerses(currentAyahs);
        document.getElementById("clear-search").hidden = true;
        verseSearch.focus();
    });
    document.getElementById("previous-surah").addEventListener("click", () => {
        if (currentSurah && currentSurah.number > 1) loadSurah(currentSurah.number - 1);
    });
    document.getElementById("next-surah").addEventListener("click", () => {
        if (currentSurah && currentSurah.number < 114) loadSurah(currentSurah.number + 1);
    });
    document.getElementById("font-smaller").addEventListener("click", () => setFontSize(fontSize - 2));
    document.getElementById("font-larger").addEventListener("click", () => setFontSize(fontSize + 2));
    savedToggle.addEventListener("click", () => {
        if (isShowingBookmarks) {
            isShowingBookmarks = false;
            loadSurah(currentSurah?.number || parseLastRead()?.surahNumber || 1);
        } else {
            showBookmarks();
        }
    });
    versesElement.addEventListener("click", (event) => {
        const button = event.target.closest(".tafsir-button");
        if (!button) return;
        const panel = button.closest(".verse-card").querySelector(".tafsir-panel");
        const shouldShow = panel.hidden;
        panel.hidden = !shouldShow;
        button.setAttribute("aria-expanded", String(shouldShow));
        if (shouldShow) {
            loadTafsir(Number(button.dataset.surahNumber), Number(button.dataset.ayahNumber), panel);
        }
    });
    versesElement.addEventListener("click", (event) => {
        const button = event.target.closest(".bookmark-button");
        if (!button) return;
        toggleBookmark(Number(button.dataset.surahNumber), Number(button.dataset.ayahNumber));
    });
    versesElement.addEventListener("click", (event) => {
        const card = event.target.closest(".verse-card");
        if (!card) return;
        const bookmark = card.querySelector(".bookmark-button");
        const surahNumber = Number(bookmark?.dataset.surahNumber);
        const ayahNumber = Number(bookmark?.dataset.ayahNumber);
        if (!surahNumber || !ayahNumber) return;
        const surah = surahs.find((item) => item.number === surahNumber);
        writeStorage(storageKeys.lastRead, JSON.stringify({
            surahNumber,
            surahName: surah?.name || "",
            ayahNumber
        }));
        readingPosition.textContent =
            `موضع القراءة: سورة ${surah?.name.replace(/^سُورَةُ\s*/u, "") || ""}، آية ${formatter.format(ayahNumber)}`;
    });

    function initializeProgressSync() {
        if (!window.supabase?.createClient || !window.WIRD_SUPABASE_CONFIG?.url ||
            !window.WIRD_SUPABASE_CONFIG?.publishableKey || !window.WirdProgressSync?.create) {
            return;
        }
        try {
            const client = window.supabase.createClient(
                window.WIRD_SUPABASE_CONFIG.url,
                window.WIRD_SUPABASE_CONFIG.publishableKey
            );
            window.WirdProgressSync.create(client, () => {
                showStatus("تعذرت مزامنة محفوظاتك مع الحساب. ستظل قراءتك محفوظة على هذا الجهاز.", true);
            });
            window.addEventListener("wird:progress-synced", () => {
                updateSavedCount();
                if (isShowingBookmarks) {
                    showBookmarks();
                } else if (currentSurah) {
                    renderVerses(currentAyahs, currentSurah, verseSearch.value);
                }
            });
        } catch (error) {
            console.error("تعذر إعداد مزامنة تقدم القراءة.", error);
        }
    }

    window.addEventListener("load", initializeProgressSync, { once: true });
    initialize();
})();
