(() => {
    "use strict";

    const categoryEndpoint = "https://www.hisnmuslim.com/api/ar";
    const firstCategoryNumber = 1;
    const lastCategoryNumber = 132;
    const batchSize = 8;
    const categorySelect = document.getElementById("adhkar-category");
    const searchInput = document.getElementById("adhkar-search");
    const list = document.getElementById("adhkar-list");
    const status = document.getElementById("adhkar-status");
    const audio = document.getElementById("adhkar-audio");
    const playerCard = document.getElementById("adhkar-player-card");
    const nowPlaying = document.getElementById("adhkar-now-playing");
    const formatter = new Intl.NumberFormat("ar-EG");
    const countsStorageKey = "wird-adhkar-counts";

    let categories = [];
    let failedEndpoints = [];
    const counts = readCounts();

    function readCounts() {
        try {
            const saved = JSON.parse(localStorage.getItem(countsStorageKey) || "{}");
            if (!saved || typeof saved !== "object" || Array.isArray(saved)) return new Map();
            return new Map(Object.entries(saved)
                .filter(([, count]) => Number.isInteger(count) && count >= 0));
        } catch (error) {
            console.error("تعذر قراءة أعداد الأذكار المحفوظة.", error);
            return new Map();
        }
    }

    function saveCounts() {
        try {
            localStorage.setItem(countsStorageKey, JSON.stringify(Object.fromEntries(counts)));
        } catch (error) {
            console.error("تعذر حفظ عداد الأذكار على هذا الجهاز.", error);
            status.textContent = "تعذر حفظ تقدم العداد على هذا الجهاز؛ يمكنك الاستمرار دون حفظه.";
        }
    }

    function getRepeatTarget(repeat) {
        if (typeof repeat === "number" && Number.isInteger(repeat) && repeat > 0) return repeat;
        if (typeof repeat !== "string") return null;
        const digitMatch = repeat.match(/\d+/u);
        if (digitMatch) {
            const number = Number(digitMatch[0]);
            return Number.isSafeInteger(number) && number > 0 ? number : null;
        }
        const normalized = normalizeArabic(repeat);
        const arabicNumberWords = [
            [/مائة|مئه|مئة|مائه/u, 100],
            [/سبعين/u, 70],
            [/ستين/u, 60],
            [/خمسين/u, 50],
            [/اربعين|اربعون/u, 40],
            [/ثلاثين|ثلاثون/u, 30],
            [/عشرين/u, 20],
            [/عشر(?:ة)?/u, 10],
            [/سبع(?:ة)?/u, 7],
            [/ست(?:ة)?/u, 6],
            [/خمس(?:ة)?/u, 5],
            [/اربع(?:ة)?/u, 4],
            [/ثلاث(?:ة)?/u, 3],
            [/اثنتين|اثنين|مرتين|مرتان/u, 2],
            [/مرة|واحد(?:ة)?/u, 1]
        ];
        return arabicNumberWords.find(([pattern]) => pattern.test(normalized))?.[1] || null;
    }

    async function fetchCategoryFile(number) {
        const response = await fetch(`${categoryEndpoint}/${number}.json`, {
            headers: { Accept: "application/json" }
        });
        if (!response.ok) {
            throw new Error(`تعذر تحميل الباب رقم ${number} (رمز الاستجابة ${response.status}).`);
        }
        const data = await response.json();
        if (!data || typeof data !== "object" || Array.isArray(data)) {
            throw new Error(`بيانات الباب رقم ${number} غير صالحة.`);
        }

        const entries = [];
        for (const [title, items] of Object.entries(data)) {
            if (!Array.isArray(items)) {
                throw new Error(`قائمة أذكار «${title}» غير صالحة.`);
            }
            for (const item of items) {
                if (typeof item.ARABIC_TEXT !== "string" || !item.ARABIC_TEXT.trim()) {
                    console.error(`تم تجاهل ذكر بلا نص عربي في الباب «${title}».`);
                    continue;
                }
                entries.push({
                    id: Number(item.ID),
                    title,
                    text: item.ARABIC_TEXT.trim(),
                    repeat: item.REPEAT,
                    audioUrl: typeof item.AUDIO === "string" ? item.AUDIO : ""
                });
            }
        }
        return entries;
    }

    async function loadCategories(numbers) {
        const batches = [];
        for (let index = 0; index < numbers.length; index += batchSize) {
            batches.push(numbers.slice(index, index + batchSize));
        }

        for (const batch of batches) {
            const results = await Promise.all(batch.map(async (number) => {
                try {
                    return { number, entries: await fetchCategoryFile(number) };
                } catch (error) {
                    console.error(`فشل تحميل ملف الأذكار رقم ${number}.`, error);
                    return { number, error };
                }
            }));

            for (const result of results) {
                if (result.error) {
                    failedEndpoints.push(result.number);
                    continue;
                }
                for (const entry of result.entries) {
                    categories.push(entry);
                }
            }
            status.textContent =
                `جارٍ تحميل أبواب الأذكار… ${formatter.format(categories.length)} ذكر`;
        }
    }

    function normalizeArabic(value) {
        return value.normalize("NFKD")
            .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu, "")
            .replace(/[ٱأإآ]/gu, "ا")
            .replace(/ى/gu, "ي")
            .toLocaleLowerCase("ar")
            .trim();
    }

    function renderCategoryOptions() {
        const titles = [...new Set(categories.map((item) => item.title))];
        categorySelect.replaceChildren();
        const allOption = document.createElement("option");
        allOption.value = "all";
        allOption.textContent = `كل الأبواب (${formatter.format(titles.length)})`;
        categorySelect.append(allOption);
        titles.forEach((title) => {
            const option = document.createElement("option");
            option.value = title;
            option.textContent = title;
            categorySelect.append(option);
        });
        categorySelect.disabled = false;
        searchInput.disabled = false;
    }

    function safeAudioUrl(value) {
        if (!value) return "";
        try {
            const url = new URL(value);
            if (url.hostname !== "www.hisnmuslim.com" || !url.pathname.startsWith("/audio/ar/")) {
                return "";
            }
            url.protocol = "https:";
            return url.href;
        } catch (error) {
            console.error("رابط صوت الذكر غير صالح.", error);
            return "";
        }
    }

    function createEntryCard(entry) {
        const card = document.createElement("article");
        card.className = "adhkar-card";

        const category = document.createElement("p");
        category.className = "adhkar-card-category";
        category.textContent = entry.title;

        const text = document.createElement("p");
        text.className = "adhkar-text";
        text.textContent = entry.text;

        const meta = document.createElement("div");
        meta.className = "adhkar-card-meta";
        const repeat = document.createElement("span");
        repeat.className = "adhkar-repeat";
        const target = getRepeatTarget(entry.repeat);
        repeat.textContent = target
            ? `العدد المطلوب: ${formatter.format(target)}`
            : typeof entry.repeat === "string" && entry.repeat.trim()
                ? `عدد التكرار: ${entry.repeat.trim()}`
                : "ذكر";

        const counter = document.createElement("div");
        counter.className = "adhkar-counter";
        const countLabel = document.createElement("span");
        const countButton = document.createElement("button");
        countButton.type = "button";
        countButton.className = "adhkar-count-button";
        countButton.setAttribute("aria-label", `زيادة عداد: ${entry.title}`);
        const resetButton = document.createElement("button");
        resetButton.type = "button";
        resetButton.className = "adhkar-reset-button";
        resetButton.textContent = "إعادة";
        resetButton.setAttribute("aria-label", `إعادة عداد: ${entry.title}`);

        const progressTrack = document.createElement("div");
        progressTrack.className = "adhkar-progress-track";
        progressTrack.setAttribute("role", "progressbar");
        progressTrack.setAttribute("aria-label", `تقدم قراءة: ${entry.title}`);
        progressTrack.setAttribute("aria-valuemin", "0");
        if (target) progressTrack.setAttribute("aria-valuemax", String(target));
        const progressFill = document.createElement("span");
        progressFill.className = "adhkar-progress-fill";
        progressTrack.append(progressFill);

        const updateCount = () => {
            const currentCount = counts.get(String(entry.id)) || 0;
            const isComplete = target !== null && currentCount >= target;
            countLabel.textContent = target
                ? `${formatter.format(Math.min(currentCount, target))} / ${formatter.format(target)}`
                : `قرأته ${formatter.format(currentCount)} مرة`;
            countButton.textContent = isComplete ? "اكتمل الورد ✓" : "سبّح مرة";
            countButton.disabled = isComplete;
            resetButton.disabled = currentCount === 0;
            progressTrack.setAttribute("aria-valuenow", String(target
                ? Math.min(currentCount, target)
                : currentCount));
            progressTrack.hidden = target === null;
            progressFill.style.width = target
                ? `${Math.min(currentCount / target, 1) * 100}%`
                : "0%";
            card.classList.toggle("is-complete", isComplete);
            counter.classList.toggle("is-complete", isComplete);
            countButton.classList.toggle("is-complete", isComplete);
        };
        updateCount();

        countButton.addEventListener("click", () => {
            const currentCount = counts.get(String(entry.id)) || 0;
            counts.set(String(entry.id), target ? Math.min(currentCount + 1, target) : currentCount + 1);
            saveCounts();
            updateCount();
        });
        resetButton.addEventListener("click", () => {
            counts.delete(String(entry.id));
            saveCounts();
            updateCount();
        });
        counter.append(countLabel, countButton, resetButton);

        const listenButton = document.createElement("button");
        listenButton.type = "button";
        listenButton.className = "adhkar-listen-button";
        const audioUrl = safeAudioUrl(entry.audioUrl);
        listenButton.textContent = audioUrl ? "استمع إلى الذكر" : "لا يتوفر تسجيل لهذا الذكر";
        listenButton.disabled = !audioUrl;
        listenButton.addEventListener("click", () => {
            audio.pause();
            audio.src = audioUrl;
            audio.load();
            playerCard.hidden = false;
            nowPlaying.textContent = entry.title;
            audio.play().catch((error) => {
                status.textContent = "تعذر تشغيل التسجيل. اضغط زر التشغيل في مشغّل الصوت أو تحقق من اتصالك.";
                console.error("تعذر تشغيل تسجيل الذكر.", error);
            });
        });

        meta.append(repeat);
        card.append(category, text, meta, progressTrack, counter, listenButton);
        return card;
    }

    function renderEntries() {
        const selectedCategory = categorySelect.value;
        const query = normalizeArabic(searchInput.value);
        const filtered = categories.filter((entry) => {
            const categoryMatches = selectedCategory === "all" || entry.title === selectedCategory;
            const queryMatches = !query ||
                normalizeArabic(`${entry.title} ${entry.text}`).includes(query);
            return categoryMatches && queryMatches;
        });
        list.replaceChildren();

        if (!filtered.length) {
            const empty = document.createElement("p");
            empty.className = "message-inline";
            empty.textContent = categories.length
                ? "لا توجد أذكار مطابقة لهذا البحث."
                : "لم يتم تحميل الأذكار. تحقق من الاتصال ثم أعد المحاولة.";
            list.append(empty);
            return;
        }

        const fragment = document.createDocumentFragment();
        filtered.forEach((entry) => fragment.append(createEntryCard(entry)));
        list.append(fragment);
        const loadStatus = failedEndpoints.length
            ? `تعذر تحميل ${formatter.format(failedEndpoints.length)} ملفًا من أصل ${formatter.format(lastCategoryNumber)}؛ قد تكون بعض الأبواب غير ظاهرة.`
            : `تم تحميل ${formatter.format(filtered.length)} ذكر من ${formatter.format(new Set(categories.map((item) => item.title)).size)} باب.`;
        status.textContent = loadStatus;
    }

    async function initialize() {
        status.textContent = "جارٍ تحميل أبواب الأذكار…";
        await loadCategories(Array.from(
            { length: lastCategoryNumber - firstCategoryNumber + 1 },
            (_, index) => firstCategoryNumber + index
        ));
        if (!categories.length) {
            status.textContent = "تعذر تحميل الأذكار من المصدر. تحقق من اتصال الإنترنت ثم أعد المحاولة.";
            return;
        }
        categories.sort((first, second) =>
            first.id - second.id || first.title.localeCompare(second.title, "ar")
        );
        renderCategoryOptions();
        renderEntries();
    }

    categorySelect.addEventListener("change", renderEntries);
    searchInput.addEventListener("input", renderEntries);

    initialize().catch((error) => {
        status.textContent = error.message || "حدث خطأ أثناء تحميل الأذكار.";
        console.error("فشل إعداد قسم الأذكار.", error);
    });
})();
