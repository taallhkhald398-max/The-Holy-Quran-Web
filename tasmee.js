(() => {
    "use strict";

    const apiRoot = "https://api.alquran.cloud/v1";
    const surahSelect = document.getElementById("tasmee-surah");
    const ayahSelect = document.getElementById("tasmee-ayah");
    const reciterSelect = document.getElementById("tasmee-reciter");
    const verseElement = document.getElementById("tasmee-verse");
    const referenceElement = document.getElementById("tasmee-reference");
    const statusElement = document.getElementById("tasmee-status");
    const audioElement = document.getElementById("tasmee-audio");
    const startButton = document.getElementById("tasmee-start");
    const listenButton = document.getElementById("tasmee-listen");
    const previousButton = document.getElementById("tasmee-previous");
    const nextButton = document.getElementById("tasmee-next");
    const formatter = new Intl.NumberFormat("ar-EG");
    const reciterEditions = {
        "ar.alafasy": "ar.alafasy",
        "ar.abdulbasitmurattal": "ar.abdulbasitmurattal",
        "ar.abdulsamad": "ar.abdulsamad",
        "ar.abdullahbasfar": "ar.abdullahbasfar",
        "ar.ahmedajamy": "ar.ahmedajamy"
    };

    let surahs = [];
    let currentAyah = null;
    let recognition = null;
    let sessionId = 0;
    let ayahLoadId = 0;

    async function requestData(path, description) {
        let response;
        try {
            response = await fetch(`${apiRoot}/${path}`, {
                headers: { Accept: "application/json" }
            });
        } catch (error) {
            throw new Error("تعذر الاتصال بالإنترنت. تحقق من الاتصال ثم حاول مرة أخرى.");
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

    function normalizeArabic(value) {
        return value.normalize("NFKD")
            .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu, "")
            .replace(/[ٱأإآ]/gu, "ا")
            .replace(/ى/gu, "ي")
            .toLocaleLowerCase("ar");
    }

    function stopRecognition() {
        sessionId += 1;
        if (!recognition) return;
        const previous = recognition;
        recognition = null;
        startButton.textContent = "ابدأ التسميع";
        startButton.classList.remove("is-listening");
        try {
            previous.stop();
        } catch (error) {
            console.error("تعذر إيقاف التعرّف الصوتي.", error);
        }
    }

    function playErrorTone() {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        const context = new AudioContextClass();
        context.resume().then(() => {
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.type = "sine";
            oscillator.frequency.value = 660;
            gain.gain.setValueAtTime(0.12, context.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.18);
            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.addEventListener("ended", () => {
                context.close().catch((error) => console.error("تعذر إغلاق مصدر التنبيه.", error));
            }, { once: true });
            oscillator.start();
            oscillator.stop(context.currentTime + 0.18);
        }).catch((error) => console.error("تعذر تشغيل صوت التنبيه.", error));
    }

    async function playCorrectAyah() {
        if (!currentAyah) return;
        try {
            const edition = reciterEditions[reciterSelect.value];
            const data = await requestData(
                `ayah/${currentAyah.surahNumber}:${currentAyah.ayahNumber}/${encodeURIComponent(edition)}`,
                "صوت الآية"
            );
            if (typeof data.audio !== "string" || !data.audio) {
                throw new Error("لا يتوفر التسجيل الصوتي لهذه الآية.");
            }
            audioElement.src = data.audio;
            audioElement.hidden = false;
            await audioElement.play();
        } catch (error) {
            statusElement.textContent = `تعذر تشغيل صوت التصحيح: ${error.message}`;
            audioElement.hidden = false;
            audioElement.controls = true;
            console.error("فشل تحميل صوت الآية للتصحيح.", error);
        }
    }

    function renderAyah(ayah) {
        stopRecognition();
        currentAyah = ayah;
        audioElement.pause();
        audioElement.removeAttribute("src");
        audioElement.hidden = true;
        audioElement.load();
        verseElement.replaceChildren();
        const words = ayah.text.trim().split(/\s+/u).filter(Boolean);
        words.forEach((word, index) => {
            const element = document.createElement("span");
            element.className = "verse-word";
            element.textContent = word;
            verseElement.append(element);
            if (index < words.length - 1) verseElement.append(document.createTextNode(" "));
        });

        const surah = surahs.find((item) => item.number === ayah.surahNumber);
        const surahName = surah?.name.replace(/^سُورَةُ\s*/u, "") || "";
        referenceElement.textContent =
            `سورة ${surahName} · الآية ${formatter.format(ayah.ayahNumber)}`;
        statusElement.textContent = "";
        startButton.disabled = false;
        listenButton.disabled = false;
        previousButton.disabled = ayah.surahNumber === 1 && ayah.ayahNumber === 1;
        nextButton.disabled = ayah.surahNumber === 114 && ayah.ayahNumber === 6;
        ayahSelect.value = String(ayah.ayahNumber);
    }

    async function loadAyah(surahNumber, ayahNumber) {
        stopRecognition();
        const requestId = ++ayahLoadId;
        startButton.disabled = true;
        listenButton.disabled = true;
        statusElement.textContent = "جارٍ تحميل الآية…";
        try {
            const data = await requestData(`ayah/${surahNumber}:${ayahNumber}`, "الآية");
            if (requestId !== ayahLoadId) return;
            renderAyah({
                surahNumber: data.surah.number,
                ayahNumber: data.numberInSurah,
                text: data.text
            });
        } catch (error) {
            if (requestId !== ayahLoadId) return;
            statusElement.textContent = error.message || "تعذر تحميل الآية.";
            console.error("فشل تحميل آية التسميع.", error);
        } finally {
            if (requestId === ayahLoadId) {
                startButton.disabled = !currentAyah;
                listenButton.disabled = !currentAyah;
            }
        }
    }

    function parseRecognitionText(text) {
        return normalizeArabic(text)
            .replace(/[^\p{L}\p{N}\s]/gu, " ")
            .split(/\s+/u)
            .filter(Boolean);
    }

    function beginMemorization() {
        if (recognition) {
            stopRecognition();
            statusElement.textContent = "تم إيقاف التسميع.";
            return;
        }
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            statusElement.textContent = "التعرّف الصوتي غير مدعوم. جرّب Chrome أو Edge.";
            return;
        }
        if (!currentAyah) return;

        const words = [...verseElement.querySelectorAll(".verse-word")];
        words.forEach((word) => word.classList.remove("is-correct", "is-incorrect"));
        audioElement.pause();
        audioElement.hidden = true;
        audioElement.removeAttribute("src");
        const instance = new SpeechRecognition();
        const currentSession = ++sessionId;
        let nextWord = 0;
        recognition = instance;
        instance.lang = "ar-SA";
        instance.continuous = true;
        instance.interimResults = false;
        startButton.textContent = "إيقاف التسميع";
        startButton.classList.add("is-listening");
        statusElement.textContent = "استمع الآن؛ اقرأ كلمات الآية بالترتيب.";

        instance.onresult = (event) => {
            if (recognition !== instance || currentSession !== sessionId) return;
            for (let resultIndex = event.resultIndex; resultIndex < event.results.length; resultIndex += 1) {
                const result = event.results[resultIndex];
                if (!result.isFinal) continue;
                for (const spokenWord of parseRecognitionText(result[0].transcript)) {
                    const expectedWord = words[nextWord];
                    if (!expectedWord) break;
                    const expected = normalizeArabic(expectedWord.textContent)
                        .replace(/[^\p{L}\p{N}]/gu, "");
                    if (expected === spokenWord.replace(/[^\p{L}\p{N}]/gu, "")) {
                        expectedWord.classList.add("is-correct");
                        nextWord += 1;
                        if (nextWord === words.length) {
                            recognition = null;
                            startButton.textContent = "أعد التسميع";
                            startButton.classList.remove("is-listening");
                            statusElement.textContent = "أحسنت! أتممت تسميع الآية بنجاح.";
                            try {
                                instance.stop();
                            } catch (error) {
                                console.error("تعذر إنهاء جلسة التسميع المكتملة.", error);
                            }
                            return;
                        }
                    } else {
                        expectedWord.classList.add("is-incorrect");
                        recognition = null;
                        startButton.textContent = "أعد التسميع";
                        startButton.classList.remove("is-listening");
                        statusElement.textContent =
                            `الكلمة التي سمعتها: «${spokenWord}». استمع إلى الآية الصحيحة ثم أعد المحاولة.`;
                        try {
                            instance.stop();
                        } catch (error) {
                            console.error("تعذر إيقاف جلسة التسميع بعد الخطأ.", error);
                        }
                        playErrorTone();
                        playCorrectAyah();
                        return;
                    }
                }
            }
        };
        instance.onerror = (event) => {
            if (recognition !== instance || currentSession !== sessionId) return;
            recognition = null;
            startButton.textContent = "أعد التسميع";
            startButton.classList.remove("is-listening");
            statusElement.textContent = event.error === "not-allowed"
                ? "لم يُسمح باستخدام الميكروفون. فعّل الإذن من إعدادات المتصفح."
                : `توقف التعرّف الصوتي: ${event.error}. تحقق من الميكروفون والاتصال.`;
        };
        instance.onend = () => {
            if (recognition !== instance || currentSession !== sessionId) return;
            recognition = null;
            startButton.textContent = "أعد التسميع";
            startButton.classList.remove("is-listening");
            statusElement.textContent = "انتهى الاستماع قبل إتمام الآية. اضغط لإعادة المحاولة.";
        };
        try {
            instance.start();
        } catch (error) {
            recognition = null;
            startButton.textContent = "ابدأ التسميع";
            startButton.classList.remove("is-listening");
            statusElement.textContent =
                "تعذر بدء الميكروفون. تحقق من الإذن وأن الموقع يعمل عبر HTTPS أو localhost.";
            console.error("تعذر بدء جلسة التسميع.", error);
        }
    }

    function moveAyah(direction) {
        if (!currentAyah) return;
        let surahNumber = currentAyah.surahNumber;
        let ayahNumber = currentAyah.ayahNumber + direction;
        const surah = surahs.find((item) => item.number === surahNumber);
        if (ayahNumber < 1) {
            surahNumber -= 1;
            const previousSurah = surahs.find((item) => item.number === surahNumber);
            if (!previousSurah) return;
            ayahNumber = previousSurah.numberOfAyahs;
        } else if (ayahNumber > surah.numberOfAyahs) {
            surahNumber += 1;
            if (!surahs.some((item) => item.number === surahNumber)) return;
            ayahNumber = 1;
        }
        surahSelect.value = String(surahNumber);
        populateAyahOptions(surahNumber);
        loadAyah(surahNumber, ayahNumber);
    }

    function populateAyahOptions(surahNumber) {
        const surah = surahs.find((item) => item.number === surahNumber);
        if (!surah) return;
        ayahSelect.replaceChildren();
        for (let number = 1; number <= surah.numberOfAyahs; number += 1) {
            const option = document.createElement("option");
            option.value = String(number);
            option.textContent = formatter.format(number);
            ayahSelect.append(option);
        }
        ayahSelect.disabled = false;
    }

    async function initialize() {
        try {
            const data = await requestData("meta", "فهرس السور");
            surahs = data.surahs.references;
            surahSelect.replaceChildren();
            for (const surah of surahs) {
                const option = document.createElement("option");
                option.value = String(surah.number);
                option.textContent =
                    `${formatter.format(surah.number)}. ${surah.name.replace(/^سُورَةُ\s*/u, "")}`;
                surahSelect.append(option);
            }
            surahSelect.disabled = false;
            const params = new URLSearchParams(window.location.search);
            const requestedSurah = Number(params.get("surah"));
            const surahNumber = surahs.some((surah) => surah.number === requestedSurah)
                ? requestedSurah
                : 1;
            surahSelect.value = String(surahNumber);
            populateAyahOptions(surahNumber);
            const surah = surahs.find((item) => item.number === surahNumber);
            const requestedAyah = Number(params.get("ayah"));
            const ayahNumber = Number.isInteger(requestedAyah) &&
                requestedAyah >= 1 && requestedAyah <= surah.numberOfAyahs
                ? requestedAyah
                : 1;
            await loadAyah(surahNumber, ayahNumber);
        } catch (error) {
            verseElement.textContent = error.message || "تعذر تحميل فهرس السور.";
            statusElement.textContent = "تحقق من الاتصال بالإنترنت ثم أعد تحميل الصفحة.";
            console.error("تعذر تهيئة صفحة التسميع.", error);
        }
    }

    surahSelect.addEventListener("change", () => {
        const surahNumber = Number(surahSelect.value);
        populateAyahOptions(surahNumber);
        loadAyah(surahNumber, 1);
    });
    ayahSelect.addEventListener("change", () => {
        loadAyah(Number(surahSelect.value), Number(ayahSelect.value));
    });
    startButton.addEventListener("click", beginMemorization);
    listenButton.addEventListener("click", playCorrectAyah);
    previousButton.addEventListener("click", () => moveAyah(-1));
    nextButton.addEventListener("click", () => moveAyah(1));

    initialize();
})();
